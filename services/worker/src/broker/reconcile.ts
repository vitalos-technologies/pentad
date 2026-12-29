// Does the account hold what the journal says (BRK-030 to BRK-033)? What the broker's own list of activities explains is
// written down as an outside event. What nothing explains twice in a row stops trading.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import type { BrokerActivity } from './broker.ts';
import { ENDED, LOST, SEEN, journalJson, loadOrders, newId, writeIf } from './ledger.ts';
import { notify } from './notify.ts';
import { UNANSWERED, needsStop, once, type Desk } from './state.ts';
import { turnOn } from './switch.ts';
import { lossCheck, takeSnapshot } from './value.ts';
import { watch } from './watch.ts';

const MARKET_HOURS_MS = 15 * 60_000, COIN_HOURS_MS = 60 * 60_000;
/** Read again from this long before the last round: the broker may list an activity late. */
const OVERLAP_MS = 3 * 86_400_000;

/** What a round found, kept in its job row for the next one. */
interface Note { open: boolean; next_open: string; next_close: string; held: boolean; coins: boolean; differences: string[] }
/** The last round, and what the journal says needs watching: since when an order is open, and when one last changed. */
export interface Round { at: string | null; ok: boolean; note: Note | null; openSince: string | null; changedAt: string | null }

/** One read, made every minute. */
export async function lastRound(db: D1Database, accountId: string): Promise<Round> {
  const row = (await db.prepare(`
    SELECT r.ok, r.note, r.created_at AS at,
      (SELECT MIN(o.created_at) FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ?1 AND s.status NOT IN (SELECT value FROM json_each(?2))) AS open_since,
      (SELECT e.created_at FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.account_id = ?1 AND COALESCE(e.note, '') NOT IN (?3, ?4) ORDER BY e.rowid DESC LIMIT 1) AS changed_at
    FROM (SELECT 1) LEFT JOIN (SELECT ok, note, created_at FROM job_runs WHERE step = 'reconcile' AND agent = ?1 ORDER BY rowid DESC LIMIT 1) r ON 1 = 1`)
    .bind(accountId, JSON.stringify(ENDED), SEEN, LOST).first<{ ok: number | null; note: string | null; at: string | null; open_since: string | null; changed_at: string | null }>())!;
  return { at: row.at, ok: row.ok === 1, note: row.note === null ? null : JSON.parse(row.note) as Note, openSince: row.open_since, changedAt: row.changed_at };
}

/** After every change to an order, every 15 minutes while the US market is open, every hour while a coin is held, at each open and close, and again the next minute after a round that did not end well. */
export function isRoundDue(last: Round, now: string): boolean {
  if (!last.ok || !last.note || last.at === null) return true;
  if (last.changedAt !== null && utcMillis(last.changedAt) > utcMillis(last.at)) return true;
  const { open, next_open, next_close, coins } = last.note, age = utcMillis(now) - utcMillis(last.at);
  return utcMillis(now) >= utcMillis(open ? next_close : next_open) || (open && age >= MARKET_HOURS_MS) || (coins && age >= COIN_HOURS_MS);
}

/** Asks the broker only when a round is due. False when one was due and could not be finished. */
export async function reconcileWhenDue(desk: Desk, accountId: string): Promise<boolean> {
  const last = await lastRound(desk.db, accountId);
  return !isRoundDue(last, desk.now()) || (await reconcile(desk, accountId, last)) !== null;
}

export async function reconcile(desk: Desk, accountId: string, before?: Round): Promise<string[] | null> {
  const last = before ?? await lastRound(desk.db, accountId);
  const startedAt = desk.now();
  const write = (ok: boolean, note: Note | null): Promise<boolean> => {
    const now = desk.now();
    return writeIf(desk.db, 'job_runs', { id: newId(now), run_id: null, step: 'reconcile', agent: accountId, started_at: startedAt, finished_at: now, ok: ok ? 1 : 0, items: null, dropped: note?.differences.length ?? null, note: note && JSON.stringify(note), created_at: now }, '1 = 1');
  };
  let clock, differences: string[], held: boolean, coins: boolean;
  try {
    await watch(desk, accountId); // so that what the broker has already done is in the journal
    clock = await desk.broker.clock();
    ({ differences, held, coins } = await compare(desk, accountId, last));
  } catch (error) {
    console.error(JSON.stringify({ at: 'reconcile', error: error instanceof Error ? error.name : 'unknown' }));
    // Keep what the last round knew, so that a close that passes meanwhile is still noticed.
    await write(false, last.note ? { ...last.note, differences: [] } : null);
    return null;
  }
  await write(differences.length === 0, { open: clock.isOpen, next_open: clock.nextOpen, next_close: clock.nextClose, held, coins, differences });
  // The same difference in two rounds running: nothing that was on its way explains it.
  const still = differences.filter(d => last.note?.differences.includes(d));
  if (still.length) await turnOn(desk.db, accountId, 'reconciliation', `The account does not match Pentad's records: ${still.map(d => d.split(':')[0]).join(', ')}.`, desk.now());
  if (last.note?.open && utcMillis(startedAt) >= utcMillis(last.note.next_close)) await closeSnapshot(desk, accountId, last.note.next_close);
  await lossCheck(desk, accountId);
  return differences;
}

/** The value at the US close, taken in the first round after it. The daily loss is measured from it. The close is the broker's own, so half days are right. */
const closeSnapshot = (desk: Desk, accountId: string, closedAt: string): Promise<void> => takeSnapshot(desk, accountId, `close-${accountId}-${closedAt}`, 'close', closedAt, closedAt.slice(0, 10));

async function compare(desk: Desk, accountId: string, last: Round): Promise<{ differences: string[]; held: boolean; coins: boolean }> {
  const { db, broker } = desk;
  const [account, allPositions] = await Promise.all([broker.account(), broker.positions()]), positions = once(allPositions, p => p.symbol);
  const start = await startOf(desk, accountId);
  const from = last.at !== null && last.at > start.at ? new Date(Math.max(utcMillis(last.at) - OVERLAP_MS, utcMillis(start.at))).toISOString() : start.at;
  const [activities, openOrders] = await Promise.all([broker.activities(from), broker.openOrders()]);

  const known = new Set((await db.prepare('SELECT DISTINCT b.broker_order_id AS id FROM order_events b JOIN orders o ON o.id = b.order_id WHERE o.account_id = ? AND b.broker_order_id IS NOT NULL').bind(accountId).all<{ id: string }>()).results.map(r => r.id));
  const mine = await loadOrders(db, 'o.account_id = ?', accountId), ids = new Set(mine.map(o => o.clientOrderId));
  const unheard = new Set(mine.filter(o => ['created', 'unknown', 'not_sent'].includes(o.status)).map(o => o.symbol));
  for (const a of once(activities, x => x.id)) {
    if (utcMillis(a.at) <= utcMillis(start.at)) continue; // part of what the account started with
    if (a.kind === 'fill' && a.brokerOrderId !== null && known.has(a.brokerOrderId)) continue; // Pentad's own: `watch` writes it
    if (a.kind === 'fill' && a.symbol !== null && unheard.has(a.symbol)) throw new Error('this fill may belong to an order the broker has not answered for');
    await outside(desk, accountId, a);
  }
  for (const o of once(openOrders, x => x.brokerOrderId)) {
    if (!ids.has(o.clientOrderId)) await ask(desk, accountId, `order-${o.brokerOrderId}`, 'order', o.symbol, null, { side: o.side, qty: o.qty }, o.submittedAt);
  }

  // What the journal says there should be: the start, Pentad's fills and the outside events.
  let cash = start.cashCents;
  const held = new Map(start.positions);
  const add = (symbol: string, qty: bigint): void => void held.set(symbol, (held.get(symbol) ?? 0n) + qty);
  const { results: fills } = await db.prepare('SELECT o.symbol, o.side, f.qty, f.amount_cents AS cents FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?').bind(accountId).all<{ symbol: string; side: string; qty: string; cents: number }>();
  for (const f of fills) { const sign = f.side === 'buy' ? 1n : -1n; add(f.symbol, sign * parseDecimal(f.qty)); cash -= sign * BigInt(f.cents); }
  const { results: events } = await db.prepare("SELECT symbol, amount_cents AS cents, detail_json AS detail FROM external_events WHERE account_id = ? AND kind <> 'order'").bind(accountId).all<{ symbol: string | null; cents: number | null; detail: string }>();
  for (const e of events) {
    cash += BigInt(e.cents ?? 0);
    const change = (JSON.parse(e.detail) as { change: string | null }).change;
    if (e.symbol !== null && change !== null) add(e.symbol, BigInt(change));
  }

  const differences: string[] = [];
  if (account.cashCents !== cash) differences.push(`cash:${account.cashCents - cash}`);
  const real = new Map(positions.map(p => [p.symbol, p.qty]));
  for (const symbol of new Set([...held.keys(), ...real.keys()])) {
    const gap = (real.get(symbol) ?? 0n) - (held.get(symbol) ?? 0n);
    if (gap !== 0n) differences.push(`${symbol}:${formatDecimal(gap)}`);
  }
  const listed = new Set(openOrders.map(o => o.clientOrderId));
  for (const o of mine) if (!ENDED.includes(o.status) && (o.status === 'accepted' || o.status === 'partially_filled') && !listed.has(o.clientOrderId)) differences.push(`order for ${o.symbol}:${o.id}`);
  return { differences, held: positions.some(needsStop), coins: positions.some(p => p.assetClass === 'crypto' && needsStop(p)) };
}

/** What the account held when Pentad first looked: written down once, before Pentad has ever traded in it. */
async function startOf(desk: Desk, accountId: string): Promise<{ at: string; cashCents: bigint; positions: [string, bigint][] }> {
  const id = `start-${accountId}`;
  const read = (): Promise<{ at: string; cash: number; positions: string } | null> => desk.db.prepare('SELECT taken_at AS at, cash_cents AS cash, positions_json AS positions FROM equity_snapshots WHERE id = ?').bind(id).first();
  let row = await read();
  if (!row) {
    if (await desk.db.prepare('SELECT 1 AS any_fill FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ? LIMIT 1').bind(accountId).first()) throw new Error('Pentad has traded without a start to count from');
    await takeSnapshot(desk, accountId, id, 'start', desk.now(), null);
    row = (await read())!;
  }
  return { at: row.at, cashCents: BigInt(row.cash), positions: (JSON.parse(row.positions) as { symbol: string; qty: string }[]).map(p => [p.symbol, parseDecimal(p.qty)]) };
}

/** BRK-032, BRK-033: something the broker lists that Pentad did not do. Dividends, fees and splits explain themselves; anything else might not be the Owner. */
async function outside(desk: Desk, accountId: string, a: BrokerActivity): Promise<void> {
  const change = a.qty === null ? null : a.kind === 'fill' && a.side === 'sell' ? -a.qty : a.qty;
  const detail = { activity: a.kind, side: a.side, price: a.price, change };
  if (a.kind === 'dividend' || a.kind === 'fee' || a.kind === 'split') await put(desk, accountId, `activity-${a.id}`, a.kind, a.symbol, a.amountCents, detail, a.at);
  else await ask(desk, accountId, `activity-${a.id}`, a.kind === 'fill' ? 'trade' : a.kind === 'other' ? 'other' : 'transfer', a.symbol, a.amountCents, detail, a.at);
}

const put = (desk: Desk, accountId: string, ref: string, kind: string, symbol: string | null, cents: bigint | null, detail: object, at: string): Promise<boolean> =>
  writeIf(desk.db, 'external_events', { id: `${accountId}:${ref}`, account_id: accountId, kind, symbol, amount_cents: cents === null ? null : Number(cents), detail_json: journalJson(detail), broker_time: at, created_at: desk.now() },
    'NOT EXISTS (SELECT 1 FROM external_events WHERE id = ?)', `${accountId}:${ref}`);

const WHAT = { trade: 'A trade', order: 'An order', transfer: 'A transfer', other: 'A change' } as const;
type Kind = keyof typeof WHAT;
/** One plain sentence, for the notification and for Order history. */
const sentence = (kind: Kind, symbol: string | null): string => `${WHAT[kind]}${symbol === null ? '' : ` in ${symbol}`} was made outside Pentad.`;

export interface Question { id: string; kind: Kind; symbol: string | null; amount_cents: number | null; at: string; text: string }

/** What the Owner has not answered for yet, newest first (GET /api/orders). */
export async function openQuestions(db: D1Database, accountId: string): Promise<Question[]> {
  const { results } = await db.prepare(`
    SELECT x.id, x.kind, x.symbol, x.amount_cents, COALESCE(x.broker_time, x.created_at) AS at FROM external_events x
    WHERE x.account_id = ? AND ${UNANSWERED} ORDER BY at DESC, x.rowid DESC`).bind(accountId).all<Omit<Question, 'text'>>();
  return results.map(q => ({ ...q, text: sentence(q.kind, q.symbol) }));
}

async function ask(desk: Desk, accountId: string, ref: string, kind: Kind, symbol: string | null, cents: bigint | null, detail: object, at: string): Promise<void> {
  await put(desk, accountId, ref, kind, symbol, cents, detail, at);
  await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: 'Was this you?', body: `${sentence(kind, symbol)} Buying waits for your answer.`, symbol, link: '/orders', key: `outside:${ref}` }, desk.now());
}

/** The Owner's answer, and what stands after it. "No" stops all trading, also after a "Yes"; a "Yes" that comes after a "No" changes nothing. Null when there is nothing to answer. */
export async function answerOutside(db: D1Database, accountId: string, eventId: string, mine: boolean, now: string): Promise<{ mine: boolean } | null> {
  if (!(await db.prepare('SELECT 1 AS found FROM external_events WHERE id = ? AND account_id = ?').bind(eventId, accountId).first())) return null;
  await writeIf(db, 'owner_actions', { id: newId(now), account_id: accountId, action: mine ? 'outside_mine' : 'outside_not_mine', subject_kind: 'external_event', subject_id: eventId, shown_json: null, created_at: now }, '1 = 1');
  if (!mine) await turnOn(db, accountId, 'reconciliation', 'You said that something done in the account was not you.', now);
  return { mine: mine && !(await db.prepare("SELECT 1 AS found FROM owner_actions WHERE action = 'outside_not_mine' AND subject_id = ?").bind(eventId).first()) };
}
