// One clock for the whole rehearsal, and Cloudflare's part of it: the crons of wrangler.jsonc at their minute, and an engine for the
// Workflows that keeps what a step gave, tries again as it was told to and lets the minutes go by while a run sleeps.
import type { WorkflowEvent, WorkflowStep, WorkflowStepConfig } from 'cloudflare:workers';
import { vi } from 'vitest';

const MINUTE = 60_000;
/** Whether a cron line is due at this minute. Knows `*`, a step, a number and a list of them, and says so when there is something else. */
export function isDue(cron: string, ms: number): boolean {
  const at = new Date(ms), [minute, hour, date, month, weekday] = cron.split(' ') as [string, string, string, string, string];
  const fits = (field: string, value: number): boolean => {
    if (field === '*') return true;
    const step = /^\*\/(\d+)$/.exec(field);
    if (step) return value % Number(step[1]) === 0;
    if (!/^\d+(,\d+)*$/.test(field)) throw new Error(`the rehearsal cannot read the cron ${cron}`);
    return field.split(',').includes(String(value));
  };
  // Cloudflare's count: 1 is Sunday and 7 Saturday (https://developers.cloudflare.com/workers/configuration/cron-triggers/).
  if (weekday.split(',').includes('0')) throw new Error(`the rehearsal cannot read the cron ${cron}`);
  return fits(minute, at.getUTCMinutes()) && fits(hour, at.getUTCHours()) && fits(date, at.getUTCDate()) && fits(month, at.getUTCMonth() + 1) && fits(weekday, at.getUTCDay() + 1);
}

export class Sim {
  #now: number;
  #next: number;
  readonly #queue: (() => Promise<void>)[] = [];
  /** Every minute is played around the US opening and from the close until the evening is over, and every fifth one in between: nothing is late before ten. */
  onMinute: (ms: number) => Promise<void> = async () => undefined;

  constructor(start: string) {
    this.#now = Date.parse(start); this.#next = this.#now;
    vi.useFakeTimers({ toFake: ['Date'], now: this.#now });
  }

  get now(): string { return new Date(this.#now).toISOString(); }
  get ms(): number { return this.#now; }
  #set(ms: number): void { if (ms > this.#now) this.#now = ms; vi.setSystemTime(this.#now); }

  /** Lets this much time go by. Whoever sleeps calls it as well, so the minutes of a run that waits are played inside its sleep. */
  async pass(ms: number): Promise<void> { await this.until(this.#now + ms); }
  async until(target: number): Promise<void> {
    while (this.#next <= target) {
      const minute = this.#next, hm = new Date(minute).toISOString().slice(11, 16);
      this.#next = minute + ((hm >= '14:20' && hm < '15:00') || (hm >= '20:50' && hm < '22:40') ? 1 : 5) * MINUTE;
      this.#set(minute);
      await this.onMinute(minute);
      for (let work = this.#queue.shift(); work; work = this.#queue.shift()) await work();
    }
    this.#set(target);
  }

  /** A binding to a Workflow: an id has one run, however often it is started. */
  workflow<P>(run: (event: Readonly<WorkflowEvent<P>>, step: WorkflowStep) => Promise<unknown>, ended: (id: string, output: unknown) => void): Workflow<P> {
    const ids = new Set<string>();
    return {
      create: async ({ id, params }: { id: string; params: P }) => {
        if (ids.has(id)) throw new Error('instance.already_exists');
        ids.add(id);
        const event = { payload: params, timestamp: new Date(this.#now), instanceId: id } as unknown as WorkflowEvent<P>;
        this.#queue.push(async () => { ended(id, await run(event, this.#engine())); });
        return { id };
      },
      get: async (id: string) => { if (!ids.has(id)) throw new Error('instance.not_found'); return { id }; },
    } as unknown as Workflow<P>;
  }

  #engine(): WorkflowStep {
    const names = new Set<string>();
    const once = (name: string): void => { if (names.has(name)) throw new Error(`two steps are called ${name}`); names.add(name); };
    return {
      do: async (name: string, config: WorkflowStepConfig, work: (c: { attempt: number }) => Promise<unknown>) => {
        once(name);
        const tries = (config.retries?.limit ?? 0) + 1;
        for (let attempt = 1; ; attempt++) {
          try {
            const got = await work({ attempt });
            await this.pass(1000);
            return got === undefined ? undefined : JSON.parse(JSON.stringify(got)) as unknown; // what is kept is plain data
          } catch (error) {
            if (attempt >= tries) throw error;
            await this.pass(20_000 * 2 ** (attempt - 1));
          }
        }
      },
      sleep: async (name: string, ms: number) => { once(name); if (!(ms > 0)) throw new Error("You can't sleep until a time in the past"); await this.pass(ms); },
    } as unknown as WorkflowStep;
  }
}
