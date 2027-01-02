// The engine's own share of the day's money (INT-042). It has a stop of its own, and beside that it leaves free what the evening run may need:
// nothing that the evening has set aside or still has to set aside is ever taken by the engine.
import config from '../../../../../config/intelligence.json' with { type: 'json' };
import prices from '../../../../../config/ai-prices.json' with { type: 'json' };
import trading from '../../../../../config/trading.json' with { type: 'json' };
import { d1Ledger, type Ledger } from '../../agents/ledger.ts';
import { Meter } from '../../agents/meter.ts';

const MICRO = 1_000_000, OWN = 'intel:', KEEP = Math.round(config.ai.KEEP_FOR_EVENING_USD * MICRO), ALL = Math.round(trading.budgets.AI_DAILY_BUDGET_USD * MICRO);
/** A part of the engine with a limit of its own inside the engine's: the newsroom (INT-075). Its calls all have an id that begins so. */
export interface Part { prefix: string; micro: number }
export const NEWSROOM: Part = { prefix: 'intel:newsroom:', micro: Math.round(config.ai.NEWSROOM_DAILY_USD * MICRO) };
/** What its articles may take of that: five cents stay for the chief editor, without whom none of them comes out. */
export const ARTICLES: Part = { ...NEWSROOM, micro: NEWSROOM.micro - 50_000 };
/** What the day's calls so far count at, of the engine or of everybody else. */
const spent = (own: boolean): string => `(SELECT COALESCE(SUM(COALESCE(settled_micro, reserved_micro)), 0) FROM ai_spend WHERE london_date = ?1 AND substr(id, 1, ${OWN.length}) ${own ? '=' : '<>'} '${OWN}')`;

/** Whether so much (?2) fits under the engine's limit for this caller (?3), under what the evening may need (?4, ?5) and under the part's own (?6, ?7). */
const FITS = `${spent(true)} + ?2 <= ?3 AND ${spent(true)} + ?2 + MAX(?4, ${spent(false)}) <= ?5
  AND (?6 IS NULL OR (SELECT COALESCE(SUM(COALESCE(settled_micro, reserved_micro)), 0) FROM ai_spend WHERE london_date = ?1 AND substr(id, 1, length(?6)) = ?6) + ?2 <= ?7)`;
const limits = (londonDate: string, micro: number, limitMicro: number, part: Part | null): unknown[] => [londonDate, micro, limitMicro, KEEP, ALL, part?.prefix ?? null, part?.micro ?? null];

export function engineLedger(db: D1Database, londonDate: string, part: Part | null = null): Ledger {
  return {
    // One statement, as in the evening's own ledger: two callers can't both take the last of it.
    async setAside(id, model, micro, limitMicro) {
      if (!id.startsWith(part?.prefix ?? OWN)) throw new Error('a call of the engine has an id of its own');
      const { meta } = await db.prepare(`INSERT INTO ai_spend (id, london_date, model, reserved_micro, created_at) SELECT ?8, ?1, ?9, ?2, ?10 WHERE NOT EXISTS (SELECT 1 FROM ai_spend WHERE id = ?8) AND ${FITS}`)
        .bind(...limits(londonDate, micro, limitMicro, part), id, model, new Date().toISOString()).run();
      if (meta.changes > 0) return 'added';
      return (await db.prepare('SELECT 1 FROM ai_spend WHERE id = ?').bind(id).first()) ? 'taken' : 'over';
    },
    settle: (id, micro) => d1Ledger(db, londonDate).settle(id, micro),
    spentMicro: async () => (await db.prepare(`SELECT ${spent(true)} AS micro`).bind(londonDate).first<{ micro: number }>())!.micro,
  };
}
export const engineMeter = (db: D1Database, londonDate: string): Meter => new Meter(config.ai.INTEL_AI_DAILY_USD, engineLedger(db, londonDate), prices);

/** A call before it is made: its model, its words and the longest answer it may give. */
export interface Ahead { model: string; promptBytes: number; maxTokens: number }
/** A meter that can also say whether several calls would fit together, each at its dearest. It sets nothing aside: that is done call by call. */
export interface PartMeter extends Meter { hasRoom(calls: readonly Ahead[], keepMicro: number): Promise<boolean> }
export const newsroomMeter = (db: D1Database, londonDate: string, part: Part = NEWSROOM): PartMeter => Object.assign(new Meter(config.ai.INTEL_AI_DAILY_USD, engineLedger(db, londonDate, part), prices), {
  async hasRoom(calls: readonly Ahead[], keepMicro: number): Promise<boolean> {
    // The same sum as the meter's own, which adds 1,000 tokens that the API puts round an answer's format.
    const all = calls.reduce((sum, c) => { const p = (prices.models as Record<string, { input_per_mtok: number; output_per_mtok: number }>)[c.model]; if (!p) throw new Error(`no price for the model ${c.model}`); return sum + Math.ceil((c.promptBytes + 1000) * p.input_per_mtok + c.maxTokens * p.output_per_mtok); }, 0);
    return (await db.prepare(`SELECT ${FITS} AS fits`).bind(...limits(londonDate, all, Math.floor(config.ai.INTEL_AI_DAILY_USD * MICRO) - keepMicro, part)).first<{ fits: number }>())!.fits === 1;
  },
});
