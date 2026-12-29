// What an evening is run with: the settings, the prompts, the models and the rules. A change in the paper trial begins a new
// segment, so that no result is blended out of two systems (AGT-030, EVL-003, ADR-009).
import trading from '../../../../config/trading.json';
import { londonDate } from '@pentad/core/days';
import { PROMPT_VERSION } from '../agents/setups.ts';
import type { Env } from '../env.ts';
import { startSegment } from '../pipeline/line.ts';
import type { Run } from '../pipeline/run.ts';
import { membersOfVersion } from '../storage/members.ts';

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

const WORDS: Record<keyof Settings, (then: string, now: string) => string> = {
  config: () => 'config/trading.json changed', rules: (then, now) => `rules ${then} to ${now} (${RULES.why})`, prompt: (then, now) => `prompt ${then} to ${now}`,
  research_model: (then, now) => `research model ${then} to ${now}`, manager_model: (then, now) => `manager model ${then} to ${now}`,
};

/**
 * Begins a new segment at tonight's close when the settings are no longer those the newest one began with, and says why; null when
 * there is nothing to begin. No segment at all means no trial: its first one is written on the Owner's word (Phase 9). Without a close
 * tonight it waits for the next one, and so it does when this run began before the change.
 */
export async function segmentStep(db: D1Database, run: Run, settings: Settings): Promise<string | null> {
  const newest = await db.prepare('SELECT started_on AS startedOn, baseline_json AS baseline FROM trial_segments WHERE account_id = ? ORDER BY started_on DESC, rowid DESC LIMIT 1').bind(run.accountId).first<{ startedOn: string; baseline: string }>();
  if (!newest || !run.usSession || newest.startedOn >= run.usSession) return null;
  const then = JSON.parse(newest.baseline) as Partial<Settings>;
  const changed = (Object.keys(WORDS) as (keyof Settings)[]).filter(k => then[k] !== settings[k]);
  if (!changed.length) return null;

  const hash = await rulesHash(settings);
  const [ran, first, closes] = await db.batch([
    db.prepare('SELECT 1 FROM runs WHERE id = ? AND rules_hash = ? AND prompt_version = ?').bind(run.runId, hash, settings.prompt),
    // The first of the runs up to this one that all had these settings.
    db.prepare(`SELECT MIN(london_date) AS day FROM runs WHERE account_id = ?1 AND kind = 'daily' AND london_date <= ?2 AND rules_hash = ?3 AND prompt_version = ?4
      AND london_date > COALESCE((SELECT MAX(london_date) FROM runs WHERE account_id = ?1 AND kind = 'daily' AND london_date <= ?2 AND NOT (rules_hash = ?3 AND prompt_version = ?4)), '')`).bind(run.accountId, run.londonDate, hash, settings.prompt),
    // The close the line reads for this day (pipeline/line.ts): the first that was read on the day itself.
    db.prepare("SELECT value_cents AS value, created_at AS at FROM equity_snapshots WHERE account_id = ? AND reason = 'close' AND session_date = ? ORDER BY created_at, rowid").bind(run.accountId, run.usSession),
  ]);
  const close = (closes!.results as { value: number; at: string }[]).find(c => londonDate(c.at) === run.usSession);
  if (!ran!.results.length || !close) return null;
  const reason = `${changed.map(k => WORDS[k](String(then[k] ?? 'unknown'), String(settings[k]))).join(', ')}; first run with it: ${(first!.results[0] as { day: string }).day}`;
  const members = (await membersOfVersion(db, run.universeVersion, [])).map(m => m.symbol);
  await startSegment(db, { accountId: run.accountId, startedOn: run.usSession, startingCashCents: BigInt(close.value), members, baseline: settings, reason });
  return reason;
}
