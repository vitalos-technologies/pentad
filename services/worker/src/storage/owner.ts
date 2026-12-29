// What the Owner did in the app, and what stood on the screen then (JRN-005, API-005). Decisions about orders write their own, with
// the state they rest on (broker/ledger.ts); this is for every other change.
import { ulid } from './ids.ts';

/** For the batch that makes the change, so that neither is there without the other. */
export const ownerDid = (db: D1Database, accountId: string, action: string, subject: { kind: string; id?: string }, shown: object, now: string): D1PreparedStatement =>
  db.prepare('INSERT INTO owner_actions (id, account_id, action, subject_kind, subject_id, shown_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(ulid(Date.parse(now)), accountId, action, subject.kind, subject.id ?? null, JSON.stringify(shown), now);
