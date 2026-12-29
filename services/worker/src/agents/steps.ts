// The research part of the evening run, as the run takes it (ARC-005, ENG-030 to ENG-034): the sheets, ten names a step, and what came of it.
import trading from '../../../../config/trading.json';
import type { Env } from '../env.ts';
import type { Run, StepResult } from '../pipeline/run.ts';
import { agentDeps } from './deps.ts';
import { BATCH, namesLeft, researchReport, researchStep, sheetsStep } from './research.ts';

export interface AgentStep { name: string; /** `whole` is false when the run is not complete because of this step. */ work: (run: Run, held: string[]) => Promise<StepResult & { whole?: boolean }> }

/** Held names that have left the universe are researched too. More than this many, and the result says how many were left. */
const LEFT_BUT_HELD = 20;
const { UNIVERSE_US, UNIVERSE_GLOBAL, UNIVERSE_CRYPTO } = trading.universe;
/** The run's list of steps is fixed before its universe is known, so there are enough for the largest. A step with nobody left does nothing. */
export const RESEARCH_STEPS = Math.ceil((UNIVERSE_US + UNIVERSE_GLOBAL + UNIVERSE_CRYPTO + LEFT_BUT_HELD) / BATCH);

export function researchSteps(env: Env): AgentStep[] {
  const sheets: AgentStep = { name: 'sheets', work: (run, held) => sheetsStep(env, run, held) };
  // One plain row, and not seventeen steps that each fail three times. A made-up verdict never stands beside a real price.
  if (env.DATA_SOURCE === 'live' && !env.ANTHROPIC_API_KEY) return [sheets, { name: 'research', work: async (run, held) => ({ items: 0, dropped: await namesLeft(env.DB, run, held), costMicroUsd: 0, note: 'nobody was asked: there is no key for the model', whole: false }) }];
  return [sheets, ...Array.from({ length: RESEARCH_STEPS }, (_, k): AgentStep => ({
    name: `research ${k + 1}`,
    work: (run, held) => researchStep(env, run, held, agentDeps(env)),
  })), { name: 'research result', work: (run, held) => researchReport(env.DB, run, held) }];
}
