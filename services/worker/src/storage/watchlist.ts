// The whole watchlist (APP-107): the Owner's five, which the evening reads (ENG-010, names.ts), and after them what he only follows. Nothing of the
// evening's run reads `followed_names`, and a test holds that.
import trading from '../../../../config/trading.json';
import { WATCHLIST_MOST } from '@pentad/shared/schemas';
import { behindTheFive } from '@pentad/shared/watched';
import { ulid } from './ids.ts';
import { ownerDid, ownerDidIfChanged } from './owner.ts';

export const SLOTS = trading.watchlist.WATCHLIST_SLOTS;
/** Every name on it with its place; `?1` is the account. */
export const WATCHED = '(SELECT symbol, slot AS place FROM watchlist_items WHERE account_id = ?1 UNION ALL SELECT symbol, 1000 + place FROM followed_names WHERE account_id = ?1)';
const FIVE = 'SELECT symbol FROM watchlist_items WHERE account_id = ?1';

/** In the Owner's order, the five first. */
export const watchedNames = async (db: D1Database, accountId: string): Promise<string[]> =>
  (await db.prepare(`SELECT symbol FROM ${WATCHED} ORDER BY place, symbol`).bind(accountId).all<{ symbol: string }>()).results.map(r => r.symbol);

/** The five before and after, as the evening asks for them (`pinsOfRun`). `left` leaves the name out on the one side or the other. */
const pinDid = (db: D1Database, accountId: string, symbol: string, left: 'before' | 'after', when: string, now: string): D1PreparedStatement => {
  const list = (of: 'before' | 'after'): string => `(SELECT json_group_array(symbol) FROM (${FIVE}${of === left ? ' AND symbol <> ?2' : ''} ORDER BY slot))`;
  return db.prepare(`INSERT INTO owner_actions (id, account_id, action, subject_kind, subject_id, shown_json, created_at) SELECT ?3, ?1, 'pin', 'watchlist', NULL, json_object('before', json(${list('before')}), 'after', json(${list('after')})), ?4 WHERE ${when}`)
    .bind(accountId, symbol, ulid(Date.parse(now)), now);
};

/** One name by its star: into a free place of the five if there is one, otherwise behind them. Nothing happens to one that is there, or when the list is full. */
export async function star(db: D1Database, accountId: string, symbol: string, now: string): Promise<void> {
  const fits = `?2 NOT IN (SELECT symbol FROM ${WATCHED}) AND (SELECT COUNT(*) FROM ${WATCHED}) < ${WATCHLIST_MOST}`;
  const free = `(SELECT MIN(value) FROM json_each('${JSON.stringify(Array.from({ length: SLOTS }, (_, k) => k + 1))}') WHERE value NOT IN (SELECT slot FROM watchlist_items WHERE account_id = ?1))`;
  await db.batch([
    db.prepare(`INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) SELECT ?1, ${free}, ?2, ?3 WHERE ${free} IS NOT NULL AND ${fits}`).bind(accountId, symbol, now),
    pinDid(db, accountId, symbol, 'before', 'changes() > 0', now),
    db.prepare(`INSERT INTO followed_names (account_id, symbol, place, updated_at) SELECT ?1, ?2, COALESCE((SELECT MAX(place) FROM followed_names WHERE account_id = ?1), 0) + 1, ?3 WHERE ${fits}`).bind(accountId, symbol, now),
    ownerDidIfChanged(db, accountId, 'follow', { kind: 'watchlist', id: symbol }, { on: true }, now),
  ]);
}

/** Off the list, wherever it stood. Its place among the five stays free: what is only followed never moves into the evening by itself. */
export async function unstar(db: D1Database, accountId: string, symbol: string, now: string): Promise<void> {
  await db.batch([
    pinDid(db, accountId, symbol, 'after', `?2 IN (${FIVE})`, now),
    db.prepare('DELETE FROM watchlist_items WHERE account_id = ? AND symbol = ?').bind(accountId, symbol),
    db.prepare('DELETE FROM followed_names WHERE account_id = ? AND symbol = ?').bind(accountId, symbol),
    ownerDidIfChanged(db, accountId, 'follow', { kind: 'watchlist', id: symbol }, { on: false }, now),
  ]);
}

/** The whole list as the Owner ordered it. Without `more` what is followed stays as it is, but that who leaves the five goes behind them. */
export async function saveWatched(db: D1Database, accountId: string, before: { five: readonly string[]; more: readonly string[] }, five: readonly string[], more: readonly string[] | undefined, now: string): Promise<void> {
  const rest = more ?? behindTheFive(before, five, WATCHLIST_MOST).more, moved = rest.join() !== before.more.join();
  await db.batch([
    ownerDid(db, accountId, 'pin', { kind: 'watchlist' }, { before: before.five, after: five }, now),
    db.prepare('DELETE FROM watchlist_items WHERE account_id = ?').bind(accountId),
    db.prepare('INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) SELECT ?1, key + 1, value, ?3 FROM json_each(?2)').bind(accountId, JSON.stringify(five), now),
    ...(moved ? [
      ownerDid(db, accountId, 'follow', { kind: 'watchlist' }, { before: before.more, after: rest }, now),
      db.prepare('DELETE FROM followed_names WHERE account_id = ?').bind(accountId),
      db.prepare('INSERT INTO followed_names (account_id, symbol, place, updated_at) SELECT ?1, value, key + 1, ?3 FROM json_each(?2)').bind(accountId, JSON.stringify(rest), now),
    ] : []),
    // A star in between may have put one of them there.
    db.prepare('DELETE FROM followed_names WHERE account_id = ?1 AND symbol IN (SELECT value FROM json_each(?2))').bind(accountId, JSON.stringify(five)),
  ]);
}
