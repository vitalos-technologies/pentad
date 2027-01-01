// What the research and manager steps run on, from the Worker's settings. The real model is used only with live data: on
// the sample or recorded data the fake answers, whether or not a key is set, so a preview can never spend money. In production it
// never answers: what it makes up would stand in the real journal under the real model's name.
import { NEWS_IS_USED } from './outlets.ts';
import type { Env } from '../env.ts';
import { fakeModel } from './fake-model.ts';
import { anthropicModel } from './model.ts';
import type { ResearchDeps } from './research.ts';

/** For both steps, the sheets and the questions. */
export const newsIsUsed = NEWS_IS_USED;
export function agentDeps(env: Pick<Env, 'APP_ENV' | 'DATA_SOURCE' | 'ANTHROPIC_API_KEY' | 'AI_MODEL_RESEARCH' | 'AI_MODEL_MANAGER'>): ResearchDeps {
  if (env.APP_ENV === 'production' && env.DATA_SOURCE !== 'live') throw new Error('no agent is asked in production without live data');
  return {
    // Live data without a key is an error: a made-up verdict must never stand beside a real price.
    model: env.DATA_SOURCE === 'live' ? anthropicModel(env.ANTHROPIC_API_KEY ?? '') : fakeModel(),
    models: { research: env.AI_MODEL_RESEARCH, manager: env.AI_MODEL_MANAGER }, newsIsUsed,
  };
}
