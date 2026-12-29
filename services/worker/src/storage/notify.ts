// A line in the app's notifications for the Owner. The same key is told once.
import { ulid } from './ids.ts';

export interface Notice { accountId: string; kind: string; category: 'trades' | 'research' | 'alerts'; title: string; body: string; link: string; dedupeKey: string; symbol?: string; /** Shown in the app only, never pushed. */ silent?: boolean }

const INSERT = 'INSERT INTO notifications (id, account_id, kind, category, title, body, link, dedupe_key, created_at, symbol, silent) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11 WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE dedupe_key = ?8)';
const written = (db: D1Database, sql: string, n: Notice, at: string): D1PreparedStatement =>
  db.prepare(sql).bind(ulid(Date.parse(at)), n.accountId, n.kind, n.category, n.title, n.body, n.link, n.dedupeKey, at, n.symbol ?? null, n.silent ? 1 : 0);
/** For a batch: what happened and the word about it are then written together, or neither is. */
export const notice = (db: D1Database, n: Notice, at: string): D1PreparedStatement => written(db, INSERT, n, at);
/** The same, only when the statement right before it in the batch changed a row: what is gone by then is not told. */
export const noticeIfChanged = (db: D1Database, n: Notice, at: string): D1PreparedStatement => written(db, `${INSERT} AND changes() > 0`, n, at);

export const notify = async (db: D1Database, n: Notice, at: string): Promise<void> => { await notice(db, n, at).run(); };
