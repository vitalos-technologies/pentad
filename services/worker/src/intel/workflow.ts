// The engine's side of Cloudflare: a turn is begun by a cron every quarter of an hour, and once more there is one for the past (docs/36-intelligence.md
// section 1). It has nothing to do with the evening run's Workflow and writes no row of its tables (ADR-037).
import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { logError, logFault } from '../log.ts';
import { Replay as Practice, doIn, startOnce, type Started } from '../run/workflow.ts';
import { london } from '../run/schedule.ts';
import type { Steps } from '../run/daily.ts';
import { PAST, pastEnded, pastIsDue, readPast, turn, turnId } from './run.ts';
import { isQuiet } from './slots.ts';

/** `past`: which try at the 30 days before this is. Without it, a turn. */
export interface IntelParams { londonDate: string; past?: number }

/** What every id of the engine's begins with. Nobody starts a practice run under it: those are `replay-<day>` (docs/80-runbook.md). */
const OURS = 'intel-';
/**
 * The Workflow of the practice runs, which are started by hand, does the engine's work too. Cloudflare lets a deploy change a Workflow and not make a new
 * one, which takes a key that is made for that day (KICKOFF.md); two that have nothing in common but the name are kept apart by their ids.
 */
export class Replay extends Practice {
  override run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<unknown> {
    return event.instanceId.startsWith(OURS) ? this.engine(event.payload as IntelParams, step) : super.run(event, step);
  }

  private async engine({ past, londonDate }: IntelParams, step: WorkflowStep): Promise<unknown> {
    const steps: Steps = { do: doIn(step), sleep: (name, ms) => step.sleep(name, ms) };
    if (past !== undefined) return readPast({ env: this.env, steps }, past);
    // First, so that a turn that is cut off has begun it all the same.
    await steps.do(PAST, async () => {
      const number = await pastIsDue(this.env.DB, Date.now());
      if (number !== null) await startPast(this.env, number, londonDate);
      return number;
    });
    return turn({ env: this.env, steps });
  }
}

/** Most often it is there already and still at work. One that was cut off never wrote down its end: that is done for it, so that the next try gets the next number. */
export async function startPast(env: Env, number: number, londonDate: string): Promise<void> {
  const id = `${OURS}past-${number}`;
  try { await env.REPLAY!.create({ id, params: { londonDate, past: number } }); } catch (error) {
    const status = await env.REPLAY!.get(id).then(i => i.status()).then(s => s.status, () => null);
    if (status === null) { logError('intel past', error); return; } // it could not begin; the next turn tries again
    if (status !== 'errored' && status !== 'terminated' && status !== 'complete') return;
    logFault('intel past', 'it was cut off before its end');
    await pastEnded(env.DB, number, false, 'it was cut off', Date.now(), Date.now());
  }
}

/** Not on sample data, and not in the time that the evening run has to itself. */
export async function startIntel(env: Env, scheduledMs: number): Promise<Started> {
  if (env.DATA_SOURCE !== 'live' || !env.REPLAY) return 'off';
  return isQuiet(scheduledMs) ? 'not now' : startOnce(env.REPLAY, turnId(scheduledMs), london(scheduledMs).date);
}
/** Between the other timers' minutes. */
export const EVERY_QUARTER = '7,22,37,52 * * * *';
