// Which holdings have no working stop-loss, as the last round found it (APP-262). Kept in one row of `signals`, which is no journal, so that a
// screen that asks all day reads one row and never the broker.
import type { Now } from '@pentad/shared/schemas';
import { utcMillis } from '@pentad/core/indicators';

type Bare = NonNullable<Now['safety']['no_stop']>;
interface Look { /** How many names Pentad holds. */ held: number; bare: Bare }

const nameOf = (accountId: string): string => `no_stop:${accountId}`;
/** Every round that could look at all of them. One that could not writes nothing, so that the row grows old and is believed no longer. */
export const keepBare = (db: D1Database, accountId: string, look: Look, now: string): Promise<unknown> =>
  db.prepare(`INSERT INTO signals (name, state, since, about, checked_at) VALUES (?1, ?2, ?3, ?4, ?3)
    ON CONFLICT (name) DO UPDATE SET since = CASE WHEN state = ?2 THEN since ELSE ?3 END, state = ?2, about = ?4, checked_at = ?3`).bind(nameOf(accountId), look.bare.length ? 'bad' : 'ok', now, JSON.stringify(look)).run();

export const readBare = (db: D1Database, accountId: string | null): D1PreparedStatement => db.prepare('SELECT about, checked_at AS at FROM signals WHERE name = ?').bind(nameOf(accountId ?? ''));
/** Null: not known, because something is held or on order and no round has looked at it for `lateMs`. `openSince` is the oldest order that waits for its end. */
export function bareNow(row: { about: string; at: string } | undefined, openSince: string | null, now: string, lateMs: number): Bare | null {
  const late = (at: string): boolean => utcMillis(now) - utcMillis(at) > lateMs, look = row ? JSON.parse(row.about) as Look : null;
  if (row && !late(row.at)) return look!.bare;
  return (look?.held ?? 0) > 0 || (openSince !== null && late(openSince)) ? null : [];
}
