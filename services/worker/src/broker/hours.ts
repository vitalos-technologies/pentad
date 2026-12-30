// Alpaca's clock decides when a share trades: whether its price is asked for, whether it is sold, whether time without a stop counts.
// So it is held against Alpaca's calendar, which is another list, and the Owner is told when the two differ, once a day for each direction: a clock an hour out is wrong both ways in one day. This only tells: nothing goes by it.
import { utcMillis } from '@pentad/core/indicators';
import { AlpacaPrices } from '../providers/alpaca.ts';
import type { ProviderClient } from '../providers/client.ts';
import { newYorkClock } from '../providers/zones.ts';
import type { BrokerClock } from './broker.ts';
import { notify } from './notify.ts';
import type { Desk, Session } from './state.ts';

/** Around an opening and a close the two may differ by a little. */
const NEAR_MS = 5 * 60_000;
/** A calendar that could not be read is asked for again after this long. */
const AGAIN_MS = 15 * 60_000;
/** What the calendar says of one New York day. `session` is null on a day without one, and undefined while it could not be read. Kept in one row of `signals`, which is no journal. */
interface Known { day: string; session?: Session | null | undefined }

/** Every round while a share is held. The calendar is asked once a day. */
export async function checkHours(desk: Desk, accountId: string, clock: BrokerClock): Promise<void> {
  const now = desk.now(), ms = utcMillis(now), day = newYorkClock(ms).slice(0, 10), name = `market_day:${accountId}`;
  const row = await desk.db.prepare('SELECT state, about, checked_at AS at FROM signals WHERE name = ?').bind(name).first<{ state: string; about: string; at: string }>();
  let known = row ? JSON.parse(row.about) as Known : null;
  if (known === null || known.day !== day || (known.session === undefined && ms - utcMillis(row!.at) >= AGAIN_MS)) {
    known = { day, session: await desk.sessions.on(day).catch(() => undefined) };
    await keep(desk, name, known.session === undefined ? 'unknown' : 'ok', known, now);
  }
  if (known.session === undefined) return; // it may be a holiday
  const { session } = known, opens = session ? utcMillis(session.opensAt) : Infinity, closes = session ? utcMillis(session.closesAt) : -Infinity;
  const isOpen = ms >= opens + NEAR_MS && ms < closes - NEAR_MS ? true : ms < opens - NEAR_MS || ms >= closes + NEAR_MS ? false : null;
  if (isOpen === null || isOpen === clock.isOpen) return;
  const [title, body] = isOpen
    ? ['Alpaca says New York is closed', "Its calendar has it open now. Until the two agree, Pentad's stop checks ask for no share's price and sell no share. Look in Alpaca's own app whether your stop-losses are in place."]
    : ['Alpaca says New York is open', "Its calendar has it closed now. Look in Alpaca's own app whether your stop-losses are in place."];
  await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title, body, symbol: null, link: '/agents', key: `market-hours:${day}:${isOpen ? 'closed' : 'open'}` }, now);
}

const keep = async (desk: Desk, name: string, state: 'ok' | 'unknown', known: Known, now: string): Promise<void> => {
  await desk.db.prepare(`INSERT INTO signals (name, state, since, about, checked_at) VALUES (?1, ?2, ?3, ?4, ?3)
    ON CONFLICT (name) DO UPDATE SET since = CASE WHEN state = ?2 THEN since ELSE ?3 END, state = ?2, about = ?4, checked_at = ?3`).bind(name, state, now, JSON.stringify(known)).run();
};

/** The calendar for the desk. An answer of any other day than the one asked for, or one that is not whole, is no answer. */
export async function sessionOn(client: ProviderClient, day: string): Promise<Session | null | undefined> {
  const { rows, complete } = await new AlpacaPrices(client).sessions(day, day);
  if (!complete || rows.some(r => r.date !== day)) return undefined;
  return rows[0] ? { opensAt: rows[0].opensAt, closesAt: rows[0].closesAt } : null;
}
