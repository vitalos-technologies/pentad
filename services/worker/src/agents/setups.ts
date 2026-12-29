// The three agents: which model, which prompt, which limits (AGT-001, AGT-002). Model ids are handed in from the
// environment; none is written here.
import type { AgentSetup } from './ask.ts';
import * as prompts from './prompts/v1.ts';
import { FundamentalsAnswer, ManagerAnswer, SentimentAnswer } from './schemas.ts';

export const PROMPT_VERSION = prompts.VERSION;

/** AI_MODEL_RESEARCH and AI_MODEL_MANAGER. */
export interface Models { research: string; manager: string }

/** What research leaves under the cap, so a day of long sheets cannot use up the manager's call. $0.25. */
const FOR_THE_MANAGER_MICRO = 250_000;

interface Setups { fundamentals: AgentSetup<FundamentalsAnswer>; sentiment: AgentSetup<SentimentAnswer>; manager: AgentSetup<ManagerAnswer> }

export function agentSetups(models: Models): Setups {
  const research = { model: models.research, promptVersion: PROMPT_VERSION, maxTokens: 700, thinking: false, timeoutMs: 30_000, keepMicro: FOR_THE_MANAGER_MICRO };
  return {
    fundamentals: { ...research, agent: 'fundamentals', system: prompts.FUNDAMENTALS, schema: FundamentalsAnswer },
    sentiment: { ...research, agent: 'sentiment', system: prompts.SENTIMENT, schema: SentimentAnswer },
    manager: { agent: 'manager', model: models.manager, promptVersion: PROMPT_VERSION, system: prompts.MANAGER, schema: ManagerAnswer, maxTokens: 8000, thinking: true, timeoutMs: 120_000, keepMicro: 0 },
  };
}
