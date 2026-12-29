// The evening's last steps: who may be bought, what the manager says, the day's loss, and what becomes a call or a proposal
// (docs/20-architecture.md section 2). They need the broker, so they join the run when there is one.
import { londonDate } from '@pentad/core/days';
import { managerStep, storedAnswer } from '../agents/manager.ts';
import type { ResearchDeps } from '../agents/research.ts';
import type { Desk } from '../broker/state.ts';
import { lossCheck, takeSnapshot } from '../broker/value.ts';
import { whyNoBuys, type Env } from '../env.ts';
import { candidatesStep } from '../pipeline/candidates.ts';
import { lineStep } from '../pipeline/line.ts';
import { publishStep } from '../pipeline/publish.ts';
import type { Run } from '../pipeline/run.ts';
import type { Held, ThinkingStep } from './daily.ts';

/** What is held, for the research. A kind of holding Pentad does not know has no research and counts by its value in the limits. */
export const heldAt = async (desk: Desk): Promise<Held[]> =>
  (await desk.broker.positions()).flatMap(({ symbol, assetClass, qty }) => (qty === 0n || assetClass === 'other' ? [] : [{ symbol, assetClass }]));

/** The Workflow tries a step four times, 20, 40 and 80 seconds apart (run/workflow.ts). */
const TRIES = 4;
/**
 * Writes down one more try of publish that could not read the account, and says whether another will come. It is kept in the
 * journal, because a try knows nothing of the one before, and so that the Owner can see what the evening waited for.
 */
async function waited(db: D1Database, run: Run): Promise<boolean> {
  const row = 'publish_waits', at = new Date().toISOString();
  const { meta } = await db.prepare(`INSERT INTO job_runs (id, run_id, step, started_at, finished_at, ok, items, dropped, cost_micro_usd, note, created_at)
    SELECT ?1 || ':${row}:' || COUNT(*), ?1, '${row}', ?2, ?2, 0, 0, 0, 0, 'the account could not be read whole', ?2 FROM job_runs WHERE run_id = ?1 AND step = '${row}' HAVING COUNT(*) < ?3`).bind(run.runId, at, TRIES - 1).run();
  return meta.changes === 1;
}

/** `deps` is asked for inside the step, because without a key on live data it is an error. */
export function decidingSteps(env: Env, desk: Desk | null, deps: () => ResearchDeps): ThinkingStep[] {
  if (!desk) return [];
  return [
    { name: 'candidates', decides: true, work: run => candidatesStep(env, run, desk.broker) },
    { name: 'manager', decides: true, work: run => managerStep(env, run, desk.broker, deps) },
    { name: 'loss_check', work: async run => { const whole = await lossCheck(desk, run.accountId); return { items: 1, dropped: 0, costMicroUsd: 0, note: whole ? null : "the day's loss could not be measured", whole }; } },
    {
      name: 'publish',
      decides: true,
      work: async run => {
        // Read from where the manager's step stored it, so a restart finds the same. No usable answer and not asked are the
        // same here: every holding holds and nothing is bought.
        return publishStep(desk, run, { answer: await storedAnswer(env, run) ?? null, whyNoBuys: () => whyNoBuys(env), mayTryLater: () => waited(env.DB, run) });
      },
    },
    {
      name: 'line',
      work: async run => {
        // The account at the close (SCR-001), when no round took it right after the close, and then the line that ends with it.
        // A run that gets here after midnight takes none: coins have moved on, and it would be no close.
        const taken = await env.DB.prepare("SELECT 1 FROM equity_snapshots WHERE account_id = ? AND reason = 'close' AND session_date = ?").bind(run.accountId, run.usSession).first();
        if (run.usSession && !taken && londonDate(desk.now()) === run.londonDate) await takeSnapshot(desk, run.accountId, `${run.accountId}:close:${run.usSession}`, 'close', desk.now(), run.usSession);
        return lineStep(env, run);
      },
    },
  ];
}
