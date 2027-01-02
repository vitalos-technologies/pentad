// The quiet hours: one set for every message that can wait, whichever screen it is set on (APP-242, docs/62). They stand in `intel_quiet_hours`
// since migration 0027. What is about safety never asks.
export interface QuietHours { begins: string; ends: string }

/** What the Owner chose: the hours, or null for none at all. Undefined: nothing was ever chosen, and each part keeps to what it does by itself. */
export async function quietHours(db: D1Database, accountId: string | null): Promise<QuietHours | null | undefined> {
  const row = await db.prepare('SELECT begins, ends FROM intel_quiet_hours WHERE account_id = ?').bind(accountId).first<QuietHours>();
  // Without quiet hours both ends are stored as the same time.
  return row ? (row.begins === row.ends ? null : { begins: row.begins, ends: row.ends }) : undefined;
}

/** The one statement that changes them. Who calls it writes down what the Owner did, in the same batch. */
export const setQuietHours = (db: D1Database, accountId: string, quiet: QuietHours | null, now: string): D1PreparedStatement =>
  db.prepare('INSERT INTO intel_quiet_hours (account_id, begins, ends, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO UPDATE SET begins = ?2, ends = ?3, updated_at = ?4').bind(accountId, quiet?.begins ?? '00:00', quiet?.ends ?? '00:00', now);

/** Whether a row `h` of intel_quiet_hours is in its hours at this UK clock, over midnight too. The same rule as `isQuiet`. */
export const quietAt = (clock: string): string => `CASE WHEN h.begins = h.ends THEN 0 WHEN h.begins < h.ends THEN ${clock} >= h.begins AND ${clock} < h.ends ELSE ${clock} >= h.begins OR ${clock} < h.ends END`;
export const isQuiet = (quiet: QuietHours | null, clock: string): boolean => quiet !== null && (quiet.begins < quiet.ends ? clock >= quiet.begins && clock < quiet.ends : clock >= quiet.begins || clock < quiet.ends);
