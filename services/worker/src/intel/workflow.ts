// The engine's side of Cloudflare: one Workflow, begun by a cron every quarter of an hour, and once more for the past (docs/36-intelligence.md section 1). It
// has nothing to do with the evening run's Workflows and writes no row of theirs (ADR-037).
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { doIn, startOnce, type Started } from '../run/workflow.ts';
import { london } from '../run/schedule.ts';
import type { Steps } from '../run/daily.ts';
import { PAST, pastIsDue, readPast, turn, turnId } from './run.ts';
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
      if (number !== null) await this.env.INTEL_RUN!.create({ id: `intel-past-${number}`, params: { londonDate, past: number } }).catch(() => undefined); // it is there already
      return number;
    });
    return turn({ env: this.env, steps });
  }
}

/** Not on sample data, and not in the time that the evening run has to itself. */
export async function startIntel(env: Env, scheduledMs: number): Promise<Started> {
  if (env.DATA_SOURCE !== 'live' || !env.INTEL_RUN) return 'off';
  return isQuiet(scheduledMs) ? 'not now' : startOnce(env.INTEL_RUN, turnId(scheduledMs), london(scheduledMs).date);
}
/** Between the other timers' minutes. */
export const EVERY_QUARTER = '7,22,37,52 * * * *';
