// Learning what became of an order, by asking (BRK-020 to BRK-022), and cancelling what may not stay open. Nothing here
// can make an order. Every step can run again. An order's end is written last, after its fills, its snapshot, its
// notification and its proposal's end, so whatever was cut short is done again on the next round.
import { ONE, formatDecimal } from '@pentad/core/decimal';
import { price as priceText } from '@pentad/core/format';
import { utcMillis } from '@pentad/core/indicators';
import { CENT, roundPrice, singleStep } from '@pentad/core/sizing';
import { isOpen, type BrokerActivity, type BrokerOrder } from './broker.ts';
import { areBuysStopped, isSwitchOn, once, type Desk } from './state.ts';
import { ENDED, NEVER_CAME, RUN_BEGAN, UNLISTED, expireProposals, isLive, isOld, isOver, journalJson, loadOrders, newId, writeIf, writeOrderEvent, type JournalOrder, type JournalOrderStatus } from './ledger.ts';
import { notify } from './notify.ts';
import { followTakenOff } from './returned.ts';
import { SETTLE_MS, end, filledInJournal, lookUp, record } from './send.ts';
import { keepStops, sendWaiting } from './stops.ts';
import { tripwires } from './switch.ts';
import { takeSnapshot } from './value.ts';
import { logError, logFault } from '../log.ts';

const UNHEARD: readonly JournalOrderStatus[] = ['created', 'unknown', 'not_sent'];

/** One round over the orders (round.ts says when): proposals past their time expire, and every open order and stop is looked at. False when one of them could not be. */
export async function tick(desk: Desk, accountId: string): Promise<boolean> {
  const expired = await expireProposals(desk.db, accountId, desk.now(), { onlyOld: desk, because: 'too_old' });
  if (expired.length) await desk.db.batch(expired);
  const allRead = await watch(desk, accountId), known = await followTakenOff(desk, accountId);
  await sendWaiting(desk, accountId);
  const { unread } = await keepStops(desk, accountId);
  await tripwires(desk.db, accountId, desk.now());
  return allRead && known && unread === 0;
}

/** False when an order could not be read. */
export async function watch(desk: Desk, accountId: string): Promise<boolean> {
  let allRead = true;
  const open = await loadOrders(desk.db, `o.account_id = ? AND e.status NOT IN (${ENDED.map(() => '?').join(', ')})`, accountId, ...ENDED);
  for (const order of open) {
    try {
      await follow(desk, order);
    } catch (error) {
      allRead = false;
      // One order that cannot be read must not keep the others from being looked at. The next round tries it again.
      logError('watch', error, { order: order.id });
    }
  }
  return allRead;
}

/** Why an order may not stay open, or null when it may. A protective stop always may (RSK-021). */
async function whyCancel(desk: Desk, o: JournalOrder): Promise<string | null> {
  if (o.purpose !== 'entry' && o.purpose !== 'exit') return null;
  if (await isCancelWanted(desk.db, o.id)) return 'cancelled by you';
  if (o.status === 'waiting' && await isWaitOver(desk, o)) return WAITED;
  if (await isSwitchOn(desk.db, o.accountId)) return 'trading was stopped';
  if (o.purpose === 'exit') return null;
  if (await areBuysStopped(desk.db, o.accountId)) return 'the daily loss limit was reached';
  // BRK-015, on its own schedule and not the run's. A share's order is good for its session, which a weekend may put days away, and the broker ends it there (BRK-013).
  return o.assetClass === 'crypto' && await isPastEvening(desk, o) ? LATE : null;
}

const PART = 'only part of it had filled', LATE = 'not filled in time', OVERDUE_MS = 60 * 60_000;
/** Whether a US close came after the order was sent and is over an hour old. Only closes that a round has seen count, at the broker's own time: a half day is right, and a missed one makes it later, never sooner. One that the evening run made up for has the run's time. */
const isDayOver = async (desk: Desk, o: JournalOrder, sentAt: string): Promise<boolean> => o.assetClass === 'us_equity' && o.purpose !== 'stop' &&
  (await desk.db.prepare("SELECT EXISTS (SELECT 1 FROM equity_snapshots WHERE account_id = ?1 AND reason = 'close' AND id = 'close-' || ?1 || '-' || taken_at AND julianday(taken_at) > julianday(?2) AND julianday(taken_at) <= julianday(?3)) AS is_over")
    .bind(o.accountId, sentAt, new Date(utcMillis(desk.now()) - OVERDUE_MS).toISOString()).first<number>('is_over')) === 1;

/** Whether the next evening run has been due since the order's proposal was made. */
async function isPastEvening(desk: Desk, o: JournalOrder): Promise<boolean> {
  const madeAt = o.proposalId === null ? null : await desk.db.prepare('SELECT created_at FROM proposals WHERE id = ?').bind(o.proposalId).first<string>('created_at');
  return madeAt !== null && isOld(madeAt, desk.now(), desk.runTimeLondon);
}
/**
 * Whether an order that the broker never got is given up: it can no longer be sent, and for an own order, which has only ten minutes, as long has
 * passed since it was last sent. A sale can have waited for New York before that, and what is given up too soon could still arrive.
 */
async function isGivenUp(desk: Desk, o: JournalOrder): Promise<boolean> {
  if (o.origin !== 'owner') return isPastEvening(desk, o);
  const sentAt = await desk.db.prepare("SELECT MAX(created_at) AS at FROM order_events WHERE order_id = ? AND status = 'created'").bind(o.id).first<string>('at');
  return await isPastSending(desk, o) && (sentAt === null || !isLive(sentAt, desk.now()));
}
/** Whether the Owner can no longer send this order again. */
export async function isPastSending(desk: Desk, o: JournalOrder): Promise<boolean> {
  const p = o.proposalId === null ? null : await desk.db.prepare(`SELECT p.created_at AS madeAt, p.origin, ${RUN_BEGAN} AS runBegan FROM proposals p WHERE p.id = ?`).bind(o.proposalId).first<Parameters<typeof isOver>[0]>();
  return p !== null && isOver(p, desk.now(), desk.runTimeLondon);
}
/** What the Owner can do about an order that did not leave. */
export const orAgain = async (desk: Desk, o: JournalOrder): Promise<string> => (await isPastSending(desk, o) ? 'You can make a new one in about ten minutes.' : 'Open the order to send it again.');

const WAITED = 'it could not be sent before the market closed';
/** A sale waits for one session, the first after the Owner confirmed it, and never for a later one (ADR-018). */
export const isWaitOver = async (desk: Desk, o: JournalOrder): Promise<boolean> => {
  const close = await desk.db.prepare("SELECT MAX(broker_time) AS at FROM order_events WHERE order_id = ? AND status = 'waiting'").bind(o.id).first<string>('at');
  return close === null || utcMillis(desk.now()) >= utcMillis(close);
};

export const isCancelWanted = async (db: D1Database, orderId: string): Promise<boolean> =>
  (await db.prepare("SELECT EXISTS (SELECT 1 FROM owner_actions WHERE action = 'cancel' AND subject_kind = 'order' AND subject_id = ?) AS wanted").bind(orderId).first<number>('wanted')) === 1;

/** Brings one order up to date, and cancels it when it may not stay open. */
export async function follow(desk: Desk, order: JournalOrder, because: string | null = null): Promise<void> {
  let why = because ?? await whyCancel(desk, order);
  if (order.status === 'waiting') {
    if (why) { await tellEnd(desk, order, null, why); await end(desk, order, { status: 'cancelled', filledQty: 0n, text: why }); }
    return;
  }
  let found = await desk.broker.getOrder(order.clientOrderId).catch((error: unknown) => { if (UNHEARD.includes(order.status)) return null; throw error; });
  if (!found) {
    if (!UNHEARD.includes(order.status)) throw new Error('the broker no longer knows this order');
    const settled = order.status === 'not_sent' || utcMillis(desk.now()) - utcMillis(order.statusAt) >= SETTLE_MS;
    const status = await lookUp(desk, order.id, order.clientOrderId, settled);
    // The broker has just said again that it has no such order. Once the Owner can no longer send it, it is over: it frees its name and its cash.
    why ??= await isGivenUp(desk, order) ? 'not sent in time' : null;
    if (status !== 'not_sent') return;
    if (why) { await tellEnd(desk, order, null, why); await end(desk, order, { status: 'cancelled', filledQty: 0n, text: `${why}; ${NEVER_CAME}` }); }
    // The Owner confirmed it and believes it is on its way. Only his next tap sends it (ADR-018).
    else if (order.status !== 'not_sent' && order.purpose !== 'stop') await notify(desk.db, order.accountId, { kind: 'order_ended', category: 'trades', title: `${order.symbol} ${order.side === 'buy' ? 'buy' : 'sale'} was not sent`, body: `Alpaca did not get it. ${await orAgain(desk, order)}`, symbol: order.symbol, link: `/orders/${order.id}`, key: `unsent:${order.id}:${order.seen}` }, desk.now());
    return;
  }
  // The broker takes no stop while any of the buy is still open, so the rest of it goes first.
  if (order.purpose === 'entry' && found.filledQty > 0n && isOpen(found.status)) why ??= PART;
  const overdue = isOpen(found.status) && await isDayOver(desk, order, found.submittedAt);
  if (overdue) why ??= LATE;
  if (why && isOpen(found.status)) {
    // Whatever this call answers, only the order itself says whether it is cancelled (BRK-022).
    await desk.broker.cancelOrder(found.brokerOrderId).catch(() => undefined);
    found = await desk.broker.getOrder(order.clientOrderId) ?? found;
  }
  if (!(await takeFills(desk, order, found))) { await unlisted(desk, order); return; } // the broker's list of fills is behind: next round
  if (isOpen(found.status)) {
    await record(desk, order.id, found);
    // It goes on being watched and cancelled in each round, and keeps its name and its cash.
    if (overdue) await notify(desk.db, order.accountId, { kind: 'safety', category: 'trades', title: `${order.symbol} order is still open`, body: "Its day is over, but Alpaca has not closed it. Cancel it in Alpaca's own app.", symbol: order.symbol, link: `/orders/${order.id}`, key: `overdue:${order.id}` }, desk.now());
  } else {
    await tellEnd(desk, order, found, why);
    await end(desk, order, { status: found.status, filledQty: found.filledQty, order: found, text: found.reason ?? why });
  }
}

/** Writes the fills that are not in the journal yet (BRK-021). False while the broker's list does not add up to the order. */
export async function takeFills(desk: Desk, order: JournalOrder, found: BrokerOrder): Promise<boolean> {
  if ((await filledInJournal(desk.db, order.id)) !== found.filledQty) await writeFills(desk, order, found);
  await snapshotOf(desk, order);
  return (await filledInJournal(desk.db, order.id)) === found.filledQty;
}

/** The most a list of fills may lag. After that nobody can call the round a good one. */
const UNLISTED_MS = 10 * 60_000;
/** The broker says it filled and does not list all of it. Counted from the first round that saw so since the last fill came; after ten minutes the Owner is told and the round has failed. */
export async function unlisted(desk: Desk, order: JournalOrder): Promise<void> {
  const now = desk.now(), since = await desk.db.prepare("SELECT MAX(e.created_at) AS at FROM order_events e WHERE e.order_id = ?1 AND e.note = ?2 AND e.created_at >= COALESCE((SELECT MAX(created_at) FROM fills WHERE order_id = ?1), '')").bind(order.id, UNLISTED).first<string>('at');
  if (since === null) { await writeOrderEvent(desk.db, order.seen, { id: newId(now), order_id: order.id, status: order.status, note: UNLISTED, created_at: now }); return; }
  if (utcMillis(now) - utcMillis(since) < UNLISTED_MS) return;
  await notify(desk.db, order.accountId, { kind: 'safety', category: 'trades', title: `${order.symbol} filled, but not listed`, body: 'The order has filled at Alpaca, but its fills cannot be read. Pentad keeps trying. Look at it in Alpaca\'s own app.', symbol: order.symbol, link: `/orders/${order.id}`, key: `unlisted:${order.id}` }, now);
  throw new Error('an order has filled and its fills cannot be read');
}

/** The account after the newest fill. Tried in each round until it is there; after ten minutes the order's end no longer waits for it. */
async function snapshotOf(desk: Desk, order: JournalOrder): Promise<void> {
  const last = await desk.db.prepare('SELECT broker_fill_id AS id, created_at AS at FROM fills WHERE order_id = ? ORDER BY rowid DESC LIMIT 1').bind(order.id).first<{ id: string; at: string }>();
  if (!last) return;
  const id = `fill-${last.id}`;
  if (await desk.db.prepare('SELECT 1 AS taken FROM equity_snapshots WHERE id = ?').bind(id).first()) return;
  try {
    await takeSnapshot(desk, order.accountId, id, 'fill', desk.now(), null);
  } catch (error) {
    if (utcMillis(desk.now()) - utcMillis(last.at) < SNAPSHOT_MS) throw error;
    logFault('snapshot', 'given up', { order: order.id });
  }
}
const SNAPSHOT_MS = 10 * 60_000;

async function writeFills(desk: Desk, order: JournalOrder, found: BrokerOrder): Promise<void> {
  const mine = once(await desk.broker.activities(order.createdAt), a => a.id).filter(a => a.kind === 'fill' && a.brokerOrderId === found.brokerOrderId);
  for (const a of mine) {
    // One that cannot be true must not keep the good ones behind it out of the journal. The order then stays short of what it filled, which `unlisted` tells.
    if (a.qty === null || a.price === null || a.qty <= 0n || a.price <= 0n) { logFault('fills', 'a fill without a quantity or a price', { order: order.id }); continue; }
    const now = desk.now();
    await writeIf(desk.db, 'fills', {
      id: newId(now), order_id: order.id, broker_fill_id: a.id, qty: formatDecimal(a.qty), price: formatDecimal(a.price), amount_cents: Number(amountCents(a, a.qty, a.price)), filled_at: a.at, created_at: now,
    }, 'NOT EXISTS (SELECT 1 FROM fills WHERE broker_fill_id = ?)', a.id);
  }
}

export const nearestCents = (qty: bigint, price: bigint): bigint => (2n * qty * price + ONE * CENT) / (2n * ONE * CENT);
/** What a fill moved, without a sign: the broker's figure, or the nearest cent when it gives none. */
function amountCents(a: BrokerActivity, qty: bigint, price: bigint): bigint {
  if (a.amountCents === null) return nearestCents(qty, price);
  return a.amountCents < 0n ? -a.amountCents : a.amountCents;
}

/** docs/62-alerts-and-notifications.md section 1: "Order filled", "Stop-loss sold" and "Order ended". The Owner's own cancel tells him nothing new. */
async function tellEnd(desk: Desk, o: JournalOrder, found: BrokerOrder | null, why: string | null): Promise<void> {
  const qty = found?.filledQty ?? 0n, average = found?.avgFillPrice ?? null, some = qty > 0n && average !== null;
  // A stop that was not needed ends every evening, which is no news either.
  if (!some && (why === 'cancelled by you' || o.purpose === 'stop')) return;
  const name = (qty: bigint): string => `${formatDecimal(qty)} ${o.assetClass === 'crypto' ? 'unit' : 'share'}${qty === ONE ? '' : 's'}`;
  const part = qty < o.qty ? `${formatDecimal(qty)} of ${name(o.qty)}` : name(o.qty);
  const at = some && average >= ONE ? roundPrice(average, singleStep(CENT)) : average;
  // Why it is not all of it: Pentad itself cancels the rest of a buy, so that what was bought gets its stop-loss.
  const rest = qty >= o.qty ? '' : why === PART ? '. Pentad cancelled the rest, so that the stop-loss can be placed.' : found?.status === 'cancelled' ? '. The rest was cancelled.' : '. The rest was not filled.';
  const [title, body] = some
    ? [o.purpose === 'stop' ? `${o.symbol} stop-loss sold${qty < o.qty ? ' a part' : ''}` : `${o.symbol} order ${qty < o.qty ? 'partly filled' : 'filled'}`, `${part} ${o.side === 'buy' ? 'bought' : 'sold'} at ${priceText(formatDecimal(at!))}${rest}`]
    : why === WAITED ? [`${o.symbol} sale was not sent`, `It could not be sent before the market closed.${await hasStop(desk, o) ? ' The stop-loss stays.' : ''} To sell, wait for the next proposal or use Alpaca's app.`]
    : [`${o.symbol} order not filled`, found?.status === 'rejected' ? 'The broker turned it down' : why && why !== LATE ? `Cancelled: ${why}` : o.side === 'buy' ? 'The limit was not reached' : 'It was not sold'];
  await notify(desk.db, o.accountId, { kind: !some ? 'order_ended' : o.purpose === 'stop' ? 'stop_sold' : 'order_filled', category: 'trades', title, body, symbol: o.symbol, link: `/orders/${o.id}`, key: `order:${o.id}:ended` }, desk.now());
}

/** Whether the journal knows of a stop at rest for this name: "the stop-loss stays" is said only then. */
const hasStop = async (desk: Desk, o: JournalOrder): Promise<boolean> =>
  (await loadOrders(desk.db, "o.account_id = ? AND o.symbol = ? AND o.purpose = 'stop' AND e.status IN ('accepted', 'partially_filled')", o.accountId, o.symbol)).length > 0;

export type Cancelled = { refused: 'not_found' | 'not_cancellable' } | { status: JournalOrderStatus; order: JournalOrder };

/** The Owner cancels. His wish is written down first, so an order that turns up late is still cancelled by the next round. */
export async function cancel(desk: Desk, orderId: string): Promise<Cancelled> {
  const [order] = await loadOrders(desk.db, 'o.id = ?', orderId);
  if (!order) return { refused: 'not_found' };
  if (order.purpose !== 'entry' && order.purpose !== 'exit') return { refused: 'not_cancellable' };
  const now = desk.now();
  await writeIf(desk.db, 'owner_actions', {
    id: newId(now), account_id: order.accountId, action: 'cancel', subject_kind: 'order', subject_id: order.id, shown_json: journalJson({ status: order.status, filledQty: order.filledQty }), created_at: now,
  }, '1 = 1');
  if (!ENDED.includes(order.status)) await follow(desk, order).catch(() => undefined); // not done yet: the answer below says what is known
  const [after] = await loadOrders(desk.db, 'o.id = ?', orderId);
  return { status: after!.status, order: after! };
}
