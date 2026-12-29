// The names Pentad covers, for one name's screens and for the watchlist.

export interface NameRow { name: string; /** In the list that is in force now. */ covered: number }
/** The newest row of a name, one that has left the list included: it can still be held. */
export const nameRow = (db: D1Database, symbol: string): D1PreparedStatement =>
  db.prepare('SELECT name, valid_to IS NULL AS covered FROM universe_members WHERE symbol = ? ORDER BY rowid DESC LIMIT 1').bind(symbol);

/** Whether there has been a list at all. */
export const anyName = (db: D1Database): D1PreparedStatement => db.prepare('SELECT 1 AS found FROM universe_members LIMIT 1');

/** Those of `symbols` that are in the list in force. */
export async function coveredOf(db: D1Database, symbols: readonly string[]): Promise<Set<string>> {
  const { results } = await db.prepare('SELECT DISTINCT symbol FROM universe_members WHERE valid_to IS NULL AND symbol IN (SELECT value FROM json_each(?))').bind(JSON.stringify(symbols)).all<{ symbol: string }>();
  return new Set(results.map(r => r.symbol));
}

/** In the Owner's order. */
export const pinnedNames = async (db: D1Database, accountId: string): Promise<string[]> =>
  (await db.prepare('SELECT symbol FROM watchlist_items WHERE account_id = ? ORDER BY slot').bind(accountId).all<{ symbol: string }>()).results.map(r => r.symbol);
