// The Owner takes Alpaca's figures over (docs/45-broker-spec.md, BRK-034): when something small never gets explained, trading would stop
// again within two minutes of every Resume. Only with his passkey, for exactly what he was shown, and written down.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import { termsHash } from '@pentad/core/passkey';
import type { Apart, MissingOrder } from '@pentad/shared/schemas';
import { TAKEN_OFF, insertIf, journalJson, loadOrders, newId, type Row } from './ledger.ts';
import { lastRound, type Missing } from './reconcile.ts';

/** Older figures are not offered: the account may have moved on. */
const FRESH_MS = 2 * 60_000;

export interface Shown extends Apart { comparedAt: string | null; orders: Missing[]; settled: boolean; canAccept: boolean; /** The newest outside event that these figures know of. */ events: number; last: LastTry | null }
/** The last try to compare, which may not have come to an end. `rounds`: how many finished ones in a row found any difference. `taken`: the Owner has accepted what the last one found. */
export interface LastTry { at: string; finished: boolean; rounds: number; taken: boolean }
export const NOTHING_SHOWN: Shown = { comparedAt: null, differences: [], orders: [], settled: false, canAccept: false, events: 0, last: null };

/** What the last comparison that finished found, from the journal. It may be accepted once two rounds in a row have found all of it, while the last one went through and is fresh, and until anything explains a part of it. */
export async function differencesNow(db: D1Database, accountId: string, now: string): Promise<Shown> {
  const { at, ok, note } = await lastRound(db, accountId, now), account = note?.account;
  if (at === null) return NOTHING_SHOWN;
  if (!account) return { ...NOTHING_SHOWN, last: { at, finished: false, rounds: 0, taken: false } };
  const { at: comparedAt, figures: differences, orders = [], events } = account;
  const { since, taken } = (await db.prepare("SELECT COUNT(*) AS since, COALESCE(MAX(kind = 'accepted' AND account_id = ?1), 0) AS taken FROM external_events WHERE rowid > ?2").bind(accountId, events).first<{ since: number; taken: number }>())!;
  const finished = utcMillis(at) - utcMillis(comparedAt) < 1_000, last: LastTry = { at, finished, rounds: taken ? 0 : note.rounds, taken: taken === 1 };
  if (taken) return { ...NOTHING_SHOWN, comparedAt, events, last }; // taken over already: the next round compares again
  const isLast = finished && utcMillis(now) - utcMillis(comparedAt) < FRESH_MS;
  return { comparedAt, differences, orders, settled: ok, canAccept: since === 0 && isLast && account.whole && differences.length + orders.length > 0, events, last };
}

export const aboutFigures = async (apart: Apart): Promise<{ purpose: 'accept'; termsHash: string }> => ({ purpose: 'accept', termsHash: await termsHash([sameWords(apart)]) });
/** One text for the same figures, whatever the order of an object's fields. */
const sameWords = ({ differences, orders }: Apart): string => JSON.stringify([...differences.map(d => (d.kind === 'cash' ? ['cash', d.alpaca_cents, d.pentad_cents] : ['holding', d.symbol, d.alpaca_qty, d.pentad_qty])), ...orders.map(o => ['order', o.symbol, o.id, o.open_at])]);
export const areThese = (a: Apart, b: Apart): boolean => sameWords(a) === sameWords(b);

/**
 * Writes the gaps down as outside events, so that from now on Pentad's records add up to what Alpaca has, and ends the orders that Alpaca
 * does not have. The gap is what is taken over, not the total, so an order that fills meanwhile changes nothing. False when something was
 * explained since the figures were made, or anything was heard of one of the orders: then the same thing would count twice.
 */
export async function acceptFigures(db: D1Database, accountId: string, shown: Shown, use: Row, now: string): Promise<boolean> {
  const proved = 'EXISTS (SELECT 1 FROM passkey_uses WHERE id = ?)', { differences, orders } = shown;
  const open = orders.length ? await loadOrders(db, 'o.account_id = ? AND o.id IN (SELECT value FROM json_each(?))', accountId, JSON.stringify(orders.map(o => o.id))) : [];
  /** Its proposal ends with it, as in `writeOrderEvent`. */
  const closing = open.filter(o => o.proposalId !== null).map(o => insertIf(db, 'proposal_events', { id: newId(now), proposal_id: o.proposalId, status: 'closed', note: o.filledQty === 0n ? 'not filled' : 'partly filled', created_at: now },
    `${proved} AND NOT EXISTS (SELECT 1 FROM proposal_events WHERE proposal_id = ? AND status = 'closed')`, use.id, o.proposalId!));
  const event = (i: number, symbol: string | null, cents: number | null, detail: object): D1PreparedStatement => insertIf(db, 'external_events', {
    id: `${accountId}:accepted-${use.id}-${i}`, account_id: accountId, kind: 'accepted', symbol, amount_cents: cents, detail_json: journalJson({ activity: 'accepted', change: null, ...detail }), broker_time: null, created_at: now,
  }, proved, use.id);
  const [first] = await db.batch([
    insertIf(db, 'passkey_uses', use, `COALESCE((SELECT MAX(rowid) FROM external_events), 0) = ?
      AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE (SELECT MAX(e.rowid) FROM order_events e WHERE e.order_id = j.value ->> 'id') IS NOT j.value ->> 'seen')`, shown.events, JSON.stringify(orders)),
    ...differences.map((d, i) => (d.kind === 'cash' ? event(i, null, d.alpaca_cents - d.pentad_cents, {}) : event(i, d.symbol, null, { change: parseDecimal(d.alpaca_qty) - parseDecimal(d.pentad_qty) }))),
    ...orders.map((o, i) => event(differences.length + i, o.symbol, null, { order: o.id })),
    ...open.map(o => insertIf(db, 'order_events', { id: newId(now), order_id: o.id, status: 'cancelled', broker_order_id: o.brokerOrderId, filled_qty: formatDecimal(o.filledQty), avg_fill_price: o.avgFillPrice === null ? null : formatDecimal(o.avgFillPrice), note: TAKEN_OFF, created_at: now }, proved, use.id)), ...closing,
    insertIf(db, 'owner_actions', { id: newId(now), account_id: accountId, action: 'accept_account', subject_kind: 'account', subject_id: use.id, shown_json: journalJson({ comparedAt: shown.comparedAt, differences, orders: orders.map(plain) }), created_at: now }, proved, use.id),
  ]);
  return first!.meta.changes === 1;
}
/** Without what only the next comparison needs. */
export const plain = ({ id, symbol, open_at }: MissingOrder): MissingOrder => ({ id, symbol, open_at });

/** The comparison whose figures this proof accepted, or null when it did not. For a tap that is sent again because its answer was lost. */
export async function acceptedBy(db: D1Database, accountId: string, challenge: string): Promise<string | null> {
  const row = await db.prepare("SELECT a.shown_json ->> 'comparedAt' AS at FROM passkey_uses u JOIN owner_actions a ON a.subject_id = u.id AND a.action = 'accept_account' WHERE u.challenge_id = ? AND a.account_id = ?").bind(challenge, accountId).first<{ at: string }>();
  return row?.at ?? null;
}
