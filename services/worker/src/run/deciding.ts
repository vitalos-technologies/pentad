// The evening's last steps: who may be bought, what the manager says, the day's loss, and what becomes a call or a proposal
// (docs/20-architecture.md section 2). They need the broker, so they join the run when there is one.
import { londonDate } from '@pentad/core/days';
import { managerStep, storedAnswer } from '../agents/manager.ts';
import type { ResearchDeps } from '../agents/research.ts';
import { readGateStateAgain, type Desk } from '../broker/state.ts';
import { lossCheck, takeSnapshot } from '../broker/value.ts';
import { whyNoBuys, type Env } from '../env.ts';
import { candidatesStep } from '../pipeline/candidates.ts';
import { lineStep } from '../pipeline/line.ts';
import { publishStep } from '../pipeline/publish.ts';
import type { Run } from '../pipeline/run.ts';
import type { Held, ThinkingStep } from './daily.ts';
import { recordJob } from './record.ts';
import { segmentStep } from './settings.ts';
import { settingsOf } from './trial-settings.ts';

/** What is held, for the research. A kind of holding Pentad does not know has no research and counts by its value in the limits. */
export const heldAt = async (desk: Desk): Promise<Held[]> =>
  (await desk.broker.positions()).flatMap(({ symbol, assetClass, qty }) => (qty === 0n || assetClass === 'other' ? [] : [{ symbol, assetClass }]));

/** How often the Workflow tries a step: 20, 40 and 80 seconds apart (run/workflow.ts). */
export const TRIES = 4;
/**
 * Whether publish, which could not read the account, may leave it to a later try; it writes the wait down when it does. The
 * tries are counted by the Workflow, so one that ended for another reason counts too and the last one always publishes.
 */
async function waits(db: D1Database, run: Run, attempt: number): Promise<boolean> {
  if (attempt >= TRIES) return false;
  const at = new Date().toISOString();
  // No fault yet: publish's own row says how it ended.
  await recordJob(db, { id: `${run.runId}:publish_waits:${attempt}`, runId: run.runId, step: 'publish_waits', startedAt: at, finishedAt: at, ok: true, items: 0, dropped: 0, costMicroUsd: 0, note: 'the account could not be read whole' });
  return true;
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
      work: async (run, _, attempt = TRIES) => {
        // Read from where the manager's step stored it, so a restart finds the same. No usable answer and not asked are the
        // same here: every holding holds and nothing is bought.
        return publishStep(desk, run, { answer: await storedAnswer(env, run) ?? null, whyNoBuys: () => whyNoBuys(env), mayTryLater: () => waits(env.DB, run, attempt) }, () => readGateStateAgain(desk, run.accountId));
      },
    },
    {
      name: 'line',
      work: async run => {
        // The account at the close (SCR-001), when no round took it right after the close, and then the line that ends with it.
        // A run that gets here after midnight takes none: coins have moved on, and it would be no close.
        const taken = await env.DB.prepare("SELECT 1 FROM equity_snapshots WHERE account_id = ? AND reason = 'close' AND session_date = ?").bind(run.accountId, run.usSession).first();
        if (run.usSession && !taken && londonDate(desk.now()) === run.londonDate) await takeSnapshot(desk, run.accountId, `${run.accountId}:close:${run.usSession}`, 'close', desk.now(), run.usSession);
        // Before the line, because a new segment begins at this close.
        const begun = await segmentStep(env.DB, run, await settingsOf(env)), line = await lineStep(env, run);
        return begun === null ? line : { ...line, note: [`a new segment of the trial: ${begun}`, line.note].filter(Boolean).join('; ') };
      },
    },
  ];
}
