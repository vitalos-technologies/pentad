// The Cloudflare side of the scheduled work: two Workflows, each with the London date in its id, so that a day has one run
// however often it is started; and the crons that start them.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import trading from '../../../../config/trading.json';
import type { Env } from '../env.ts';
import { technicalsStep } from '../pipeline/technicals.ts';
import { AlpacaAssets, AlpacaPrices } from '../providers/alpaca.ts';
import { ProviderClient } from '../providers/client.ts';
import { ProviderReference } from '../providers/reference.ts';
import { openMembers } from '../storage/universe.ts';
import { buildUniverse, type Built, type Do } from './build-universe.ts';
import { dailyRun, type Steps } from './daily.ts';
import { recordJob } from './record.ts';
import { london, runDate } from './schedule.ts';

type Day = { londonDate: string };
const CONFIG: WorkflowStepConfig = { retries: { limit: 3, delay: '20 seconds', backoff: 'exponential' }, timeout: '10 minutes' };
/** Every result of a step here is plain data; Cloudflare's type cannot see that through a generic. */
const doIn = (step: WorkflowStep) => <T>(name: string, work: () => Promise<T>): Promise<T> =>
  (step as unknown as { do(n: string, c: WorkflowStepConfig, w: () => Promise<T>): Promise<T> }).do(name, CONFIG, work);

export class DailyRun extends WorkflowEntrypoint<Env, Day> {
  override async run(event: Readonly<WorkflowEvent<Day>>, step: WorkflowStep): Promise<unknown> {
    const steps: Steps = { do: doIn(step), sleepUntil: (name, at) => step.sleepUntil(name, new Date(at)) };
    return dailyRun({ env: this.env, steps, londonDate: event.payload.londonDate, thinking: [{ name: 'technicals', work: (run, held) => technicalsStep(this.env, run, held) }] });
  }
}

export class BuildUniverse extends WorkflowEntrypoint<Env, Day> {
  override async run(event: Readonly<WorkflowEvent<Day>>, step: WorkflowStep): Promise<unknown> {
    const { londonDate } = event.payload;
    const inStep = doIn(step), id = `universe-${londonDate}`;
    const at = (): string => new Date().toISOString();
    const startedAt = await inStep('start', () => Promise.resolve(at()));
    const write = (ok: boolean, items: number, dropped: number, note: string): Promise<void> =>
      recordJob(this.env.DB, { id, runId: id, step: 'universe', startedAt, finishedAt: at(), ok, items, dropped, costMicroUsd: 0, note });
    const sources = (): ReturnType<Parameters<typeof buildUniverse>[0]['sources']> => {
      const client = new ProviderClient(this.env);
      return { assets: new AlpacaAssets(client), reference: new ProviderReference(client), prices: new AlpacaPrices(client), drops: client.drops };
    };
    let built: Built;
    try {
      built = await buildUniverse({ db: this.env.DB, londonDate, now: at, sources, step: inStep });
    } catch (error) {
      await inStep('record', () => write(false, 0, 0, `could not be built (${error instanceof Error ? error.name : 'unknown'}); the one in force stays`));
      return { outcome: 'failed' };
    }
    const names = (all: { symbol: string }[]): string => all.map(n => n.symbol).join(', ');
    await inStep('record', () => (built.outcome === 'refused'
      ? write(false, 0, built.dropped.length, `refused: ${built.reason}; the one in force stays`)
      : write(true, built.members, built.dropped.length, [`${Math.round(built.changedPct)}% changed`, built.moved.length && `changed country: ${names(built.moved)}`, built.renamed.length && `shown by another name: ${names(built.renamed)}`].filter(Boolean).join('; '))));
    return { outcome: built.outcome };
  }
}

export type Started = 'started' | 'exists' | 'not now' | 'off';
async function startOnce(workflow: Workflow<Day>, id: string, londonDate: string): Promise<Started> {
  try {
    await workflow.create({ id, params: { londonDate } });
    return 'started';
  } catch (error) {
    // Asked, not guessed from the message: an id that is taken is fine, anything else is not.
    if (await workflow.get(id).then(() => true, () => false)) return 'exists';
    throw error;
  }
}

/** Starts the run when this cron is the one that reads 21:15 in London (ARC-003). A run that exists is left to go on (ARC-002). */
export async function startDaily(env: Env, scheduledMs: number): Promise<Started> {
  const londonDate = runDate(scheduledMs, trading.run.RUN_TIME_LONDON);
  if (!londonDate) return 'not now';
  // On sample data there is nothing to collect.
  if (env.DATA_SOURCE !== 'live' || !env.DAILY_RUN) return 'off';
  return startOnce(env.DAILY_RUN, `daily-${londonDate}`, londonDate);
}

/** On the first Saturday of the month (ENG-005), and on any Saturday while there is no universe at all. */
export async function startUniverse(env: Env, scheduledMs: number): Promise<Started> {
  if (env.DATA_SOURCE !== 'live' || !env.BUILD_UNIVERSE) return 'off';
  const londonDate = london(scheduledMs).date;
  if (Number(londonDate.slice(8)) > 7 && (await openMembers(env.DB)).length) return 'not now';
  return startOnce(env.BUILD_UNIVERSE, `universe-${londonDate}`, londonDate);
}

const SATURDAY = '30 6 * * 6';
export const onSchedule = (cron: string, scheduledMs: number, env: Env): Promise<Started> => (cron === SATURDAY ? startUniverse(env, scheduledMs) : startDaily(env, scheduledMs));
