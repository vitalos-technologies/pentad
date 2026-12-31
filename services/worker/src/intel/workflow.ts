// The engine's side of Cloudflare: one Workflow, begun by a cron every quarter of an hour, and once more for the past (docs/36-intelligence.md section 1). It
// has nothing to do with the evening run's Workflows and writes no row of theirs (ADR-037).
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { logError, logFault } from '../log.ts';
import { doIn, startOnce, type Started } from '../run/workflow.ts';
import { london } from '../run/schedule.ts';
import type { Steps } from '../run/daily.ts';
import { PAST, pastEnded, pastIsDue, readPast, turn, turnId } from './run.ts';
import { isQuiet } from './slots.ts';

/** `past`: which try at the 30 days before this is. Without it, a turn. */
export interface IntelParams { londonDate: string; past?: number }

export class IntelRun extends WorkflowEntrypoint<Env, IntelParams> {
  override async run(event: Readonly<WorkflowEvent<IntelParams>>, step: WorkflowStep): Promise<unknown> {
    const steps: Steps = { do: doIn(step), sleep: (name, ms) => step.sleep(name, ms) }, { past, londonDate } = event.payload;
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
  const id = `intel-past-${number}`;
  try { await env.INTEL_RUN!.create({ id, params: { londonDate, past: number } }); } catch (error) {
    const status = await env.INTEL_RUN!.get(id).then(i => i.status()).then(s => s.status, () => null);
    if (status === null) { logError('intel past', error); return; } // it could not begin; the next turn tries again
    if (status !== 'errored' && status !== 'terminated' && status !== 'complete') return;
    logFault('intel past', 'it was cut off before its end');
    await pastEnded(env.DB, number, false, 'it was cut off', Date.now(), Date.now());
  }
}

/** Not on sample data, and not in the time that the evening run has to itself. */
export async function startIntel(env: Env, scheduledMs: number): Promise<Started> {
  if (env.DATA_SOURCE !== 'live' || !env.INTEL_RUN) return 'off';
  return isQuiet(scheduledMs) ? 'not now' : startOnce(env.INTEL_RUN, turnId(scheduledMs), london(scheduledMs).date);
}
/** Between the other timers' minutes. */
export const EVERY_QUARTER = '7,22,37,52 * * * *';
