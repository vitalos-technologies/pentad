// Writing the universe (ENG-004). membersOfVersion in storage/members.ts reads it. A version is a set of rows; the next version closes
// them, which is the only change a row ever sees: valid_to goes from empty to a date.
import type { AssetClass } from '@pentad/core/indicators';
import type { Member, RankBy } from '../run/universe.ts';
import { instant } from './asof.ts';
import { ulid } from './ids.ts';

/** The day and what is in it: building the same universe twice on one day gives the same version. */
export async function versionOf(londonDate: string, members: readonly Member[], rankBy: RankBy = 'market_value'): Promise<string> {
  const words = members.map(m => [m.symbol, m.group, m.rank, m.sector, m.qtyStep, m.priceStep, m.name, m.nameSource]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(words)));
  return `${londonDate}-${Array.from(new Uint8Array(digest).subarray(0, 4), b => b.toString(16).padStart(2, '0')).join('')}${rankBy === 'dollars_traded' ? TRADED : ''}`;
}
/** A version says by what it was ranked, so every run, row and export that names it says so too (ADR-019). */
const TRADED = '-traded';
export const rankedBy = (version: string): RankBy => (version.endsWith(TRADED) ? 'dollars_traded' : 'market_value');

export interface OpenMember { symbol: string; country: string | null; rank: number; version: string }
/** Who is in the universe now, for comparing with a new one. */
export async function openMembers(db: D1Database): Promise<OpenMember[]> {
  return (await db.prepare('SELECT symbol, country, rank, universe_version AS version FROM universe_members WHERE valid_to IS NULL ORDER BY symbol').all<OpenMember>()).results;
}

/** The names in force that first came to the list on that day or later. Those of the very first list are not among them. */
export const joinedSince = async (db: D1Database, day: string): Promise<string[]> =>
  (await db.prepare('SELECT symbol FROM universe_members GROUP BY symbol HAVING MIN(valid_from) >= ?1 AND MIN(valid_from) > (SELECT MIN(valid_from) FROM universe_members) AND SUM(valid_to IS NULL) > 0 ORDER BY symbol').bind(day).all<{ symbol: string }>()).results.map(r => r.symbol);

/** The day on which each of `symbols` last came to the list, by that day: a name that left and came back came twice. Without those that have been there since the very first list. */
export const cameLater = async (db: D1Database, symbols: readonly string[], londonDate: string): Promise<Map<string, string>> =>
  new Map((await db.prepare(`SELECT symbol, MAX(valid_from) AS came FROM universe_members m WHERE valid_from <= ?2 AND symbol IN (SELECT value FROM json_each(?1))
      AND NOT EXISTS (SELECT 1 FROM universe_members b WHERE b.symbol = m.symbol AND b.valid_from < m.valid_from AND (b.valid_to IS NULL OR b.valid_to >= m.valid_from))
    GROUP BY symbol HAVING came > (SELECT MIN(valid_from) FROM universe_members)`).bind(JSON.stringify(symbols), londonDate).all<{ symbol: string; came: string }>()).results.map(r => [r.symbol, r.came]));

/** The version in force, and which names came in and went out against the one before it. Null while there is none. */
export async function lastChange(db: D1Database): Promise<{ version: string; came: string[]; went: string[] } | null> {
  const row = await db.prepare(`WITH now AS (SELECT universe_version AS version, MIN(rowid) AS first FROM universe_members WHERE valid_to IS NULL GROUP BY universe_version ORDER BY first DESC LIMIT 1),
      before AS (SELECT symbol FROM universe_members WHERE universe_version = (SELECT m.universe_version FROM universe_members m, now WHERE m.rowid < now.first ORDER BY m.rowid DESC LIMIT 1)),
      members AS (SELECT symbol FROM universe_members WHERE universe_version = (SELECT version FROM now))
    SELECT version, (SELECT json_group_array(symbol) FROM members WHERE symbol NOT IN (SELECT symbol FROM before)) AS came, (SELECT json_group_array(symbol) FROM before WHERE symbol NOT IN (SELECT symbol FROM members)) AS went FROM now`).first<{ version: string; came: string; went: string }>();
  return row && { version: row.version, came: JSON.parse(row.came) as string[], went: JSON.parse(row.went) as string[] };
}

/**
 * Closes the version in force and opens this one, both or neither. Doing it again changes nothing. A day before the one in
 * force is refused: its rows would end before they began, and a replay would read a past that never was.
 */
export async function saveUniverse(db: D1Database, londonDate: string, members: readonly Member[], now: string, rankBy: RankBy = 'market_value', firstPins: { accountId: string; slots: number } | null = null, /** Only while this version, or none, is in force. Asked in the batch itself. */ onlyAfter?: string | null, /** Right after the statement that adds the names, in the same batch: `changes() > 0` there says that they came in. */ also: readonly D1PreparedStatement[] = []): Promise<{ version: string; added: number }> {
  if (!members.length) throw new Error('an empty universe is never saved');
  const version = await versionOf(londonDate, members, rankBy);
  const newest = await db.prepare('SELECT MAX(valid_from) AS at FROM universe_members WHERE valid_to IS NULL').first<string>('at');
  if (newest !== null && newest > londonDate) throw new Error('the universe in force is from a later day');
  // Asked again inside the batch, because another build can finish in between.
  const notLater = (day: string): string => `NOT EXISTS (SELECT 1 FROM universe_members l WHERE l.valid_to IS NULL AND l.valid_from > ${day})`;
  const rows = members.map(m => ({ ...m, id: ulid(Date.parse(instant(now))), assetClass: m.group === 'crypto' ? 'crypto' : 'us_equity' }));
  // With the very first list, once for good (ENG-012): there is a list ever after, so what the Owner makes of the watchlist stays, an empty one too.
  const pins = firstPins && members.filter(m => m.group === 'us').sort((a, b) => a.rank - b.rank).slice(0, firstPins.slots).map(m => m.symbol);
  const results = await db.batch([
    ...(firstPins ? [db.prepare(`INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) SELECT ?1, j.key + 1, j.value, ?3 FROM json_each(?2) j
      WHERE NOT EXISTS (SELECT 1 FROM universe_members) AND NOT EXISTS (SELECT 1 FROM watchlist_items WHERE account_id = ?1)`).bind(firstPins.accountId, JSON.stringify(pins), now)] : []),
    db.prepare(`UPDATE universe_members SET valid_to = ?1 WHERE valid_to IS NULL AND universe_version <> ?2 AND ${notLater('?1')} AND (?3 = 0 OR (SELECT MAX(universe_version) FROM universe_members WHERE valid_to IS NULL) IS ?4)`).bind(londonDate, version, onlyAfter === undefined ? 0 : 1, onlyAfter ?? null),
    db.prepare(`INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, country, exchange, market_cap_usd, rank, qty_step, price_step, name_source, fractionable, valid_from)
      SELECT j.value ->> 'id', ?2, j.value ->> 'symbol', j.value ->> 'name', j.value ->> 'assetClass', j.value ->> 'group', j.value ->> 'sector', j.value ->> 'country', j.value ->> 'exchange', j.value ->> 'marketCapUsd', j.value ->> 'rank', j.value ->> 'qtyStep', j.value ->> 'priceStep', j.value ->> 'nameSource', 1, ?3
      FROM json_each(?1) j WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE valid_to IS NULL) AND ${notLater('?3')}`).bind(JSON.stringify(rows), version, londonDate),
    ...also,
  ]);
  return { version, added: results.at(-1 - also.length)?.meta.changes ?? 0 };
}

/** The version in force on a London date, or null before there is one. */
export const versionOn = (db: D1Database, londonDate: string): Promise<string | null> =>
  db.prepare('SELECT universe_version AS version FROM universe_members WHERE valid_from <= ?1 AND (valid_to IS NULL OR valid_to > ?1) ORDER BY valid_from DESC LIMIT 1').bind(londonDate).first<string>('version');

/** Each name's own name, the newest we had by that date. */
export async function companyNames(db: D1Database, symbols: readonly string[], londonDate: string): Promise<Map<string, string>> {
  const { results } = await db.prepare('SELECT symbol, name FROM universe_members WHERE valid_from <= ?2 AND symbol IN (SELECT value FROM json_each(?1)) ORDER BY valid_from').bind(JSON.stringify(symbols), londonDate).all<{ symbol: string; name: string }>();
  return new Map(results.map(r => [r.symbol, r.name]));
}

/** The first day there was a universe. */
export const firstUniverseDay = async (db: D1Database): Promise<string | null> => db.prepare('SELECT MIN(valid_from) AS day FROM universe_members').first<string>('day');
/** Whether there was a universe by that day. */
export const hadUniverse = async (db: D1Database, londonDate: string): Promise<boolean> =>
  (await db.prepare('SELECT EXISTS (SELECT 1 FROM universe_members WHERE valid_from <= ?) AS had').bind(londonDate).first<number>('had')) === 1;

export interface Named { symbol: string; name: string; nameSource: string | null; assetClass: AssetClass; sector: string }
/** The names in the list in force on that London day, and those that are held and have left it: the ones given, or else the last known holdings. */
export async function namesOn(db: D1Database, londonDate: string, held?: readonly string[]): Promise<Named[]> {
  return (await db.prepare(`SELECT u.symbol, u.name, u.name_source AS nameSource, u.asset_class AS assetClass, COALESCE(u.sector, IIF(u.asset_class = 'crypto', 'Crypto', 'Other')) AS sector FROM universe_members u WHERE u.rowid IN (
      SELECT MAX(rowid) FROM universe_members WHERE valid_from <= ?1 AND (valid_to IS NULL OR valid_to > ?1
        OR symbol IN (SELECT value FROM json_each(COALESCE(?2, (SELECT json_group_array(p.value ->> 'symbol') FROM equity_snapshots e, json_each(e.positions_json) p WHERE e.rowid = (SELECT MAX(rowid) FROM equity_snapshots)))))) GROUP BY symbol) ORDER BY u.symbol`)
    .bind(londonDate, held ? JSON.stringify(held) : null).all<Named>()).results;
}
