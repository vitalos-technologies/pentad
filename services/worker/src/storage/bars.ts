// Daily bars: append-only, read as of a moment (DAT-003, DBS-003).
import type { Bar, Stored } from '../providers/types.ts';
import { fromNewYork } from '../providers/zones.ts';
import { instant } from './asof.ts';
import { countLost, distinct, noteSlow, writeRows, type Written } from './write.ts';

const NEWEST = '(SELECT MAX(v.fetched_at) FROM bars_daily v WHERE v.symbol = b.symbol AND v.session_date = b.session_date';
const COLUMNS = 'symbol, session_date, open, high, low, close, volume, price_source, raw_id, fetched_at';
const FROM_JSON = `INSERT OR IGNORE INTO bars_daily (${COLUMNS}) SELECT j.value ->> 'symbol', j.value ->> 'sessionDate', j.value ->> 'open', j.value ->> 'high', j.value ->> 'low', j.value ->> 'close', j.value ->> 'volume', j.value ->> 'source', j.value ->> 'rawId', j.value ->> 'fetchedAt' FROM json_each(?1) j
  WHERE NOT EXISTS (SELECT 1 FROM bars_daily k WHERE k.symbol = j.value ->> 'symbol' AND k.session_date = j.value ->> 'sessionDate' AND k.fetched_at = j.value ->> 'fetchedAt')`;

const SAME = `b.open = j.value ->> 'open' AND b.high = j.value ->> 'high' AND b.low = j.value ->> 'low' AND b.close = j.value ->> 'close' AND b.volume = j.value ->> 'volume' AND b.price_source = j.value ->> 'source'`;
const LOST = `SELECT COUNT(*) AS n FROM json_each(?1) j WHERE NOT EXISTS (SELECT 1 FROM bars_daily b WHERE b.symbol = j.value ->> 'symbol' AND b.session_date = j.value ->> 'sessionDate' AND ${SAME})`;

async function add(db: D1Database, sql: string, rows: readonly (Bar & Stored)[]): Promise<Written> {
  return { added: await writeRows(db, sql, distinct(rows, b => `${b.symbol} ${b.sessionDate} ${b.fetchedAt}`)), lost: await countLost(db, LOST, rows) };
}

/** From when a day's bar can be the last word on it: 16:00 in New York for a share, the end of the UTC day for a coin. */
export const finalAt = (b: Pick<Bar, 'sessionDate'> & { source: string }): string =>
  (b.source === 'alpaca_us' ? new Date(Date.parse(b.sessionDate) + 86_400_000).toISOString() : fromNewYork(b.sessionDate, '16:00'));

/** Adds the bars that are new or differ from the newest one stored, so asking for the same days again costs nothing.
 * A bar with the same figures is still added when the stored one came before its day was over and this one after: a reader
 * takes only the second as a close. */
export const addBars = (db: D1Database, rows: readonly (Bar & Stored)[]): Promise<Written> =>
  add(db, `${FROM_JSON} AND NOT EXISTS (SELECT 1 FROM bars_daily b WHERE b.symbol = j.value ->> 'symbol' AND b.session_date = j.value ->> 'sessionDate' AND b.fetched_at = ${NEWEST}) AND ${SAME}
    AND (b.fetched_at >= j.value ->> 'finalAt' OR j.value ->> 'fetchedAt' < j.value ->> 'finalAt'))`, rows.map(r => ({ ...r, finalAt: finalAt(r) })));

/** Adds every bar, changed or not: a history fetched again after a split or a dividend (DAT-013). */
export const addHistory = (db: D1Database, rows: readonly (Bar & Stored)[]): Promise<Written> => add(db, FROM_JSON, rows);

export interface StoredBar { symbol: string; sessionDate: string; open: string; high: string; low: string; close: string; volume: string; source: string; fetchedAt: string }

/**
 * Each session's newest bar among those fetched at or before `asOf`, from `from` to `to`, by symbol and then by day.
 * A coin's bar for the day still running can be among them: ask with `to` at the last complete UTC day.
 * A name's 500 sessions are about 100 KB, so ask for the names in groups.
 */
export async function barsAsOf(db: D1Database, symbols: readonly string[], from: string, to: string, asOf: string): Promise<StoredBar[]> {
  const sql = `SELECT b.symbol, b.session_date AS sessionDate, b.open, b.high, b.low, b.close, b.volume, b.price_source AS source, b.fetched_at AS fetchedAt
    FROM bars_daily b WHERE b.symbol IN (SELECT value FROM json_each(?1)) AND b.session_date BETWEEN ?2 AND ?3 AND b.fetched_at = ${NEWEST} AND v.fetched_at <= ?4)
    ORDER BY b.symbol, b.session_date`;
  const { results, meta } = await db.prepare(sql).bind(JSON.stringify(symbols), from, to, instant(asOf)).all<StoredBar>();
  noteSlow(sql, meta.duration);
  return results;
}

/** The first and the last day with a share's bar, as of a moment. Null while there is none. */
export async function shareDaysAsOf(db: D1Database, asOf: string): Promise<{ first: string; last: string } | null> {
  const got = await db.prepare("SELECT MIN(session_date) AS first, MAX(session_date) AS last FROM bars_daily WHERE price_source <> 'alpaca_us' AND fetched_at <= ?").bind(instant(asOf)).first<{ first: string | null; last: string | null }>();
  return got?.first && got.last ? { first: got.first, last: got.last } : null;
}

/** A session's open as it was first stored, and when. */
export const firstOpen = (db: D1Database, symbol: string, date: string, asOf: string): Promise<{ open: string; fetchedAt: string } | null> =>
  db.prepare('SELECT open, fetched_at AS fetchedAt FROM bars_daily WHERE symbol = ? AND session_date = ? AND fetched_at <= ? ORDER BY fetched_at LIMIT 1').bind(symbol, date, instant(asOf)).first();
