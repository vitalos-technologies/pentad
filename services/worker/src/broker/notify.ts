// A notification is a row first (ALR-001). Sending it to the phone comes with Phase 7.
import { newId } from './ledger.ts';

export interface Notice { kind: string; category: 'trades' | 'research' | 'alerts'; title: string; body: string; symbol: string | null; link: string; /** The event it is about: the same one never makes two. */ key: string }

/** The row, to go into the same write as what it tells of. */
export const notice = (db: D1Database, accountId: string, n: Notice, now: string): D1PreparedStatement =>
  db.prepare('INSERT INTO notifications (id, account_id, kind, category, title, body, symbol, link, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING')
    .bind(newId(now), accountId, n.kind, n.category, n.title, n.body, n.symbol, n.link, `${accountId}:${n.key}`, now);

export async function notify(db: D1Database, accountId: string, n: Notice, now: string): Promise<void> {
  await notice(db, accountId, n, now).run();
}
