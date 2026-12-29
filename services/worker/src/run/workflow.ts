// The Cloudflare side of the run: a Workflow whose id is the London date, so a day has one run however often it is started.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import trading from '../../../../config/trading.json';
import type { Env } from '../env.ts';
import { dailyRun, type Steps } from './daily.ts';
import { runDate } from './schedule.ts';

const CONFIG: WorkflowStepConfig = { retries: { limit: 3, delay: '20 seconds', backoff: 'exponential' }, timeout: '10 minutes' };

export class DailyRun extends WorkflowEntrypoint<Env, { londonDate: string }> {
  override async run(event: Readonly<WorkflowEvent<{ londonDate: string }>>, step: WorkflowStep): Promise<unknown> {
    const steps: Steps = {
      // Every result in daily.ts is plain data; Cloudflare's type cannot see that through a generic.
      do: <T>(name: string, work: () => Promise<T>) => (step.do as unknown as (n: string, c: WorkflowStepConfig, w: () => Promise<T>) => Promise<T>).call(step, name, CONFIG, work),
      sleepUntil: (name, at) => step.sleepUntil(name, new Date(at)),
    };
    return dailyRun({ env: this.env, steps, londonDate: event.payload.londonDate });
  }
}

/** Starts the run when this cron is the one that reads 21:15 in London (ARC-003). A run that exists is left to go on (ARC-002). */
export async function startDaily(env: Env, scheduledMs: number): Promise<'started' | 'exists' | 'not now' | 'off'> {
  const londonDate = runDate(scheduledMs, trading.run.RUN_TIME_LONDON);
  if (!londonDate) return 'not now';
  // On sample data there is nothing to collect.
  if (env.DATA_SOURCE !== 'live' || !env.DAILY_RUN) return 'off';
  const id = `daily-${londonDate}`;
  try {
    await env.DAILY_RUN.create({ id, params: { londonDate } });
    return 'started';
  } catch (error) {
    // Asked, not guessed from the message: an id that is taken is fine, anything else is not.
    if (await env.DAILY_RUN.get(id).then(() => true, () => false)) return 'exists';
    throw error;
  }
}
