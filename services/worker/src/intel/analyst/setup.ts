// Which model, which words, which limits: single names go to AI_MODEL_RESEARCH, the day's market brief to AI_MODEL_MANAGER.
import type { AgentSetup } from '../../agents/ask.ts';
import type { Models } from '../../agents/setups.ts';
import { AnalystFormat, type AnalystAnswer } from './answer.ts';
import { MARKET, NAME, VERSION } from './prompt.ts';

/** What a name leaves of the engine's day for the brief and for portfolio B's manager, which both come last, each twice over. $0.80. */
const FOR_THE_EVENING_MICRO = 800_000;

export function analystSetups(models: Models): Record<'name' | 'market', AgentSetup<AnalystAnswer>> {
  const both = { agent: 'analyst', promptVersion: VERSION, schema: AnalystFormat } as const;
  return {
    name: { ...both, model: models.research, system: NAME, maxTokens: 3500, thinking: false, timeoutMs: 60_000, keepMicro: FOR_THE_EVENING_MICRO },
    market: { ...both, model: models.manager, system: MARKET, maxTokens: 8000, thinking: true, timeoutMs: 120_000, keepMicro: 0 },
  };
}
