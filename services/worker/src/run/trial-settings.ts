// The one list of what counts as a change in the paper trial (EVL-003, OPS-021). It needs nothing of Cloudflare's, so that a script can
// load it with plain Node and compare two commits: `settingsOf` with the two model ids of services/worker/wrangler.jsonc. Nor does it load a
// package from outside, because the gate's script runs with Cloudflare's key. So the prompt's version comes from the prompt itself and not
// from agents/setups.ts, which needs zod; a test holds the two together.
import entities from '../../../../config/entities.json' with { type: 'json' };
import providers from '../../../../config/providers.json' with { type: 'json' };
import trading from '../../../../config/trading.json' with { type: 'json' };
import { VERSION as PROMPT_VERSION } from '../agents/prompts/v3.ts';
import type { Env } from '../env.ts';
import { everydayOf, type Entity } from '../pipeline/everyday.ts';

/**
 * The rules in code cannot be compared, so they have a number. Whoever changes one in packages/core, in the validators or in the
 * grading that could change a call, an order or a grade raises it in the same pull request and says why (docs/55-evaluation-protocol.md).
 */
export const RULES = { version: 8, why: "Alpaca's news and its names of companies stay out of the model, a sheet says how many new filings it leaves off, the manager's format asks for a check each time, a check that had nothing to judge is not graded (SCR-011), a name whose news did not come this evening is not bought, and grave headlines are found under more names and wordings" };

/** What a segment's `baseline_json` holds, the first one's of Phase 9 included (EVL-001). */
export interface Settings { config: string; rules: number; prompt: string; research_model: string; manager_model: string; /** The providers that are asked, by name. */ sources: string; /** The everyday names by which the news brake knows a company, as a hash. */ names: string }

/**
 * Which providers are asked, and no more: how often they may be asked changes no call. What the agents are given of an answer is code, so it
 * is in RULES. FRED is left out: its dates are on the Calendar alone, and no agent, order or grade reads them (DAT-042). X is in trading.json.
 */
export const sourcesOf = ({ switched_off: off, ...all }: { switched_off: readonly string[] } & Record<string, unknown>): string =>
  Object.keys(all).filter(name => !name.startsWith('_') && name !== 'fred' && !off.includes(name)).sort().join(', ');

const sha256 = async (text: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');
/** The rules and limits as one hash. A remark, any key that begins with "_", is none of them. The gate of the trial's baseline asks for the same one. */
export const configHash = (config: object): Promise<string> => sha256(JSON.stringify(config, (key, value: unknown) => (key.startsWith('_') ? undefined : value)));
/**
 * The everyday names that decide whom the news brake stops. A new list of names is no change of settings, so an entry for a name that wasn't there
 * before says so with `added`, its day, and is left out; without it the entry counts. The order of the file means nothing.
 */
export const namesHash = (names: readonly Entity[]): Promise<string> =>
  sha256(JSON.stringify(names.filter(e => e.added === undefined).sort((a, b) => (a.symbol < b.symbol ? -1 : 1)).map(e => [e.symbol, everydayOf(e)])));
export const settingsOf = async (env: Pick<Env, 'AI_MODEL_RESEARCH' | 'AI_MODEL_MANAGER'>): Promise<Settings> =>
  ({ config: await configHash(trading), rules: RULES.version, prompt: PROMPT_VERSION, research_model: env.AI_MODEL_RESEARCH, manager_model: env.AI_MODEL_MANAGER, sources: sourcesOf(providers), names: await namesHash(entities.names) });
/** The `rules_hash` of a run: all of them but the prompt, which has a column of its own. */
export const rulesHash = ({ config, rules, research_model, manager_model, sources, names }: Settings): Promise<string> => sha256(JSON.stringify([config, rules, research_model, manager_model, sources, names]));
