// The evening's last steps: who may be bought, what the manager says, the day's loss, and what becomes a call or a proposal
// (docs/20-architecture.md section 2). They need the broker, so they join the run when there is one.
import type { ManagerDecision } from '@pentad/core/manager';
import { managerStep, type ManagerDecisions } from '../agents/manager.ts';
import type { ResearchDeps } from '../agents/research.ts';
import { readGateState as readAccount, type Desk } from '../broker/state.ts';
import { lossCheck } from '../broker/value.ts';
import { whyNoBuys, type Env } from '../env.ts';
import { candidatesStep } from '../pipeline/candidates.ts';
import { publishStep } from '../pipeline/publish.ts';
import type { GateState } from '../pipeline/state.ts';
import type { Held, ThinkingStep } from './daily.ts';

/** What is held, for the research. A kind of holding Pentad does not know has no research and counts by its value in the limits. */
export const heldAt = async (desk: Desk): Promise<Held[]> =>
  (await desk.broker.positions()).flatMap(({ symbol, assetClass, qty }) => (qty === 0n || assetClass === 'other' ? [] : [{ symbol, assetClass }]));

/** With a reason, every buy is handed on as refused. Holds and sells stand. */
function withoutBuys(answer: ManagerDecisions, why: string): ManagerDecisions {
  const isBuy = (d: ManagerDecision): boolean => d.action === 'buy';
  return { decisions: answer.decisions.filter(d => !isBuy(d)), refused: [...answer.refused, ...answer.decisions.filter(isBuy).map(({ symbol, action }) => ({ symbol, action, reason: why }))] };
}

const READS = 3;
/**
 * The account for publish. What could not be read is null and blocks, and the evening is published once, so a read that
 * failed for a moment is done again before it may cost the evening its proposals. Without the figures every size rests on
 * it is an error, and nothing is proposed.
 */
async function readState(desk: Desk, accountId: string): Promise<GateState> {
  let s = await readAccount(desk, accountId);
  for (let k = 1; k < READS && Object.values(s).includes(null); k++) s = await readAccount(desk, accountId);
  const { mode, cashCents, reservedCents, positions, openOrders, portfolioValueCents } = s;
  if (mode === null || cashCents === null || reservedCents === null || positions === null || openOrders === null || portfolioValueCents === null) throw new Error('the account could not be read whole');
  return { ...s, mode, cashCents, reservedCents, positions, openOrders, portfolioValueCents };
}

/** `deps` is asked for inside the step, because without a key on live data it is an error. */
export function decidingSteps(env: Env, desk: Desk | null, deps: () => ResearchDeps): ThinkingStep[] {
  if (!desk) return [];
  return [
    { name: 'candidates', work: run => candidatesStep(env, run, desk.broker) },
    // The answer is the step's own result, which the Workflow keeps: a restart of publish reads the same one.
    { name: 'manager', work: async run => { const { answer, ...said } = await managerStep(env, run, desk.broker, deps); return { ...said, value: answer }; } },
    { name: 'loss_check', work: async run => { const whole = await lossCheck(desk, run.accountId); return { items: 1, dropped: 0, costMicroUsd: 0, note: whole ? null : "the day's loss could not be measured", whole }; } },
    {
      name: 'publish',
      work: async (run, _held, before) => {
        // Nothing from the manager, or a step that failed, is the same: every holding holds and nothing is bought.
        const answer = (before.get('manager') ?? null) as ManagerDecisions | null, why = await whyNoBuys(env);
        return publishStep(env, run, { answer: answer && why ? withoutBuys(answer, why) : answer, state: await readState(desk, run.accountId), broker: desk.broker });
      },
    },
  ];
}
