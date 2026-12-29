// The stop-loss of everything Pentad holds (docs/33-risk-gate.md section 4), and the way to a sale past a resting stop.
// Three things may sell a name: the Owner's sale, a stop, and the market sale that stands in for a stop. The journal keeps
// them apart: each writes its order only if nothing was added since it looked, and then sees what the others wrote.
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import { roundPrice, sellQty, singleStep, stopPrice, type PriceSteps } from '@pentad/core/sizing';
import type { BrokerClock, BrokerOrder, BrokerPosition } from './broker.ts';
import { check, type Checked } from './check.ts';
import { fromNewYork } from '../providers/zones.ts';
import { addDays } from '../run/collect.ts';
import { barsAsOf } from '../storage/bars.ts';
import { FRESH_MS, covers, needsStop, once, type Desk } from './state.ts';
import { ENDED, journalJson, journalVersion, loadOrders, loadProposal, newId, writeDecision, writeOrderEvent, type JournalOrder, type JournalOrderStatus } from './ledger.ts';
import { notify } from './notify.ts';
import { SETTLE_MS, clearOrder, clearStop, end, note, sendOrder } from './send.ts';
import { turnOn } from './switch.ts';
import { follow, isWaitOver, watch } from './watch.ts';

/** docs/45-broker-spec.md section 2: a coin's stop-limit has its limit 1% below the stop. */
const COIN_STOP_LIMIT_BPS = 9_900n;
/** RSK-030: how long a position may be without a working stop while it trades. */
const NO_STOP_MS = 10 * 60_000;
/** Rounds are a minute apart, give or take. */
const ROUND_MS = 60_000, ROUND_SLACK_MS = 10_000;
const WORKING: readonly JournalOrderStatus[] = ['accepted', 'partially_filled', 'other'];

const ordersFor = (desk: Desk, accountId: string, symbol: string): Promise<JournalOrder[]> => loadOrders(desk.db, 'o.account_id = ? AND o.symbol = ?', accountId, symbol);

/** The buy behind what is held now, and the sales written since. Null when Pentad did not buy it. */
function behind(orders: readonly JournalOrder[]): { entry: JournalOrder; sales: JournalOrder[] } | null {
  const i = orders.map(o => o.purpose === 'entry' && !(ENDED.includes(o.status) && o.filledQty === 0n)).lastIndexOf(true);
  return i < 0 ? null : { entry: orders[i]!, sales: orders.slice(i + 1).filter(o => o.side === 'sell') };
}

/** Every minute, the switch on or off: whatever Pentad holds has a stop, in the right size and at the right price. */
export async function keepStops(desk: Desk, accountId: string): Promise<{ kept: number; missing: string[] }> {
  const result = { kept: 0, missing: [] as string[] };
  // Once anything was bought, the broker is asked what is held. Before that there is nothing to ask.
  const buys = "SELECT EXISTS (SELECT 1 FROM orders o JOIN order_events e ON e.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'entry' AND e.status IN ('accepted', 'partially_filled', 'filled')) AS any_buy";
  if (!(await desk.db.prepare(buys).bind(accountId).first<number>('any_buy'))) return result;
  // What the broker shows as open in this very round. The journal's last word on a stop may be old, so it counts for nothing here.
  // Read before the positions: a stop that sells in between has then taken its position with it.
  const round: Round = { at: desk.now(), open: new Map((await desk.broker.openOrders().catch(() => [])).map(o => [o.clientOrderId, o])) };
  const positions = once(await desk.broker.positions(), p => p.symbol);
  // A stop for something that is held no longer, because it was sold in the broker's own app, could only sell short.
  for (const stop of await loadOrders(desk.db, `o.account_id = ? AND o.purpose = 'stop' AND e.status NOT IN (${ENDED.map(() => '?').join(', ')})`, accountId, ...ENDED)) {
    if (positions.some(p => p.symbol === stop.symbol && p.qty > 0n)) continue;
    await follow(desk, stop, OURS.gone).catch(() => { result.missing.push(stop.symbol); });
  }
  for (const position of positions) {
    if (position.qty <= 0n || position.assetClass === 'other') continue;
    try {
      const why = await protect(desk, accountId, position, round);
      if (why === null || why === PLACED) result.kept++;
      else result.missing.push(position.symbol);
      if (why !== null) await withoutStop(desk, accountId, position, why);
    } catch (error) {
      result.missing.push(position.symbol);
      console.error(JSON.stringify({ at: 'stops', symbol: position.symbol, error: error instanceof Error ? error.name : 'unknown' }));
      await withoutStop(desk, accountId, position, 'it could not be checked');
    }
  }
  return result;
}

/** For the evening run, before it touches any order: the minute's round, and what is still without a working stop after it. */
export async function settlePartFilledBuys(desk: Desk, run: { accountId: string }): Promise<{ items: number; dropped: number; costMicroUsd: 0; note: string | null }> {
  await watch(desk, run.accountId);
  const { kept, missing } = await keepStops(desk, run.accountId);
  return { items: kept, dropped: missing.length, costMicroUsd: 0, note: missing.length ? `no working stop-loss: ${missing.join(', ')}` : null };
}

interface Round { at: string; open: ReadonlyMap<string, BrokerOrder> }
/** Another round is at work on the same name at this moment. It is not protected yet, and nothing is wrong. */
const BUSY = 'its stop is being placed';
/** The broker took a stop just now. Whether it keeps it, only a later round can say. */
const PLACED = 'the broker took its stop and did not keep it';
/** Notes on a stop's events: a later round found it open and right, or found it so no longer. */
const SEEN = 'seen open at the broker', LOST = 'no longer open at the broker as it was placed';
/** Notes on the newest stop: from here on what is left is a crumb, and from here on it is one no more. The time between counts as if a stop worked. */
const CRUMB = 'too little is left to need a stop', GREW = 'enough is held again to need a stop';
/** Why Pentad itself ends a stop. Anything else that closes one is the broker's doing. */
const OURS = { gone: 'nothing is held any more', fell: 'the price fell through its limit', changed: 'its size or price had changed', sale: 'making way for a sale' } as const;

/** Null when this round has seen the position's stop or its sale open at the broker, or it needs none; otherwise why not. */
async function protect(desk: Desk, accountId: string, held: BrokerPosition, round: Round): Promise<string | null> {
  const version = await journalVersion(desk.db);
  const mine = behind(await ordersFor(desk, accountId, held.symbol));
  if (!mine) return null; // not bought by Pentad: reconciliation deals with it
  const { entry, sales } = mine;
  // A sale that is waiting for the market, or that never reached the broker, protects nothing.
  const sale = sales.find(o => o.purpose === 'exit' && !ENDED.includes(o.status) && o.status !== 'waiting' && o.status !== 'not_sent');
  if (sale) return covers(round.open.get(sale.clientOrderId), sale, 1n) ? null : sale.statusAt >= round.at || utcMillis(round.at) - utcMillis(sale.statusAt) < SETTLE_MS ? BUSY : 'the broker does not show its sale as open';

  // The broker's word on the buy when the journal has not caught up with it: the stop does not wait for the paperwork.
  const bought = ENDED.includes(entry.status) ? entry : await desk.broker.getOrder(entry.clientOrderId);
  if (!bought || bought.avgFillPrice === null) return 'its buy could not be read';
  if (isBrokerOpen(bought.status)) return 'the rest of its buy is still open';

  const coin = held.assetClass === 'crypto';
  const asset = coin ? await desk.broker.asset(held.symbol).catch(() => null) : null;
  const last = (await desk.prices.latest([held.symbol]).catch(() => null))?.get(held.symbol) ?? null;
  if (coin && !sales.some(o => o.purpose === 'stop' && !ENDED.includes(o.status))) {
    const crumb = !needsStop(held, { quote: last, now: desk.now(), asset, paid: bought.avgFillPrice });
    if (await markCrumb(desk, entry.id, sales, crumb) && !crumb) return protect(desk, accountId, held, round); // the journal moved
    if (crumb) return null;
  }

  if (coin && (!asset?.qtyStep || !asset.priceStep)) return 'its steps are not known';
  const steps = coin ? singleStep(asset!.priceStep!) : desk.rules.sizing.sharePriceSteps;
  const qty = coin ? sellQty(held.qty, 'crypto', asset!.qtyStep!) : held.qty;
  if (qty === 0n || (asset?.minQty && qty < asset.minQty)) return 'it is too small for the broker to take one';

  const stops = sales.filter(o => o.purpose === 'stop');
  const clock = coin ? null : await desk.broker.clock();
  const trading = clock === null || clock.isOpen;
  const price = trading && last && utcMillis(desk.now()) - utcMillis(last.at) <= FRESH_MS ? last.price : null;

  const resting = stops.find(o => !ENDED.includes(o.status));
  // What the newest stop, or the buy, still covers after what was sold since.
  const base = stops.at(-1) ?? null, covered = base ? base.qty - base.filledQty : bought.filledQty;
  const sold = sales.slice(base ? sales.indexOf(base) + 1 : 0).reduce((sum, o) => (o.purpose === 'exit' ? sum + o.filledQty : sum), 0n);
  const left = covered - sold;
  if (resting && left !== qty) {
    const now = await desk.broker.getOrder(resting.clientOrderId).catch(() => null);
    // It has sold more than the journal knows. Open, it is selling at this moment; closed, it protects nothing until its fills can be read.
    if (now && now.filledQty > resting.filledQty) return isBrokerOpen(now.status) ? null : 'what its stop has sold could not be read';
  }
  let wanted = base?.stopPrice ?? stopPrice(bought.avgFillPrice, desk.rules.limits.stopLossBps, steps); // never moved down (RSK-032)
  if (clock && !(resting && left === qty)) {
    const after = await afterSplit(desk, { boughtAt: ENDED.includes(entry.status) ? entry.statusAt : desk.now(), average: bought.avgFillPrice, since: base?.createdAt ?? entry.createdAt, left, wanted, held, steps, clock, price, orders: [entry, ...sales] });
    if (after === null) {
      if (resting) await follow(desk, resting, SPLIT);
      return SPLIT;
    }
    wanted = after;
  }
  /** The journal's word that it works, held against what the broker showed in this round. */
  const working = async (o: JournalOrder): Promise<string | null> => {
    const shown = round.open.get(o.clientOrderId), right = covers(shown, o, qty);
    if (!right && !shown && utcMillis(o.createdAt) >= utcMillis(round.at)) return BUSY;
    if (right) { await mark(desk, o, SEEN); return null; }
    return shown ? 'the broker shows its stop on other terms' : 'the broker does not show its stop as open';
  };
  if (resting) {
    if (resting.status === 'created' && utcMillis(desk.now()) - utcMillis(resting.statusAt) < SETTLE_MS) return BUSY;
    if (resting.type === 'market' && resting.status !== 'not_sent') return WORKING.includes(resting.status) ? working(resting) : 'the broker has not answered its sale';
    // Below its limit a coin's stop will not sell any more: out at 8% means out, so it makes way for a market sale.
    const fellThrough = price !== null && resting.limitPrice !== null && price < resting.limitPrice;
    const right = resting.type === 'market' || (left === qty && resting.stopPrice === wanted && !fellThrough);
    if (right && resting.status === 'not_sent') return after(await sendOrder(desk, clearStop(resting)), 'its stop did not reach the broker');
    if (right) return WORKING.includes(resting.status) ? working(resting) : 'the broker has not answered its stop';
    await follow(desk, resting, fellThrough ? OURS.fell : OURS.changed);
    return protectAgain(desk, accountId, held.symbol, resting.id, round);
  }

  // Refused by the clock as much as by the price: a market sale of shares is only sent while they trade.
  const sellNow = price !== null && price <= wanted;
  const type = sellNow ? 'market' as const : coin ? 'stop_limit' as const : 'stop' as const;
  // The very same stop turned down before: tried again after 1, 2, 4 and then every 5 minutes. Anything new about it goes out at once.
  const newest = [...stops].reverse(), other = newest.findIndex(o => o.status !== 'rejected' || o.qty !== qty || o.stopPrice !== wanted || o.type !== type);
  const refused = other < 0 ? newest.length : other;
  if (refused > 0 && utcMillis(desk.now()) - utcMillis(base!.statusAt) < Math.min(2 ** (refused - 1), 5) * 60_000 - ROUND_SLACK_MS) return 'the broker turns its stop down';
  const now = desk.now(), id = newId(now);
  const written = await writeDecision(desk.db, version, [
    ['orders', {
      id, account_id: accountId, proposal_id: null, parent_order_id: entry.id, client_order_id: `pentad-${entry.proposalId ?? entry.id}-stop-${stops.length + 1}`, broker: desk.brokerName, mode: desk.tradingMode,
      symbol: held.symbol, side: 'sell', purpose: 'stop', order_type: type, time_in_force: coin ? 'gtc' : 'day', qty: formatDecimal(qty),
      limit_price: type === 'stop_limit' ? formatDecimal(roundPrice(wanted * COIN_STOP_LIMIT_BPS, steps, 10_000n)) : null, stop_price: formatDecimal(wanted), max_cost_cents: null, created_at: now,
    }],
    ['order_events', { id: newId(now), order_id: id, status: 'created', created_at: now }],
  ]);
  if (!written) return BUSY; // the journal moved: the next round looks again
  return after(await sendOrder(desk, clearStop((await loadOrders(desk.db, 'o.id = ?', id))[0]!)), 'the broker did not take its stop');
}
const isBrokerOpen = (status: JournalOrderStatus): boolean => !ENDED.includes(status);
const after = (status: JournalOrderStatus, otherwise: string): string | null => (WORKING.includes(status) ? PLACED : status === 'filled' ? null : otherwise);

/** Once more after a stop was cancelled, on a fresh look at everything, and only if it really is gone. */
async function protectAgain(desk: Desk, accountId: string, symbol: string, stopId: string, round: Round): Promise<string | null> {
  const [old] = await loadOrders(desk.db, 'o.id = ?', stopId);
  if (!ENDED.includes(old!.status)) return 'its old stop is still being cancelled';
  const held = once(await desk.broker.positions(), p => p.symbol).find(p => p.symbol === symbol);
  return held && held.qty > 0n ? protect(desk, accountId, held, round) : null;
}

/** Why a share has no stop while its old price may belong to shares that have been split. */
const SPLIT = 'a split may be under way';
/** A share that lost more than this since the last close may have been split: a 3-for-2 split takes a third. The evening's prices use the same limit. */
const BIG_MOVE_BPS = 2_500n;

interface Holding {
  boughtAt: string; average: bigint; since: string; left: bigint; wanted: bigint; held: BrokerPosition; steps: PriceSteps; clock: BrokerClock; price: bigint | null; orders: readonly JournalOrder[];
}
/**
 * RSK-033, for shares only: the stop's price for what is held now, or null while a split may be under way. A stop at the
 * price from before a split would sell the whole holding, so none is placed until the number of shares and the price are
 * explained: by the provider's list of splits, by the broker's own list, or by a list read after today's opening that shows no split.
 */
async function afterSplit(desk: Desk, h: Holding): Promise<bigint | null> {
  const { wanted, left, held } = h, session = h.clock.nextClose.slice(0, 10);
  const list = await desk.splits.of(held.symbol).catch(() => null);
  const due = list?.splits.filter(s => s.exDate > h.boughtAt.slice(0, 10) && s.exDate <= session) ?? [];
  if (due.length) {
    const factor = due.reduce((all, s) => (all * BigInt(Math.round(s.factor * 1e9))) / ONE, ONE);
    if (factor <= 0n) return null;
    const after = roundPrice(h.average * ONE * (10_000n - desk.rules.limits.stopLossBps), h.steps, factor * 10_000n);
    // Within 2% the stop has followed these splits already. Otherwise the shares must have: a rest may be paid out in cash.
    if (apart(after, wanted) * 50n > wanted) return held.qty !== left && apart(held.qty, (left * wanted) / after) < ONE ? after : null;
    if (held.qty === left) return wanted;
  }
  if (held.qty !== left) {
    const ours = new Set(h.orders.map(o => o.brokerOrderId));
    const listed = once(await desk.broker.activities(h.since), a => a.id).filter(a => a.symbol === held.symbol && (a.brokerOrderId === null || !ours.has(a.brokerOrderId)));
    const outside = listed.reduce((sum, a) => sum + (a.kind === 'split' || a.qty === null ? 0n : a.kind === 'fill' && a.side === 'sell' ? -a.qty : a.qty), 0n);
    if (held.qty - left === outside) return wanted;
    if (listed.some(a => a.kind === 'split')) return roundPrice(wanted * left, h.steps, held.qty);
  } else if (h.price === null || 10_000n * h.price >= (10_000n - BIG_MOVE_BPS) * await lastKnown(desk, h, session)) return wanted;
  return h.clock.isOpen && list && utcMillis(list.readAt) >= utcMillis(fromNewYork(session, '09:30')) ? wanted : null;
}
const apart = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a);

/** The last close before today's session, or what was paid while there is none. */
async function lastKnown(desk: Desk, h: Holding, session: string): Promise<bigint> {
  const bars = await barsAsOf(desk.db, [h.held.symbol], addDays(session, -10), addDays(session, -1), desk.now());
  return bars.length ? parseDecimal(bars.at(-1)!.close) : h.average;
}

/** Writes down that a round found this stop open and right, or no longer. Only a change is written. */
async function mark(desk: Desk, stop: JournalOrder, note: typeof SEEN | typeof LOST): Promise<void> {
  const last = await desk.db.prepare('SELECT note FROM order_events WHERE order_id = ? AND note IN (?, ?) ORDER BY rowid DESC LIMIT 1').bind(stop.id, SEEN, LOST).first<string>('note');
  if (last === note || (last === null && note === LOST)) return;
  const now = desk.now();
  await writeOrderEvent(desk.db, stop.seen, { id: newId(now), order_id: stop.id, status: stop.status, note, created_at: now });
}

/** Writes down that what is held became a crumb, or a holding again. Only a change is written. True when it was. */
async function markCrumb(desk: Desk, entryId: string, sales: readonly JournalOrder[], crumb: boolean): Promise<boolean> {
  const last = await desk.db.prepare('SELECT o.id, e.note FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.parent_order_id = ? AND e.note IN (?, ?) ORDER BY e.rowid DESC LIMIT 1').bind(entryId, CRUMB, GREW).first<{ id: string; note: string }>();
  const stop = crumb ? sales.filter(o => o.purpose === 'stop').at(-1) : sales.find(o => o.id === last?.id);
  if (!stop || crumb === (last?.note === CRUMB)) return false;
  const now = desk.now();
  return writeOrderEvent(desk.db, stop.seen, { id: newId(now), order_id: stop.id, status: stop.status, note: crumb ? CRUMB : GREW, created_at: now });
}

/** One stop's event, oldest first. */
export interface StopEvent { stop: string; status: JournalOrderStatus; note: string | null; at: string }
/**
 * How long a holding has been without a working stop, added up over the gaps (RSK-030). A stop works from the round that
 * found it open to the last round before one that did not. Only one that has worked for ten minutes on end sets the sum back
 * to zero, so a broker that drops each stop after a minute cannot start the count again. `last` names that one time.
 * `from` is when the holding was first found without one, for when it never had any.
 */
export function minutesWithout(events: readonly StopEvent[], now: number, opened: number, from: number): { ms: number; last: string | null; droppedByBroker: boolean } {
  const works: { stop: string; from: number; to: number; open: boolean }[] = [];
  for (const e of events) {
    const at = utcMillis(e.at), last = works.at(-1), open = last?.open && last.stop === e.stop ? last : null;
    if ((e.note === SEEN || e.note === CRUMB) && !open) works.push({ stop: e.stop, from: at, to: now, open: true });
    else if (e.note === CRUMB) continue;
    // It was there in the round before this one, and nobody knows for how long after.
    else if (open && (e.note === LOST || e.note === GREW || ENDED.includes(e.status))) { open.to = Math.max(open.from, at - ROUND_MS); open.open = false; }
  }
  const held = works.filter(w => w.to - w.from >= NO_STOP_MS).at(-1);
  const start = Math.max(held ? held.to : Math.min(from, ...events.slice(0, 1).map(e => utcMillis(e.at))), opened);
  const worked = works.reduce((sum, w) => sum + Math.max(0, w.to - Math.max(w.from, start)), 0);
  const after = held ? events.filter(e => utcMillis(e.at) > held.to) : events;
  const ours: readonly (string | null)[] = [...Object.values(OURS), SPLIT, CRUMB, GREW];
  return { ms: Math.max(0, now - start - worked), last: held ? `${held.stop}:${held.from}` : null, droppedByBroker: after.some(e => e.status === 'rejected' || e.note === LOST || (e.status === 'cancelled' && !ours.includes(e.note))) };
}

/** RSK-030: says so at once, and stops all trading when it adds up to ten minutes while the name trades. */
async function withoutStop(desk: Desk, accountId: string, held: BrokerPosition, why: string): Promise<void> {
  const clock = held.assetClass === 'us_equity' ? await desk.broker.clock().catch(() => null) : null;
  if (clock?.isOpen === false) return;
  const mine = behind(await ordersFor(desk, accountId, held.symbol));
  if (!mine) return;
  // Whatever the reason, this round has not seen its stop at work.
  const resting = mine.sales.find(o => o.purpose === 'stop' && !ENDED.includes(o.status));
  if (resting) await mark(desk, resting, LOST);
  const { results: events } = await desk.db.prepare('SELECT o.id AS stop, e.status, e.note, e.created_at AS at FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.parent_order_id = ? ORDER BY e.rowid').bind(mine.entry.id).all<StopEvent>();
  // Only the time while the name trades counts.
  const opened = clock ? utcMillis(fromNewYork(clock.nextClose.slice(0, 10), '09:30')) : 0, now = desk.now();
  const first = minutesWithout(events, utcMillis(now), opened, utcMillis(now));
  const key = `no-stop:${mine.entry.id}:${first.last ?? 'never'}`;
  const toldAt = await desk.db.prepare('SELECT created_at FROM notifications WHERE dedupe_key = ?').bind(`${accountId}:${key}`).first<string>('created_at');
  // The next one is on its way, and that is no news unless the broker did away with the one before.
  if ((why === PLACED || why === BUSY) && toldAt === null && !first.droppedByBroker) return;
  if (toldAt === null) await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: `${held.symbol} has no stop-loss`, body: `No stop is working: ${why}. Pentad keeps trying.`, symbol: held.symbol, link: '/agents', key }, now);
  const { ms } = minutesWithout(events, utcMillis(now), opened, utcMillis(toldAt ?? now));
  if (ms >= NO_STOP_MS) await turnOn(desk.db, accountId, 'no_stop', `${held.symbol} had no working stop-loss for 10 minutes.`, now);
}

/**
 * Sends the Owner's sale. The stop holds the shares, so it is cancelled first, read back as closed, and the position is
 * read again: a stop that sold meanwhile leaves nothing to sell. While either cannot be read, nothing is sent. A sale that
 * was waiting for the market goes on waiting; one confirmed just now is `not_sent`, and only the Owner can send it again
 * (ADR-018, section 1: nothing else leaves later by itself).
 */
export async function sendSale(desk: Desk, sale: JournalOrder, checked: Checked, otherwise: 'waiting' | 'not_sent'): Promise<JournalOrderStatus> {
  const stops = (await ordersFor(desk, sale.accountId, sale.symbol)).filter(o => o.purpose === 'stop' && !ENDED.includes(o.status));
  for (const stop of stops) await follow(desk, stop, OURS.sale).catch(() => undefined);
  const back = (): Promise<JournalOrderStatus> => note(desk, sale.id, otherwise, 'its stop could not be moved out of the way');
  for (const stop of stops) if (!ENDED.includes((await loadOrders(desk.db, 'o.id = ?', stop.id))[0]!.status)) return back();
  const positions = await desk.broker.positions().catch(() => null);
  if (!positions) return back();
  const held = positions.find(p => p.symbol === sale.symbol)?.qty ?? 0n;
  const step = sale.assetClass === 'crypto' ? (await desk.broker.asset(sale.symbol).catch(() => null))?.qtyStep : desk.rules.sizing.shareQtyStep;
  if (!step) return back();
  if (sellQty(held, sale.assetClass, step) !== sale.qty) return end(desk, sale, { status: 'cancelled', filledQty: 0n, text: 'the position had changed before the sale' });
  return sendOrder(desk, clearOrder(sale, checked));
}

/** Sales that wait go out once the name trades, on fresh checks. The stop has stayed until now. */
export async function sendWaiting(desk: Desk, accountId: string): Promise<void> {
  const waiting = await loadOrders(desk.db, "o.account_id = ? AND e.status = 'waiting'", accountId);
  if (!waiting.length) return;
  const isMarketOpen = (await desk.broker.clock().catch(() => null))?.isOpen === true;
  for (const sale of waiting) {
    if ((sale.assetClass === 'us_equity' && !isMarketOpen) || await isWaitOver(desk, sale)) continue;
    const version = await journalVersion(desk.db), now = desk.now();
    const p = (await loadProposal(desk.db, sale.proposalId!, now, desk.runTimeLondon))!;
    const checked = await check(desk, p);
    if (!checked.ok) {
      if (checked.prechecks.checks.some(c => c.key === 'holding' && !c.ok) && checked.inputs.prechecks.heldQty !== null) {
        await end(desk, sale, { status: 'cancelled', filledQty: 0n, text: 'the position had changed before the sale' });
      }
      await notify(desk.db, accountId, { kind: 'order_ended', category: 'trades', title: `${sale.symbol} sale has not been sent`, body: checked.reasons[0] ?? 'A check failed', symbol: sale.symbol, link: `/orders/${sale.id}`, key: `waiting:${sale.id}` }, now);
      continue; // tried again every minute until it passes, the session ends or the Owner cancels it
    }
    const written = await writeDecision(desk.db, version, [
      ['risk_reviews', { id: newId(now), proposal_id: p.id, stage: 'confirmed', passed: checked.risk.passed, checks_json: JSON.stringify(checked.risk.checks), limits_json: journalJson(desk.rules.limits), portfolio_json: journalJson(checked.inputs), created_at: now }],
      ['order_events', { id: newId(now), order_id: sale.id, status: 'created', created_at: now }],
    ]);
    if (written) await sendSale(desk, (await loadOrders(desk.db, 'o.id = ?', sale.id))[0]!, checked, 'waiting');
  }
}
