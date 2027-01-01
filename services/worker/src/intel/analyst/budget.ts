// The engine's own share of the day's money (INT-042). It has a stop of its own, and beside that it leaves free what the evening run may need:
// nothing that the evening has set aside or still has to set aside is ever taken by the engine.
import config from '../../../../../config/intelligence.json' with { type: 'json' };
import prices from '../../../../../config/ai-prices.json' with { type: 'json' };
import trading from '../../../../../config/trading.json' with { type: 'json' };
import { d1Ledger, type Ledger } from '../../agents/ledger.ts';
import { Meter } from '../../agents/meter.ts';

const MICRO = 1_000_000, OWN = 'intel:', KEEP = Math.round(config.ai.KEEP_FOR_EVENING_USD * MICRO), ALL = Math.round(trading.budgets.AI_DAILY_BUDGET_USD * MICRO);
/** What the day's calls so far count at, of the engine or of everybody else. */
const spent = (own: boolean): string => `(SELECT COALESCE(SUM(COALESCE(settled_micro, reserved_micro)), 0) FROM ai_spend WHERE london_date = ?1 AND substr(id, 1, ${OWN.length}) ${own ? '=' : '<>'} '${OWN}')`;

export function engineLedger(db: D1Database, londonDate: string): Ledger {
  return {
    // One statement, as in the evening's own ledger: two callers can't both take the last of it.
    async setAside(id, model, micro, limitMicro) {
      if (!id.startsWith(OWN)) throw new Error('a call of the engine has an id of its own');
      const { meta } = await db.prepare(`INSERT INTO ai_spend (id, london_date, model, reserved_micro, created_at) SELECT ?2, ?1, ?3, ?4, ?6
        WHERE NOT EXISTS (SELECT 1 FROM ai_spend WHERE id = ?2) AND ${spent(true)} + ?4 <= ?5 AND ${spent(true)} + ?4 + MAX(?7, ${spent(false)}) <= ?8`)
        .bind(londonDate, id, model, micro, limitMicro, new Date().toISOString(), KEEP, ALL).run();
      if (meta.changes > 0) return 'added';
      return (await db.prepare('SELECT 1 FROM ai_spend WHERE id = ?').bind(id).first()) ? 'taken' : 'over';
    },
    settle: (id, micro) => d1Ledger(db, londonDate).settle(id, micro),
    spentMicro: async () => (await db.prepare(`SELECT ${spent(true)} AS micro`).bind(londonDate).first<{ micro: number }>())!.micro,
  };
}
export const engineMeter = (db: D1Database, londonDate: string): Meter => new Meter(config.ai.INTEL_AI_DAILY_USD, engineLedger(db, londonDate), prices);
