// Cash dividends, spin-offs and mergers as a provider lists them (DAT-013): insert-only, read as of a moment.
import type { Batch, PriceChange } from '../providers/types.ts';
import { instant } from './asof.ts';
import { ulid } from './ids.ts';
import { noteSlow, writeRows } from './write.ts';

const KINDS = ['cash_dividend', 'spin_off', 'cash_merger', 'stock_merger', 'stock_and_cash_merger'];

/** `amount` is a dividend's cash for each share, and null for the other kinds. No `currency`: the provider gave none (US dollars, or not known). */
export interface ListedEvent { id: string; symbol: string; kind: string; exDate: string; amount: string | null; currency: string | null; fetchedAt: string }

/** Every event listed as of a moment, those still to come included, by name and then by day. `id` is the provider's. */
export async function listedEventsAsOf(db: D1Database, symbols: readonly string[], asOf: string): Promise<ListedEvent[]> {
  const sql = `SELECT e.provider_id AS id, e.symbol, e.kind, e.ex_date AS exDate, e.amount, e.currency, e.fetched_at AS fetchedAt FROM listed_events e
    WHERE e.symbol IN (SELECT value FROM json_each(?1)) AND e.listed = 1
      AND e.fetched_at = (SELECT MAX(v.fetched_at) FROM listed_events v WHERE v.provider_id = e.provider_id AND v.fetched_at <= ?2)
    ORDER BY e.symbol, e.ex_date, e.provider_id`;
  const { results, meta } = await db.prepare(sql).bind(JSON.stringify(symbols), instant(asOf)).all<ListedEvent>();
  noteSlow(sql, meta.duration);
  return results;
}

/**
 * Adds what is new or changed in a fresh list. A stored event that is not on it any more and whose day is `today` or later was
 * taken off: that is a row too, and only a list read whole can say so. An event without an id, a dividend without a readable
 * amount and two listings of one event that disagree are left out and counted.
 */
export async function addEvents(db: D1Database, symbols: readonly string[], list: Batch<PriceChange>, today: string, now: string): Promise<{ added: number; unclear: number }> {
  const at = instant(now);
  const heard = new Map<string, { row: object; words: string } | null>();
  let unreadable = 0;
  for (const { id, symbol, kind, exDate, amount = null, currency = null, rawId, fetchedAt } of list.rows) {
    if (!KINDS.includes(kind)) continue;
    if (!id) { unreadable++; continue; }
    const words = [symbol, kind, exDate, amount, currency].join('|'), seen = heard.get(id);
    const clear = (kind !== 'cash_dividend' || amount !== null) && (seen === undefined || seen?.words === words);
    heard.set(id, clear ? { words, row: { providerId: id, symbol, kind, exDate, amount, currency, listed: 1, rawId, fetchedAt } } : null);
  }
  const rows = [...heard.values()].flatMap(h => (h ? [h.row] : []));
  const unclear = unreadable + heard.size - rows.length;
  if (list.complete && list.bad === 0 && !unreadable) {
    for (const e of await listedEventsAsOf(db, symbols, at)) if (e.exDate >= today && !heard.has(e.id)) rows.push({ providerId: e.id, symbol: e.symbol, kind: e.kind, exDate: e.exDate, amount: null, currency: null, listed: 0, rawId: null, fetchedAt: at });
  }
  const added = await writeRows(db, `INSERT INTO listed_events (id, provider_id, symbol, kind, ex_date, amount, currency, listed, raw_id, fetched_at)
    SELECT j.value ->> 'id', j.value ->> 'providerId', j.value ->> 'symbol', j.value ->> 'kind', j.value ->> 'exDate', j.value ->> 'amount', j.value ->> 'currency', j.value ->> 'listed', j.value ->> 'rawId', j.value ->> 'fetchedAt' FROM json_each(?1) j
    WHERE NOT EXISTS (SELECT 1 FROM listed_events e WHERE e.provider_id = j.value ->> 'providerId' AND e.symbol = j.value ->> 'symbol' AND e.kind = j.value ->> 'kind' AND e.ex_date = j.value ->> 'exDate'
      AND e.amount IS j.value ->> 'amount' AND e.currency IS j.value ->> 'currency' AND e.listed = j.value ->> 'listed' AND e.fetched_at = (SELECT MAX(v.fetched_at) FROM listed_events v WHERE v.provider_id = e.provider_id))`,
  rows.map(r => ({ ...r, id: ulid(Date.parse(at)) })));
  return { added, unclear };
}
