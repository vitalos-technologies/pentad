// The one list of what counts as a change in the paper trial (EVL-003, OPS-021). It needs nothing of Cloudflare's, so that a script can
// load it with plain Node and compare two commits: `settingsOf` with the two model ids of services/worker/wrangler.jsonc.
import trading from '../../../../config/trading.json' with { type: 'json' };
import { PROMPT_VERSION } from '../agents/setups.ts';
import type { Env } from '../env.ts';

/**
 * The rules in code cannot be compared, so they have a number. Whoever changes one in packages/core, in the validators or in the
 * grading that could change a call, an order or a grade raises it in the same pull request and says why (docs/55-evaluation-protocol.md).
 */
export const RULES = { version: 2, why: 'the model picks and code writes; Fundamentals reads no news (ADR-021)' };

/** What a segment's `baseline_json` holds, the first one's of Phase 9 included (EVL-001). */
export interface Settings { config: string; rules: number; prompt: string; research_model: string; manager_model: string }

const sha256 = async (text: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');
export const settingsOf = async (env: Pick<Env, 'AI_MODEL_RESEARCH' | 'AI_MODEL_MANAGER'>): Promise<Settings> =>
  ({ config: await sha256(JSON.stringify(trading)), rules: RULES.version, prompt: PROMPT_VERSION, research_model: env.AI_MODEL_RESEARCH, manager_model: env.AI_MODEL_MANAGER });
/** The `rules_hash` of a run: all of them but the prompt, which has a column of its own. */
export const rulesHash = ({ config, rules, research_model, manager_model }: Settings): Promise<string> => sha256(JSON.stringify([config, rules, research_model, manager_model]));
