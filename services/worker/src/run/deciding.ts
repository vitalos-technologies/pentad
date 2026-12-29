// The evening's last steps: who may be bought, what the manager says, the day's loss, and what becomes a call or a proposal
// (docs/20-architecture.md section 2). They need the broker, so they join the run when there is one.
import { managerStep, storedAnswer } from '../agents/manager.ts';
import type { ResearchDeps } from '../agents/research.ts';
import type { Desk } from '../broker/state.ts';
import { lossCheck } from '../broker/value.ts';
import { whyNoBuys, type Env } from '../env.ts';
import { candidatesStep } from '../pipeline/candidates.ts';
import { publishStep } from '../pipeline/publish.ts';
import type { Held, ThinkingStep } from './daily.ts';

/** What is held, for the research. A kind of holding Pentad does not know has no research and counts by its value in the limits. */
export const heldAt = async (desk: Desk): Promise<Held[]> =>
  (await desk.broker.positions()).flatMap(({ symbol, assetClass, qty }) => (qty === 0n || assetClass === 'other' ? [] : [{ symbol, assetClass }]));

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
        return publishStep(desk, run, { answer: await storedAnswer(env, run) ?? null, whyNoBuys: () => whyNoBuys(env) });
      },
    },
  ];
}
