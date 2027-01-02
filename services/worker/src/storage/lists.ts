// The Owner's saved lists (APP-228): append-only, the newest version of each counts, and a removal is a version without a name. Nothing that
// researches, proposes or buys reads them.
import { ulid } from './ids.ts';
import { ownerDidIfChanged } from './owner.ts';

export const MOST_LISTS = 20;
export interface StoredList { id: string; version: number; name: string; symbols: string[] }
const NEWEST = 'NOT EXISTS (SELECT 1 FROM saved_lists v WHERE v.list_id = l.list_id AND v.version > l.version)';
/** Those that are there now, for the statement that writes: of two changes at the same moment only one fits. */
const LIVE = `SELECT l.* FROM saved_lists l WHERE l.account_id = ?2 AND l.name IS NOT NULL AND ${NEWEST}`;

export async function readLists(db: D1Database, account: string): Promise<StoredList[]> {
  const { results } = await db.prepare(`SELECT l.list_id AS id, l.version, l.name, l.symbols_json AS symbols FROM saved_lists l WHERE l.account_id = ? AND l.name IS NOT NULL AND ${NEWEST} ORDER BY l.list_id`).bind(account).all<Omit<StoredList, 'symbols'> & { symbols: string }>();
  return results.map(r => ({ ...r, symbols: JSON.parse(r.symbols) as string[] }));
}

/** Whether it was written. What it is called stays out of the record of what the Owner did: that has the list's id and how many names it holds. */
async function write(db: D1Database, account: string, action: string, listId: string, version: number, name: string | null, symbols: readonly string[], when: string, now: string): Promise<boolean> {
  const [made] = await db.batch([
    db.prepare(`INSERT INTO saved_lists (id, account_id, list_id, version, name, symbols_json, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE ${when}`).bind(ulid(Date.parse(now)), account, listId, version, name, JSON.stringify(symbols), now),
    ownerDidIfChanged(db, account, action, { kind: 'list', id: listId }, { version, names: symbols.length }, now),
  ]);
  return made!.meta.changes > 0;
}
/** No other list is called ?5: asked by the statement that writes as well, so of two at the same moment only one is kept. */
const FREE = `NOT EXISTS (SELECT 1 FROM (${LIVE}) WHERE list_id <> ?3 AND lower(name) = lower(?5))`;
export const makeList = (db: D1Database, account: string, name: string, symbols: readonly string[], now: string): Promise<boolean> =>
  write(db, account, 'list_made', ulid(Date.parse(now)), 1, name, symbols, `(SELECT COUNT(*) FROM (${LIVE})) < ${MOST_LISTS} AND ${FREE}`, now);
/** False when the list is not there, or was changed since `version`. */
export const changeList = (db: D1Database, account: string, id: string, version: number, name: string, symbols: readonly string[], now: string): Promise<boolean> =>
  write(db, account, 'list_changed', id, version + 1, name, symbols, `EXISTS (SELECT 1 FROM (${LIVE}) WHERE list_id = ?3 AND version = ?4 - 1) AND ${FREE}`, now);
export const removeList = (db: D1Database, account: string, id: string, version: number, now: string): Promise<boolean> =>
  write(db, account, 'list_removed', id, version + 1, null, [], `EXISTS (SELECT 1 FROM (${LIVE}) WHERE list_id = ?3 AND version = ?4 - 1)`, now);
