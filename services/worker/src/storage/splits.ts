// The splits a provider lists for a share (DAT-013): insert-only, read as of a moment.
import { SPLIT_KINDS } from '../providers/splits.ts';
import type { Batch, PriceChange } from '../providers/types.ts';
import { instant } from './asof.ts';
import { ulid } from './ids.ts';
import { noteSlow, writeRows } from './write.ts';

/** `newRate` shares are held after for each `oldRate` before, both as decimal text. */
export interface StoredSplit { symbol: string; kind: string; exDate: string; newRate: string; oldRate: string; fetchedAt: string }

/** Every split listed as of a moment, those still to come included, by name and then by day. */
export async function splitsAsOf(db: D1Database, symbols: readonly string[], asOf: string): Promise<StoredSplit[]> {
  const sql = `SELECT s.symbol, s.kind, s.ex_date AS exDate, s.new_rate AS newRate, s.old_rate AS oldRate, s.fetched_at AS fetchedAt FROM listed_splits s
    WHERE s.symbol IN (SELECT value FROM json_each(?1)) AND s.new_rate IS NOT NULL
      AND s.fetched_at = (SELECT MAX(v.fetched_at) FROM listed_splits v WHERE v.symbol = s.symbol AND v.kind = s.kind AND v.ex_date = s.ex_date AND v.fetched_at <= ?2)
    ORDER BY s.symbol, s.ex_date, s.kind`;
  const { results, meta } = await db.prepare(sql).bind(JSON.stringify(symbols), instant(asOf)).all<StoredSplit>();
  noteSlow(sql, meta.duration);
  return results;
}

/**
 * Adds what is new or changed in a fresh list. A stored split that is not on it any more and whose day is `today` or later was
 * taken off, or moved: that is a row too. Only a list read whole can say so. Two listings of one split that disagree are both
 * left out and counted.
 */
export async function addSplits(db: D1Database, symbols: readonly string[], list: Batch<PriceChange>, today: string, now: string): Promise<{ added: number; unclear: number }> {
  const key = (s: { symbol: string; kind: string; exDate: string }): string => `${s.symbol} ${s.kind} ${s.exDate}`;
  const heard = new Map<string, { row: object; rates: string } | null>();
  for (const { symbol, kind, exDate, rates, rawId, fetchedAt } of list.rows) {
    if (!SPLIT_KINDS.includes(kind) || !rates) continue;
    const k = key({ symbol, kind, exDate }), text = rates.join(' '), seen = heard.get(k);
    heard.set(k, seen === undefined || seen?.rates === text ? { rates: text, row: { symbol, kind, exDate, newRate: rates[0], oldRate: rates[1], rawId, fetchedAt } } : null);
  }
  const at = instant(now);
  const gone = list.complete && list.bad === 0 ? (await splitsAsOf(db, symbols, at)).filter(s => s.exDate >= today && !heard.has(key(s))) : [];
  const clear = [...heard.values()].flatMap(h => (h ? [h.row] : []));
  const rows = [...clear, ...gone.map(({ symbol, kind, exDate }) => ({ symbol, kind, exDate, newRate: null, oldRate: null, rawId: null, fetchedAt: at }))];
  const added = await writeRows(db, `INSERT INTO listed_splits (id, symbol, kind, ex_date, new_rate, old_rate, raw_id, fetched_at)
    SELECT j.value ->> 'id', j.value ->> 'symbol', j.value ->> 'kind', j.value ->> 'exDate', j.value ->> 'newRate', j.value ->> 'oldRate', j.value ->> 'rawId', j.value ->> 'fetchedAt' FROM json_each(?1) j
    WHERE NOT EXISTS (SELECT 1 FROM listed_splits s WHERE s.symbol = j.value ->> 'symbol' AND s.kind = j.value ->> 'kind' AND s.ex_date = j.value ->> 'exDate' AND s.new_rate IS j.value ->> 'newRate' AND s.old_rate IS j.value ->> 'oldRate'
      AND s.fetched_at = (SELECT MAX(v.fetched_at) FROM listed_splits v WHERE v.symbol = s.symbol AND v.kind = s.kind AND v.ex_date = s.ex_date))`, rows.map(r => ({ ...r, id: ulid(Date.parse(at)) })));
  return { added, unclear: heard.size - clear.length };
}
