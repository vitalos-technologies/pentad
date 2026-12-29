// Writing the universe (ENG-004). membersOfVersion in storage/members.ts reads it. A version is a set of rows; the next version closes
// them, which is the only change a row ever sees: valid_to goes from empty to a date.
import type { Member } from '../run/universe.ts';
import { instant } from './asof.ts';
import { ulid } from './ids.ts';

/** The day and what is in it: building the same universe twice on one day gives the same version. */
export async function versionOf(londonDate: string, members: readonly Member[]): Promise<string> {
  const words = members.map(m => [m.symbol, m.group, m.rank, m.sector, m.qtyStep, m.priceStep]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(words)));
  return `${londonDate}-${Array.from(new Uint8Array(digest).subarray(0, 4), b => b.toString(16).padStart(2, '0')).join('')}`;
}

export interface OpenMember { symbol: string; country: string | null }
/** Who is in the universe now, for comparing with a new one. */
export async function openMembers(db: D1Database): Promise<OpenMember[]> {
  return (await db.prepare('SELECT symbol, country FROM universe_members WHERE valid_to IS NULL ORDER BY symbol').all<OpenMember>()).results;
}

/** Closes the version in force and opens this one, both or neither. Doing it again changes nothing. */
export async function saveUniverse(db: D1Database, londonDate: string, members: readonly Member[], now: string): Promise<{ version: string; added: number }> {
  if (!members.length) throw new Error('an empty universe is never saved');
  const version = await versionOf(londonDate, members);
  const rows = members.map(m => ({ ...m, id: ulid(Date.parse(instant(now))), assetClass: m.group === 'crypto' ? 'crypto' : 'us_equity' }));
  const [, opened] = await db.batch([
    db.prepare('UPDATE universe_members SET valid_to = ?1 WHERE valid_to IS NULL AND universe_version <> ?2').bind(londonDate, version),
    db.prepare(`INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, country, exchange, market_cap_usd, rank, qty_step, price_step, fractionable, valid_from)
      SELECT j.value ->> 'id', ?2, j.value ->> 'symbol', j.value ->> 'name', j.value ->> 'assetClass', j.value ->> 'group', j.value ->> 'sector', j.value ->> 'country', j.value ->> 'exchange', j.value ->> 'marketCapUsd', j.value ->> 'rank', j.value ->> 'qtyStep', j.value ->> 'priceStep', 1, ?3
      FROM json_each(?1) j WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE universe_version = ?2 AND valid_to IS NULL)`).bind(JSON.stringify(rows), version, londonDate),
  ]);
  return { version, added: opened?.meta.changes ?? 0 };
}

/** The version in force on a London date, or null before there is one. */
export const versionOn = (db: D1Database, londonDate: string): Promise<string | null> =>
  db.prepare('SELECT universe_version AS version FROM universe_members WHERE valid_from <= ?1 AND (valid_to IS NULL OR valid_to > ?1) ORDER BY valid_from DESC LIMIT 1').bind(londonDate).first<string>('version');

/** Each name's own name, the newest we had by that date. */
export async function companyNames(db: D1Database, symbols: readonly string[], londonDate: string): Promise<Map<string, string>> {
  const { results } = await db.prepare('SELECT symbol, name FROM universe_members WHERE valid_from <= ?2 AND symbol IN (SELECT value FROM json_each(?1)) ORDER BY valid_from').bind(JSON.stringify(symbols), londonDate).all<{ symbol: string; name: string }>();
  return new Map(results.map(r => [r.symbol, r.name]));
}
