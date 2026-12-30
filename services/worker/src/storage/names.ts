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

// The names as the app's screens show them, and which are held or pinned.
export interface ShownName { symbol: string; name: string; crypto: boolean; /** The second line of a row. */ sub: string; priceStep: string | null; /** In the universe today. */ current: boolean }

/** Every name that was ever in the universe, as it was last: a story or a notice can be about one that has left. */
export async function shownNames(db: D1Database): Promise<Map<string, ShownName>> {
  const { results } = await db.prepare("SELECT symbol, name, asset_class = 'crypto' AS crypto, price_step AS priceStep, valid_to IS NULL AS current FROM universe_members ORDER BY valid_from, rowid").all<{ symbol: string; name: string; crypto: number; priceStep: string | null; current: number }>();
  return new Map(results.map(r => [r.symbol, { ...r, crypto: r.crypto === 1, current: r.current === 1, sub: r.crypto === 1 ? `${r.name} · Crypto` : r.name }]));
}

/** Traded in the account but never covered: made in the broker's own app, so Pentad knows no more than the ticker. */
export const tradedOutside = async (db: D1Database, accountId: string): Promise<string[]> =>
  (await db.prepare('SELECT DISTINCT symbol FROM external_events x WHERE account_id = ? AND symbol IS NOT NULL AND NOT EXISTS (SELECT 1 FROM universe_members m WHERE m.symbol = x.symbol) ORDER BY symbol').bind(accountId).all<{ symbol: string }>()).results.map(r => r.symbol);

/** As a row names it. One that Pentad never covered goes by its symbol. */
export const named = (names: ReadonlyMap<string, ShownName>, symbol: string): { symbol: string; sub: string; logo: null } => ({ symbol, sub: names.get(symbol)?.sub ?? symbol, logo: null });

/** From the newest account snapshot. Empty before there is one. */
export async function heldNames(db: D1Database, accountId: string): Promise<Set<string>> {
  const { results } = await db.prepare("SELECT value ->> 'symbol' AS symbol FROM json_each((SELECT positions_json FROM equity_snapshots WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1))").bind(accountId).all<{ symbol: string }>();
  return new Set(results.map(r => r.symbol));
}

/** In the Owner's order. */
export const pinnedNames = async (db: D1Database, accountId: string): Promise<string[]> =>
  (await db.prepare('SELECT symbol FROM watchlist_items WHERE account_id = ? ORDER BY slot').bind(accountId).all<{ symbol: string }>()).results.map(r => r.symbol);

/** The list as it stood when this run began, in the Owner's order (ENG-011): what stood before his first change since, or the list as it is when he made none. */
export async function pinsOfRun(db: D1Database, run: { runId: string; accountId: string }): Promise<string[]> {
  const before = await db.prepare(`SELECT shown_json ->> 'before' AS names FROM owner_actions WHERE account_id = ?1 AND action = 'pin' AND created_at >= (SELECT created_at FROM runs WHERE id = ?2) ORDER BY rowid LIMIT 1`)
    .bind(run.accountId, run.runId).first<string>('names');
  return before === null ? pinnedNames(db, run.accountId) : JSON.parse(before) as string[];
}

/** Whether there is anything real to show yet: a universe, or a notice. */
export const hasAny = async (db: D1Database): Promise<boolean> =>
  (await db.prepare('SELECT EXISTS (SELECT 1 FROM universe_members) OR EXISTS (SELECT 1 FROM notifications) AS found').first<number>('found')) === 1;
