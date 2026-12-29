// The one account (ADR-007). There is no sign-up: the row is made from OWNER_EMAIL the first time anything needs it.
import type { Env } from '../env.ts';
import { ulid } from './ids.ts';
import { logWarning } from '../log.ts';

/** The account's id, or null while there is none. */
export const theAccount = (db: D1Database): Promise<string | null> => db.prepare('SELECT id FROM accounts ORDER BY created_at, id LIMIT 1').first<string>('id');

/** The account's id. A row is only ever added to an empty table, so a changed address never makes a second account. */
export async function ensureAccount(env: Pick<Env, 'DB' | 'OWNER_EMAIL'>, now = Date.now()): Promise<string> {
  const read = (): Promise<{ id: string; email: string } | null> => env.DB.prepare('SELECT id, owner_email AS email FROM accounts ORDER BY created_at, id LIMIT 1').first<{ id: string; email: string }>();
  let row = await read();
  if (!row) {
    if (!env.OWNER_EMAIL) throw new Error('OWNER_EMAIL is not set');
    await env.DB.prepare('INSERT INTO accounts (id, owner_email, created_at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM accounts)').bind(ulid(now), env.OWNER_EMAIL, new Date(now).toISOString()).run();
    row = await read();
    if (!row) throw new Error('the account could not be made');
  }
  // Said without the address: the log is not the place for it (SEC-013).
  if (env.OWNER_EMAIL && env.OWNER_EMAIL.trim().toLowerCase() !== row.email.trim().toLowerCase()) logWarning('account', { note: 'OWNER_EMAIL is not the address the account was made with' });
  return row.id;
}
