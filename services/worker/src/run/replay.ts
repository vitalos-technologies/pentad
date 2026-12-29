// A replay of the stored history (ENG-080), started by hand and never by a timer. It asks a provider one thing, the market
// calendar, and no model anything. Its report holds results, so it stays in R2: a row here says that it is there and how many
// sessions it has (ADR-013). gates/phase-2.yaml rests on that row: `ok` is 1 only when the books balance on every day.
import type { replayReport } from '@pentad/core/replay-report';
import type { Env } from '../env.ts';
import { replayStep } from '../pipeline/replay.ts';
import type { ProviderClient } from '../providers/client.ts';
import { fromNewYork } from '../providers/zones.ts';
import { shareDaysAsOf } from '../storage/bars.ts';
import { versionOn } from '../storage/universe.ts';
import { calendar } from './collect.ts';
import type { Steps } from './daily.ts';
import { recordDrops, recordJob } from './record.ts';
import { london } from './schedule.ts';
import { logError } from '../log.ts';

/** 220 closes before the first simulated day, then 250 days (docs/40-data-spec.md DAT-010). */
export const REPLAY_SESSIONS = 470;

export interface ReplayDeps { env: Env; steps: Pick<Steps, 'do'>; /** The Workflow's own id. */ id: string; now: () => number; client: () => ProviderClient; /** Handed in only by the test that needs books which do not balance. */ make?: typeof replayReport }
export type Replayed = { outcome: 'off' | 'refused id' | 'failed' } | { outcome: 'done'; key: string };

/**
 * One at a time: only the id `replay-<today in London>` is taken, and Cloudflare gives an id to one instance. To run it again on
 * the same day, restart that instance. What is read is fixed in the first step, so a run that goes on after a break reads the same.
 */
export async function replayRun({ env, steps, id, now, client, make }: ReplayDeps): Promise<Replayed> {
  const start = await steps.do('start', () => {
    const today = london(now()).date, at = new Date(now()).toISOString();
    const outcome = env.DATA_SOURCE !== 'live' ? 'off' as const : id !== `replay-${today}` ? 'refused id' as const : null;
    return Promise.resolve({ outcome, today, at, name: `replay-${at.slice(0, 19).replaceAll(':', '')}` });
  });
  if (start.outcome) return { outcome: start.outcome };
  const { today, at: asOf, name } = start;
  const write = (ok: boolean, items: number, dropped: number, note: string | null): Promise<void> =>
    recordJob(env.DB, { id: name, runId: name, step: 'replay', startedAt: asOf, finishedAt: new Date(now()).toISOString(), ok, items, dropped, costMicroUsd: 0, note });
  try {
    const ask = await steps.do('what to replay', async () => {
      const universeVersion = await versionOn(env.DB, today);
      if (!universeVersion) throw new Error('there is no universe yet');
      const from = client();
      let sessions: string[];
      try {
        sessions = (await calendar({ db: env.DB, client: from, now }, today)).value.sessions;
      } finally { await recordDrops(env.DB, name, 'replay', from.drops, asOf); }
      // From the first day with a share's price to the last one that is over: a day without prices would be a day without trades.
      const stored = await shareDaysAsOf(env.DB, asOf);
      const whole = sessions.filter(d => stored && d >= stored.first && d <= stored.last && fromNewYork(d, '16:00') <= asOf);
      if (whole.length < REPLAY_SESSIONS) throw new Error(`there are ${whole.length} sessions with prices, and a replay needs ${REPLAY_SESSIONS}`);
      return { universeVersion, sessions: whole };
    });
    const done = await steps.do('replay', () => replayStep(env, { id: name, asOf, ...ask }, make));
    await steps.do('record', () => write(true, done.items, done.dropped, [`report: ${done.key}`, `sessions: ${done.sessions}`, done.note && `left out: ${done.note}`].filter(Boolean).join('; ')));
    return { outcome: 'done', key: done.key };
  } catch (error) {
    logError('replay', error, { run: id });
    await steps.do('record failure', () => write(false, 0, 0, error instanceof Error ? error.message : 'unknown'));
    return { outcome: 'failed' };
  }
}
