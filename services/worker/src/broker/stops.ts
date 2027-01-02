// The stop-loss of everything Pentad holds (docs/33-risk-gate.md section 4), and the way to a sale past a resting stop.
// Three things may sell a name: the Owner's sale, a stop, and the market sale that stands in for a stop. The journal keeps
// them apart: each writes its order only if nothing was added since it looked, and then sees what the others wrote.
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { ukLongDay } from '@pentad/core/format';
import { utcMillis } from '@pentad/core/indicators';
import { costCents, roundPrice, sellQty, singleStep, stopPrice, type PriceSteps } from '@pentad/core/sizing';
import { REPLACED, isOpen, type BrokerClock, type BrokerOrder, type BrokerPosition } from './broker.ts';
import { check, type Checked } from './check.ts';
import { fromNewYork } from '../providers/zones.ts';
import { addDays } from '../run/collect.ts';
import { BIG_MOVE_BPS } from '../run/history.ts';
import { barsAsOf } from '../storage/bars.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { FRESH_MS, MIN_ORDER_CENTS, covers, isSwitchOn, needsStop, once, ourPrice, type Desk, type Quote, type Split, type Splits } from './state.ts';
import { ENDED, LOST, SEEN, behind, journalJson, journalVersion, loadOrders, loadProposal, newId, ordersOf, writeDecision, writeOrderEvent, type JournalOrder, type JournalOrderStatus } from './ledger.ts';
import { keepBare } from './bare.ts';
import { notify } from './notify.ts';
import { checkHours } from './hours.ts';
import { newTickers } from './ticker.ts';
import { tellOfNight, type ShareSeen } from './night.ts';
import { tellOfGaps, type Seen, type Watched } from './price-gap.ts';
import { SETTLE_MS, clearOrder, clearStop, end, note, sendOrder } from './send.ts';
import { turnOn } from './switch.ts';
import { follow, isWaitOver, watch } from './watch.ts';
import { logError } from '../log.ts';

/** docs/45-broker-spec.md section 2: a coin's stop-limit has its limit 1% below the stop. */
const COIN_STOP_LIMIT_BPS = 9_900n;
/** RSK-030: how long a position may be without a working stop while it trades. */
export const NO_STOP_MS = 10 * 60_000;
/** RSK-033: how long before the opening a resting stop is checked against the list of splits, every minute. */
const BEFORE_OPEN_MS = 15 * 60_000, LAST_LOOK_MS = 2 * 60_000;
/** Rounds are a minute apart, give or take. */
const ROUND_MS = 60_000, ROUND_SLACK_MS = 10_000;
const WORKING: readonly JournalOrderStatus[] = ['accepted', 'partially_filled', 'other'];

/** The orders of a name, and with them the stops of its buys that went out under a later ticker. `was` is the ticker it was bought under, when that was another one. */
const ordersFor = (desk: Desk, accountId: string, symbol: string, was = symbol): Promise<JournalOrder[]> =>
  loadOrders(desk.db, "o.account_id = ?1 AND (o.symbol IN (?2, ?3) OR o.parent_order_id IN (SELECT b.id FROM orders b WHERE b.account_id = ?1 AND b.symbol = ?3 AND b.purpose = 'entry'))", accountId, symbol, was);

/** Every minute, the switch on or off: whatever Pentad holds has a stop, in the right size and at the right price. */
export async function keepStops(desk: Desk, accountId: string): Promise<{ kept: number; missing: string[]; unread: number }> {
  const result = { kept: 0, missing: [] as string[], unread: 0 };
  // Once anything was bought, the broker is asked what is held. Before that there is nothing to ask.
  const buys = "SELECT EXISTS (SELECT 1 FROM orders o JOIN order_events e ON e.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'entry' AND e.status IN ('accepted', 'partially_filled', 'filled')) AS any_buy";
  if (!(await desk.db.prepare(buys).bind(accountId).first<number>('any_buy'))) return result;
  // What the broker shows as open in this very round. The journal's last word on a stop may be old, so it counts for nothing here.
  // Read before the positions: a stop that sells in between has then taken its position with it.
  const round: Round = { at: desk.now(), open: await desk.broker.openOrders().then(all => new Map(all.map(o => [o.clientOrderId, o])), () => null) };
  const read = await desk.broker.positions().catch(() => null);
  if (!read) {
    // Nobody knows what is held. The journal says what should be, and its stops have not been checked.
    result.unread++;
    for (const p of await heldByJournal(desk, accountId)) { result.missing.push(p.symbol); await withoutStop(desk, accountId, p, UNREAD); }
    return result;
  }
  const positions = once(read, p => p.symbol);
  // First, because a name can be gone and the shares still be there. When that can't be told, no stop is taken away on a guess in this round.
  const renamed = await newTickers(desk, accountId, positions, round.open, () => boughtByJournal(desk, accountId)).catch((error: unknown) => { logError('stops', error); result.unread++; return null; });
  // A stop for something that is held no longer, because it was sold in the broker's own app, could only sell short.
  for (const stop of await loadOrders(desk.db, `o.account_id = ? AND o.purpose = 'stop' AND e.status NOT IN (${ENDED.map(() => '?').join(', ')})`, accountId, ...ENDED)) {
    if (positions.some(p => p.symbol === stop.symbol && p.qty > 0n) || (renamed === null && stop.assetClass === 'us_equity') || renamed?.gone.some(r => r.symbol === stop.symbol) || [...renamed?.moved.values() ?? []].includes(stop.symbol)) continue;
    await follow(desk, stop, OURS.gone).catch(() => { result.missing.push(stop.symbol); });
  }
  const facts = await gather(desk, positions), watched: Watched[] = [], shares: ShareSeen[] = [], bare: { symbol: string; placing: boolean }[] = [];
  for (const r of renamed?.gone ?? []) {
    shares.push({ symbol: r.symbol, bare: undefined }); // no next one is placed, so the evening's notice has no word for it, and is not over either
    if (r.stands === null) result.unread++;
    else if (!r.stands) { result.missing.push(r.symbol); bare.push({ symbol: r.symbol, placing: false }); }
  }
  let coins = 0; // without the crumbs, for which no round runs every minute
  for (const position of positions) {
    if (position.qty <= 0n || position.assetClass === 'other') continue;
    const was = renamed?.moved.get(position.symbol);
    let why: string | null = 'it could not be checked';
    try {
      why = await protect(desk, accountId, position, facts, round, was);
      if (why === null || why === PLACED) result.kept++;
      else result.missing.push(position.symbol);
      if (why === UNREAD) result.unread++;
      if (why !== null) await withoutStop(desk, accountId, position, why, was);
    } catch (error) {
      result.missing.push(position.symbol);
      result.unread++;
      logError('stops', error, { symbol: position.symbol });
      await withoutStop(desk, accountId, position, why ?? 'it could not be checked', was);
    }
    const stop = seenOf(position, why, round);
    // Nothing wrong and no stop: a crumb, a name that Pentad did not buy, or a sale on its way. None of them needs a stop.
    if (stop !== null) watched.push({ held: position, stop });
    if (position.assetClass === 'crypto' && (why !== null || stop !== null)) coins++;
    // A share without one that needs none was bought elsewhere, or is being sold.
    if (position.assetClass === 'us_equity' && (why !== null || stop !== null)) shares.push({ symbol: position.symbol, bare: why === null ? null : why === UNREAD || !SURE.includes(why) ? undefined : why === REFUSED ? 'Alpaca turned it down.' : why === CHANGED ? 'It was changed at Alpaca.' : SENTENCES[why] });
    // Placed anew after the close, as every evening, is no gap: the next round says whether it rests.
    const placing = why !== null && ON_ITS_WAY.includes(why);
    if (why !== null && !(placing && position.assetClass === 'us_equity' && facts.clock?.isOpen === false)) bare.push({ symbol: position.symbol, placing });
  }
  if (result.unread === 0) await keepBare(desk.db, accountId, { held: positions.filter(p => p.qty > 0n && p.assetClass !== 'crypto').length + coins, bare }, desk.now()).catch((error: unknown) => { logError('stops', error); });
  // Told last, and it holds up nothing.
  await tellOfGaps(desk, accountId, watched, facts.quotes).catch((error: unknown) => { logError('stops', error); });
  if (facts.clock && renamed) await tellOfNight(desk, accountId, shares, facts.clock).catch((error: unknown) => { logError('stops', error); });
  if (facts.clock) await checkHours(desk, accountId, facts.clock).catch((error: unknown) => { logError('stops', error); });
  return result;
}

/** How much of a holding the stop-losses cover that the broker shows as open, whoever placed them. What is left of a coin below its step is in no order. */
export function coverOf(held: Pick<BrokerPosition, 'symbol' | 'assetClass' | 'qty'>, open: readonly BrokerOrder[]): { covers: bigint; isWhole: boolean; stopPrice: bigint | null } {
  const stops = open.filter(o => o.symbol === held.symbol && o.side === 'sell' && (o.type === 'stop' || o.type === 'stop_limit') && isOpen(o.status)), covers = stops.reduce((sum, o) => sum + o.qty - o.filledQty, 0n);
  // Several at different prices: the lowest, for only there is all of it sold.
  const lowest = stops.reduce<bigint | null>((least, o) => (o.stopPrice !== null && (least === null || o.stopPrice < least) ? o.stopPrice : least), null);
  return { covers, isWhole: covers > 0n && (covers >= held.qty || (held.assetClass === 'crypto' && covers * 100n >= held.qty * 99n)), stopPrice: lowest };
}

/** What this round saw of a holding's stop-loss, for the Owner. Null when there is none and none is needed. "None" is said only of a list that was read. */
function seenOf(held: BrokerPosition, why: string | null, round: Round): Seen | null {
  if (!round.open || why === PLACED || why === BUSY || why === NO_ANSWER) return 'unknown'; // one may have come to rest since the list was read
  const { covers, isWhole } = coverOf(held, [...round.open.values()]);
  if (covers <= 0n) return why === null ? null : 'none';
  if (!isWhole) return { covers };
  return why === null ? 'stands' : 'unknown'; // all of it, but Pentad did not find it in order
}

/** What Pentad bought and has not sold, by its own record. */
async function boughtByJournal(desk: Desk, accountId: string): Promise<{ entry: JournalOrder; sales: JournalOrder[]; qty: bigint }[]> {
  const all = await loadOrders(desk.db, 'o.account_id = ?', accountId);
  return [...new Set(all.filter(o => o.purpose === 'entry').map(o => o.symbol))].flatMap(symbol => {
    const mine = behind(ordersOf(all, symbol)), qty = mine ? mine.sales.reduce((left, o) => left - o.filledQty, mine.entry.filledQty) : 0n;
    return mine && qty > 0n ? [{ ...mine, qty }] : [];
  });
}
const heldByJournal = async (desk: Desk, accountId: string): Promise<BrokerPosition[]> =>
  (await boughtByJournal(desk, accountId)).map(({ entry, qty }) => ({ symbol: entry.symbol, assetClass: entry.assetClass, qty, price: null, valueCents: null }));

/** For the evening run, before it touches any order: the minute's round, and what is still without a working stop after it. */
export async function settlePartFilledBuys(desk: Desk, run: { accountId: string }): Promise<{ items: number; dropped: number; costMicroUsd: 0; note: string | null }> {
  await watch(desk, run.accountId);
  const { kept, missing } = await keepStops(desk, run.accountId);
  return { items: kept, dropped: missing.length, costMicroUsd: 0, note: missing.length ? `no working stop-loss: ${missing.join(', ')}` : null };
}

/** What the price provider says, for one round. */
interface Facts { /** Null when no share is held, or it could not be read. */ clock: BrokerClock | null; quotes: ReadonlyMap<string, Quote> | null; splits: Splits['of'] }
/** When a stored list counts as read: never late enough to prove that there is no split. */
const LONG_AGO = '1970-01-01T00:00:00Z';
/** The longest that a round waits for the price provider: for the prices, and for all the lists of splits together. */
const PROVIDER_MS = 10_000;
/** How long before the opening the shares' prices are asked for again, so that the first round of a session has them. */
const PRICES_BEFORE_OPEN_MS = 5 * 60_000;
/**
 * One call for the prices of what is held and may trade now (DAT-014), before any stop is looked at, and each share's list of splits when it is
 * wanted. A list that cannot be read counts for its own name only. Once waiting has used up the time, no other is asked for in
 * this round, or the last holding would wait for its stop. What the evening's run stored then stands in: it is too old to say
 * that there is no split, but a split it knows of still holds the old price back.
 */
async function gather(desk: Desk, positions: readonly BrokerPosition[]): Promise<Facts> {
  const inTime = async <T>(work: () => Promise<T>, most: number): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work(), new Promise<null>(give => { timer = setTimeout(() => { give(null); }, most); })]); } catch { return null; } finally { clearTimeout(timer); }
  };
  const held = positions.filter(p => p.qty > 0n && p.assetClass !== 'other');
  // While New York is closed nothing here goes by a share's price, so it is not asked for: a day has only so many calls. Not known: it is.
  const clock = held.some(p => p.assetClass === 'us_equity') ? await desk.broker.clock().catch(() => null) : null;
  const rests = clock !== null && !clock.isOpen && utcMillis(clock.nextOpen) - utcMillis(desk.now()) > PRICES_BEFORE_OPEN_MS;
  const names = held.filter(p => !rests || p.assetClass === 'crypto').map(p => p.symbol);
  let left = PROVIDER_MS;
  return {
    clock,
    quotes: names.length ? await inTime(() => desk.prices.latest(names), PROVIDER_MS) : null,
    splits: async (symbol, since) => {
      const from = Date.now(), list = left > 0 ? await inTime(() => desk.splits.of(symbol, since), left) : null;
      left -= Date.now() - from;
      if (list) return list;
      const stored = await splitsAsOf(desk.db, [symbol], desk.now());
      return stored.length ? { readAt: LONG_AGO, splits: stored.map(s => ({ exDate: s.exDate, factor: Number(s.newRate) / Number(s.oldRate), kind: s.kind })) } : null;
    },
  };
}

/** `open` is null when the broker's list could not be read. */
interface Round { at: string; open: ReadonlyMap<string, BrokerOrder> | null }
/** Another round is at work on the same name at this moment. It is not protected yet, and nothing is wrong. */
const BUSY = 'its stop is being placed';
/** The broker took a stop just now. Whether it keeps it, only a later round can say. */
const PLACED = 'the broker took its stop and did not keep it';
/** Two reasons that the Owner is told in words of their own. */
const UNREAD = 'the open orders or the holdings could not be read', CHANGED = 'it was changed at the broker';
const STILL = 'its old stop is still being cancelled';
const REFUSED = 'the broker turns its stop down', NOT_OPEN = 'the broker does not show it as open', NO_ANSWER = 'the broker has not answered', PART_OPEN = 'the rest of its buy is still open', TOO_SMALL = 'it is too small for the broker to take one';
/** With these a stop comes in this round or the next. */
const ON_ITS_WAY: readonly string[] = [PLACED, BUSY, STILL, PART_OPEN];
/** The Owner's words for them (design/states.md, "Notices about orders and stop-losses"). */
const SENTENCES: Readonly<Record<string, string>> = {
  'a split may be under way': 'A split may be under way, so the right price is not known.', 'the number held has changed and nothing explains it': 'The number held changed and nothing explains it yet.', [NOT_OPEN]: 'Alpaca does not show it as open.', [PLACED]: 'Alpaca does not show it as open.', [NO_ANSWER]: 'Alpaca has not answered.',
  [PART_OPEN]: 'Part of the buy is still open.', [TOO_SMALL]: 'The holding is too small for Alpaca to take one.',
};
const MOST_REPLACED = 2;
/** Notes on the newest stop: from here on what is left is a crumb, and from here on it is one no more. The time between counts as if a stop worked. */
const CRUMB = 'too little is left to need a stop', GREW = 'enough is held again to need a stop';
/** Why Pentad itself ends a stop. Anything else that closes one is the broker's doing. */
export const NOTHING_HELD = 'nothing is held any more';
const OURS = { gone: NOTHING_HELD, fell: 'the price fell through its limit', changed: 'its size or price had changed', sale: 'making way for a sale', ticker: 'its ticker has changed', terms: CHANGED } as const;

/** So many changes to one stop within a minute are followed. */
const CHAIN = 10;
/** The open order that took the place of ours: straight, or by way of others that were changed in their turn since the last round. */
async function heirOf(desk: Desk, ours: string, open: readonly BrokerOrder[]): Promise<BrokerOrder | null> {
  for (const order of open) {
    let before = order.replaces ?? null;
    for (let i = 0; before !== null && before !== ours && i < CHAIN; i++) before = (await desk.broker.getOrderById(before))?.replaces ?? null;
    if (before === ours) return order;
  }
  return null;
}

/** Null when this round has seen the position's stop or its sale open at the broker, or it needs none; otherwise why not. */
async function protect(desk: Desk, accountId: string, held: BrokerPosition, facts: Facts, round: Round, was?: string): Promise<string | null> {
  const version = await journalVersion(desk.db);
  const mine = behind(await ordersFor(desk, accountId, held.symbol, was));
  if (!mine) return null; // not bought by Pentad: reconciliation deals with it
  const { entry, sales } = mine;
  // A sale that is waiting for the market, or that never reached the broker, protects nothing.
  const sale = sales.find(o => o.purpose === 'exit' && !ENDED.includes(o.status) && o.status !== 'waiting' && o.status !== 'not_sent');
  if (sale) return !round.open ? UNREAD : covers(round.open.get(sale.clientOrderId), sale, 1n) ? null : sale.statusAt >= round.at || utcMillis(round.at) - utcMillis(sale.statusAt) < SETTLE_MS ? BUSY : NOT_OPEN;

  // The broker's word on the buy when the journal has not caught up with it: the stop does not wait for the paperwork.
  const bought = ENDED.includes(entry.status) ? entry : await desk.broker.getOrder(entry.clientOrderId);
  if (!bought || bought.avgFillPrice === null) return 'its buy could not be read';
  if (isBrokerOpen(bought.status)) return PART_OPEN;

  const coin = held.assetClass === 'crypto';
  const asset = coin ? await desk.broker.asset(held.symbol).catch(() => null) : null;
  const last = facts.quotes?.get(held.symbol) ?? null;
  if (coin && !sales.some(o => o.purpose === 'stop' && !ENDED.includes(o.status))) {
    const crumb = !needsStop(held, { quote: last, now: desk.now(), asset, paid: bought.avgFillPrice });
    if (await markCrumb(desk, entry.id, sales, crumb) && !crumb) return protect(desk, accountId, held, facts, round, was); // the journal moved
    if (crumb) return null;
  }

  if (coin && (!asset?.qtyStep || !asset.priceStep)) return 'its steps are not known';
  const steps = coin ? singleStep(asset!.priceStep!) : desk.rules.sizing.sharePriceSteps;
  const qty = coin ? sellQty(held.qty, 'crypto', asset!.qtyStep!) : held.qty;
  if (qty === 0n || (asset?.minQty && qty < asset.minQty)) return TOO_SMALL;

  const stops = sales.filter(o => o.purpose === 'stop');
  const clock = coin ? null : await desk.broker.clock();
  const trading = clock === null || clock.isOpen;
  // A share's price from before today's opening may be from before a split.
  const from = clock ? utcMillis(fromNewYork(clock.nextClose.slice(0, 10), '09:30')) : 0;
  const price = trading && last && utcMillis(last.at) >= from && utcMillis(desk.now()) - utcMillis(last.at) <= FRESH_MS ? last.price : null;

  const resting = stops.find(o => !ENDED.includes(o.status));
  // Under the old ticker it holds the shares back and may never sell them: it makes way for one under the new ticker, in this same round.
  if (resting && resting.symbol !== held.symbol) {
    await follow(desk, resting, OURS.ticker);
    return protectAgain(desk, accountId, held.symbol, resting.id, facts, round, was);
  }
  // What the newest stop, or the buy, still covers after what was sold since.
  const base = stops.at(-1) ?? null, covered = base ? base.qty - base.filledQty : bought.filledQty;
  const sold = sales.slice(base ? sales.indexOf(base) + 1 : 0).reduce((sum, o) => (o.purpose === 'exit' ? sum + o.filledQty : sum), 0n);
  let left = covered - sold;
  /** The stop that rests is for just what is held. */
  const fits = resting !== undefined && left === qty;
  // An older order may have filled after the newest stop was made or turned down: one that was taken off the records and is there after all
  // (returned.ts). Then all that was bought less all that was sold is the number held, or that number times a listed split (afterSplit).
  const net = bought.filledQty - sales.reduce((sum, o) => sum + o.filledQty, 0n);
  if (left !== qty && net === qty) left = qty;
  if (resting && !fits) {
    const now = await desk.broker.getOrder(resting.clientOrderId).catch(() => null);
    // It has sold more than the journal knows. Open, it is selling at this moment; closed, it protects nothing until its fills can be read.
    if (now && now.filledQty > resting.filledQty) return isBrokerOpen(now.status) ? null : 'what its stop has sold could not be read';
  }
  let moved = false, wanted = base?.stopPrice ?? stopPrice(bought.avgFillPrice, desk.rules.limits.stopLossBps, steps); // never moved down (RSK-032)
  // A stop that rests in the right number is looked at again just before each opening: a split may have been listed since.
  const opensSoon = clock !== null && !clock.isOpen && utcMillis(clock.nextOpen) - utcMillis(desk.now()) <= BEFORE_OPEN_MS;
  if (clock && (opensSoon || !fits)) {
    // The broker's time of the last fill, and not when Pentad heard of it: a split may lie between the two.
    const boughtAt = ENDED.includes(entry.status) ? await desk.db.prepare('SELECT MAX(filled_at) AS at FROM fills WHERE order_id = ?').bind(entry.id).first<string>('at') ?? entry.statusAt : desk.now();
    const after = await afterSplit(desk, accountId, facts, { boughtAt, rests: resting !== undefined, average: bought.avgFillPrice, since: base?.createdAt ?? entry.createdAt, left, net, wanted, held, steps, clock, price, orders: [entry, ...sales] });
    if (typeof after !== 'bigint') {
      if (resting) await follow(desk, resting, after);
      return after;
    }
    moved = after !== wanted;
    wanted = after;
  }
  /** The journal's word that it works, held against what the broker showed in this round. */
  const working = async (o: JournalOrder): Promise<string | null> => {
    if (!round.open) return UNREAD;
    const shown = round.open.get(o.clientOrderId), right = covers(shown, o, qty);
    if (!right && !shown && utcMillis(o.createdAt) >= utcMillis(round.at)) return BUSY;
    if (right) { await mark(desk, o, SEEN); return null; }
    // The order is ours by its id and somebody changed it: it makes way for the right one in this same round. After two such, the Owner is told.
    if (shown && stops.filter(s => s.status === 'cancelled' && (s.note === CHANGED || s.note === REPLACED)).length < MOST_REPLACED) {
      await follow(desk, o, CHANGED);
      const then = await protectAgain(desk, accountId, held.symbol, o.id, facts, round, was);
      return then === STILL ? CHANGED : then;
    }
    return shown ? CHANGED : NOT_OPEN;
  };
  if (resting) {
    if (resting.status === 'created' && utcMillis(desk.now()) - utcMillis(resting.statusAt) < SETTLE_MS) return BUSY;
    if (resting.type === 'market' && resting.status !== 'not_sent') return WORKING.includes(resting.status) ? working(resting) : NO_ANSWER;
    // Below its limit a coin's stop will not sell any more: out at 8% means out, so it makes way for a market sale.
    const fellThrough = price !== null && resting.limitPrice !== null && price < resting.limitPrice;
    const right = resting.type === 'market' || (fits && resting.stopPrice === wanted && !fellThrough);
    if (right && resting.status === 'not_sent') return after(await sendOrder(desk, clearStop(resting)), NO_ANSWER);
    if (right) return WORKING.includes(resting.status) ? working(resting) : NO_ANSWER;
    await follow(desk, resting, fellThrough ? OURS.fell : OURS.changed);
    return protectAgain(desk, accountId, held.symbol, resting.id, facts, round, was);
  }

  // Changed in the broker's app, a stop ends and another order takes its place, under an id that is not ours. It is our stop all
  // the same: it makes way for the right one, twice at most. Only one that leads back to our stop: any other is the Owner's own.
  const heir = base?.status === 'cancelled' && base.note === REPLACED && base.brokerOrderId !== null ? await heirOf(desk, base.brokerOrderId, [...round.open?.values() ?? []].filter(o => o.side === 'sell' && o.symbol === held.symbol)) : null;
  if (heir) {
    if (stops.filter(s => s.note === REPLACED || s.note === CHANGED).length > MOST_REPLACED) return CHANGED;
    await desk.broker.cancelOrder(heir.brokerOrderId).catch(() => undefined);
    const open = await desk.broker.openOrders().catch(() => null);
    if (!open || open.some(o => o.brokerOrderId === heir.brokerOrderId)) return CHANGED;
    const now = once(await desk.broker.positions(), p => p.symbol).find(p => p.symbol === held.symbol);
    return now && now.qty > 0n ? protect(desk, accountId, now, facts, { ...round, open: new Map(open.map(o => [o.clientOrderId, o])) }, was) : null;
  }

  // Changed there too, for all anybody knows: the shares may be spoken for by the order that took its place, and a second stop would be turned down.
  if (!round.open && base?.status === 'cancelled' && base.note === REPLACED) return UNREAD;

  // Refused by the clock as much as by the price: a market sale of shares is only sent while they trade. Never in the round that
  // moved the stop for a split: our price may still be the one from before it.
  const sellNow = price !== null && price <= wanted && !moved;
  const type = sellNow ? 'market' as const : coin ? 'stop_limit' as const : 'stop' as const;
  // The very same stop turned down before: tried again after 1, 2, 4 and then every 5 minutes. Anything new about it goes out at once.
  const newest = [...stops].reverse(), other = newest.findIndex(o => o.status !== 'rejected' || o.qty !== qty || o.stopPrice !== wanted || o.type !== type);
  const refused = other < 0 ? newest.length : other;
  // Worth less at its own limit than the broker's smallest order: turned down once, or likely a crumb while we have no price of our own, it
  // is not sent. Two crumbs in one minute, or one of them twice, would be two refused orders and stop trading for nothing (RSK-022).
  const limit = type === 'stop_limit' ? roundPrice(wanted * COIN_STOP_LIMIT_BPS, steps, 10_000n) : null;
  if (limit !== null && costCents(qty, limit) < MIN_ORDER_CENTS.crypto && (refused > 0 || ourPrice(last, desk.now()) === null)) return TOO_SMALL;
  if (refused > 0 && utcMillis(desk.now()) - utcMillis(base!.statusAt) < Math.min(2 ** (refused - 1), 5) * 60_000 - ROUND_SLACK_MS) return refused > 1 ? REFUSED : NOT_OPEN;
  const now = desk.now(), id = newId(now);
  const written = await writeDecision(desk.db, version, [
    ['orders', {
      id, account_id: accountId, proposal_id: null, parent_order_id: entry.id, client_order_id: `pentad-${entry.proposalId ?? entry.id}-stop-${stops.length + 1}`, broker: desk.brokerName, mode: desk.tradingMode,
      symbol: held.symbol, side: 'sell', purpose: 'stop', order_type: type, time_in_force: coin ? 'gtc' : 'day', qty: formatDecimal(qty),
      limit_price: limit === null ? null : formatDecimal(limit), stop_price: formatDecimal(wanted), max_cost_cents: null, created_at: now,
    }],
    ['order_events', { id: newId(now), order_id: id, status: 'created', created_at: now }],
  ]);
  if (!written) return BUSY; // the journal moved: the next round looks again
  return after(await sendOrder(desk, clearStop((await loadOrders(desk.db, 'o.id = ?', id))[0]!)), NO_ANSWER);
}
const isBrokerOpen = (status: JournalOrderStatus): boolean => !ENDED.includes(status);
const after = (status: JournalOrderStatus, otherwise: string): string | null => (WORKING.includes(status) ? PLACED : status === 'filled' ? null : otherwise);

/** Once more after a stop was cancelled, on a fresh look at everything, and only if it really is gone. */
async function protectAgain(desk: Desk, accountId: string, symbol: string, stopId: string, facts: Facts, round: Round, was?: string): Promise<string | null> {
  const [old] = await loadOrders(desk.db, 'o.id = ?', stopId);
  if (!ENDED.includes(old!.status)) return STILL;
  const held = once(await desk.broker.positions(), p => p.symbol).find(p => p.symbol === symbol);
  return held && held.qty > 0n ? protect(desk, accountId, held, facts, round, was) : null;
}

/** Why a share has no stop while its old price may belong to shares that have been split. */
const SPLIT = 'a split may be under way', COUNT = 'the number held has changed and nothing explains it';

interface Holding {
  boughtAt: string; /** Whether a stop is open for it. */ rests: boolean; average: bigint; since: string; left: bigint; /** All that was bought less all that was sold. */ net: bigint; wanted: bigint; held: BrokerPosition; steps: PriceSteps; clock: BrokerClock; price: bigint | null; orders: readonly JournalOrder[];
}
/** Its ticker of today, and each it had since it was bought. */
const namesOf = (h: Holding): string[] => [...new Set([h.held.symbol, ...h.orders.map(o => o.symbol)])];
/** The splits listed under any of them, each once by its day: nobody knows under which ticker one is listed when the two come together. What one list names counts while another can't be read; the whole is as old as the oldest, so one that can't be read makes it not read. */
async function splitsUnder(facts: Facts, names: readonly string[], since: string): Promise<{ readAt: string; splits: Split[] }> {
  const lists = [];
  for (const name of names) lists.push(await facts.splits(name, since) ?? { readAt: LONG_AGO, splits: [] });
  const all = lists.flatMap(l => l.splits);
  return { readAt: lists.map(l => l.readAt).sort((a, b) => utcMillis(a) - utcMillis(b))[0]!, splits: all.filter((s, i) => all.findIndex(a => a.exDate === s.exDate) === i) };
}
/** The newest close under any of them in these days. */
const closeUnder = async (desk: Desk, names: readonly string[], from: string, to: string, asOf: string): Promise<string | undefined> =>
  (await barsAsOf(desk.db, names, from, to, asOf)).sort((a, b) => (a.sessionDate < b.sessionDate ? -1 : a.sessionDate > b.sessionDate ? 1 : names.indexOf(b.symbol) - names.indexOf(a.symbol))).at(-1)?.close;
/**
 * RSK-033, for shares only: the stop's price for what is held now, or why none can be told: a split may be under way, or the number does not add up. A stop at the
 * price from before a split would sell the whole holding. A changed number of shares has to be explained, by the provider's
 * list of splits or by the broker's own. For a fall in price alone, a list read after today's opening that shows no split is enough.
 */
async function afterSplit(desk: Desk, accountId: string, facts: Facts, h: Holding): Promise<bigint | typeof SPLIT | typeof COUNT> {
  const { wanted, left, held } = h, session = h.clock.nextClose.slice(0, 10), names = namesOf(h);
  const bought = h.boughtAt.slice(0, 10), list = await splitsUnder(facts, names, bought);
  const all = list.splits.filter(s => s.exDate > bought && s.exDate <= session), small = all.filter(isSmall), large = all.filter(s => !isSmall(s));
  const factorOf = (splits: readonly { factor: number }[]): bigint => splits.reduce((all, s) => (all * ratio(s.factor)) / ONE, ONE);
  const stopFor = (factor: bigint): bigint => roundPrice(h.average * ONE * (10_000n - desk.rules.limits.stopLossBps), h.steps, factor * 10_000n);
  // One that was settled as not happened stays on the provider's list. It is left out, or a later one would be measured with it, unless its shares have come after all.
  const none = large.length ? await notHappened(desk.db, accountId, names) : new Set<string>(), withAll = factorOf(large);
  const came = none.size > 0 && held.qty !== left && withAll > 0n && apart(held.qty, (left * wanted) / stopFor(withAll)) < ONE;
  const due = came ? large : large.filter(s => !none.has(s.exDate));
  // The last look before the opening, still no fresh list, and none from the last evening's run: the stop stays, and a split today would
  // make it sell everything. Nobody can know, so the Owner is told in time.
  if (h.rests && !due.length && !h.clock.isOpen && utcMillis(h.clock.nextOpen) - utcMillis(desk.now()) <= LAST_LOOK_MS && utcMillis(desk.now()) - utcMillis(list.readAt) > BEFORE_OPEN_MS && !(await readLastEvening(desk))) {
    await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: `${held.symbol} was not checked for a split`, body: 'The list could not be read. Its stop-loss stays. If it splits today, that could sell all of it at the opening.', symbol: held.symbol, link: '/agents', key: `splits-unread:${held.symbol}:${session}` }, desk.now());
  }
  if (due.length) {
    const factor = factorOf(due);
    if (factor <= 0n) return SPLIT;
    const after = stopFor(factor);
    // A fill that was heard of only after the split (returned.ts): what is held is all of it times the listed ratio, and not nearly but exactly.
    const late = h.net !== left && apart(held.qty, (h.net * factor) / ONE) <= SPECK;
    // Within 2% the stop has followed these splits already. Otherwise the shares must have: a rest may be paid out in cash.
    if (apart(after, wanted) * 50n > wanted) {
      if (held.qty !== left && (late || apart(held.qty, (left * wanted) / after) < ONE)) return after;
      const exDate = due.map(s => s.exDate).sort().at(-1)!;
      // Told beforehand, once for each split. The shares may take days to follow.
      if (!h.clock.isOpen && exDate === session) await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: `${held.symbol} splits on ${ukLongDay(`${exDate}T12:00:00Z`).split(',')[0]!}`, body: 'Its price and number of shares change. Pentad places a new stop-loss once Alpaca shows the new shares.', symbol: held.symbol, link: '/portfolio', key: `split:${held.symbol}:${exDate}` }, desk.now());
      return held.qty === left ? await notCarriedOut(desk, accountId, h, { exDate, session, after }) ?? SPLIT : SPLIT;
    }
    if (held.qty === left) return wanted;
    // The stop went on with the old number, and the shares have come after all: as many as the list says, for a holding that never changed before.
    const [entry, ...sales] = h.orders, unchanged = left === sales.reduce((n, o) => (o.side === 'sell' ? n - o.filledQty : n), entry!.filledQty);
    if (unchanged && apart(held.qty, (left * factor) / ONE) < ONE) return wanted;
  }
  if (held.qty !== left) {
    const ours = new Set(h.orders.map(o => o.brokerOrderId));
    const listed = once(await desk.broker.activities(h.since), a => a.id).filter(a => a.symbol !== null && names.includes(a.symbol) && (a.brokerOrderId === null || !ours.has(a.brokerOrderId)));
    const outside = listed.reduce((sum, a) => sum + (a.kind === 'split' || a.qty === null ? 0n : a.kind === 'fill' && a.side === 'sell' ? -a.qty : a.qty), 0n);
    const traded = listed.reduce((sum, a) => sum + (a.kind !== 'fill' || a.qty === null ? 0n : a.side === 'sell' ? -a.qty : a.qty), 0n);
    if (traded !== 0n && held.qty - left === traded) return wanted;
    // The shares of a small stock dividend have come: as many as were listed, but for a rest paid in cash.
    if (held.qty > left && small.some((_, i) => { const most = small.slice(i).reduce((n, s) => (n * ratio(s.factor)) / ONE, left); return held.qty <= most + SPECK && most - held.qty < ONE; })) return roundPrice(wanted * left, h.steps, held.qty);
    if (held.qty - left === outside) return wanted;
    // An empty list proves nothing here, nor does the broker's word that there was some split: only a listed ratio that fits the
    // number gives a price. What nobody explains is never sold (RSK-033).
    return COUNT;
  }
  if (h.price === null || 10_000n * h.price >= (10_000n - BigInt(BIG_MOVE_BPS)) * await lastKnown(desk, h, session)) return wanted;
  return h.clock.isOpen && utcMillis(list.readAt) >= utcMillis(fromNewYork(session, '09:30')) ? wanted : SPLIT;
}
/**
 * A listed split whose day has come while the account still holds the old number, as on paper, where none is ever carried out. The
 * price since the opening says what happened in the market: near the last close divided by the ratio, it has split, and the stop
 * goes to the new price for the number that is held. After one whole session without that the list was wrong and the old stop comes
 * back; when the price cannot tell, the lower of the two is taken. Until then there is no stop (RSK-030's ten minutes run).
 */
async function notCarriedOut(desk: Desk, accountId: string, h: Holding, { exDate, session, after }: { exDate: string; session: string; after: bigint }): Promise<bigint | null> {
  const { wanted } = h, { symbol } = h.held, lower = after < wanted ? after : wanted, none = `split-none:${symbol}:${exDate}`, unclear = `split-unclear:${symbol}:${exDate}`;
  const tell = (title: string, body: string, as: string): Promise<void> => notify(desk.db, accountId, { kind: 'safety', category: 'trades', title, body, symbol, link: '/portfolio', key: as }, desk.now());
  // Settled once: the price of a later week says nothing about that day, and a stop that is sent again is the same one.
  const names = namesOf(h), keys = (is: string): string => JSON.stringify(names.map(n => `${accountId}:${is}:${n}:${exDate}`));
  const settled = await desk.db.prepare('SELECT dedupe_key IN (SELECT value FROM json_each(?1)) AS none FROM notifications WHERE dedupe_key IN (SELECT value FROM json_each(?1) UNION ALL SELECT value FROM json_each(?2))').bind(keys('split-none'), keys('split-unclear')).first<{ none: number }>();
  if (settled) return settled.none === 1 ? wanted : lower;
  if (h.price === null) return null; // the market is closed, or we have no price from after its opening
  const price = h.price, close = await closeUnder(desk, names, addDays(exDate, -10), addDays(exDate, -1), `${exDate}T09:00:00Z`), before = close === undefined ? null : parseDecimal(close);
  const near = (to: bigint): boolean => apart(price, to) * 10_000n <= desk.rules.splitPriceWidthBps * to;
  const split = before !== null && near((before * after) / wanted), still = before !== null && near(before);
  if (split && !still) {
    await tell(`${symbol} has split, but not in your account`, 'Its stop-loss now fits the new price and the old number of shares. If Alpaca changes the number later, it follows.', `split-price:${symbol}:${exDate}`);
    return after;
  }
  if (session <= exDate) return null;
  if (still && !split) {
    await tell(`${symbol} has not split after all`, 'Its price did not change on the day that was listed. Its old stop-loss is back.', none);
    return wanted;
  }
  await tell(`${symbol}: was there a split?`, 'Its price does not tell, and your account has the old number of shares. The lower of the two stop-losses is placed.', unclear);
  return lower;
}
/** The days of listed splits that `notCarriedOut` settled as not happened. */
async function notHappened(db: D1Database, accountId: string, names: readonly string[]): Promise<Set<string>> {
  const all = await Promise.all(names.map(async name => {
    const start = `${accountId}:split-none:${name}:`;
    return (await db.prepare('SELECT dedupe_key AS key FROM notifications WHERE substr(dedupe_key, 1, length(?1)) = ?1').bind(start).all<{ key: string }>()).results.map(r => r.key.slice(start.length));
  }));
  return new Set(all.flat());
}

/** Whether an evening run of the last day read the whole list of splits, for every share it looked at. */
const readLastEvening = async (desk: Desk): Promise<boolean> => (await desk.db.prepare("SELECT 1 AS whole FROM job_runs WHERE step = 'price changes' AND ok = 1 AND dropped = 0 AND COALESCE(note, '') NOT LIKE '%not whole%' AND julianday(finished_at) BETWEEN julianday(?1) - 1 AND julianday(?1) LIMIT 1")
  .bind(desk.now()).first()) !== null;
const ratio = (factor: number): bigint => BigInt(Math.round(factor * 1e9));
/** What rounding a factor can add to a number of shares. */
const SPECK = 1_000n;
/**
 * Below 25% the shares of a stock dividend come days or weeks after the ex-date; from 25% on the ex-date follows the day they are
 * paid (FINRA rule 11140(b)). So a small one leaves the stop as it is until the broker shows more shares.
 */
const isSmall = (s: Split): boolean => s.kind === 'stock_dividend' && s.factor < 1.25;
const apart = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a);

/** The last close before today's session, or what was paid while there is none. */
async function lastKnown(desk: Desk, h: Holding, session: string): Promise<bigint> {
  const close = await closeUnder(desk, namesOf(h), addDays(session, -10), addDays(session, -1), desk.now());
  return close === undefined ? h.average : parseDecimal(close);
}

/** Writes down that a round found this stop open and right, or no longer. Only a change is written. */
async function mark(desk: Desk, stop: JournalOrder, note: typeof SEEN | typeof LOST): Promise<void> {
  const last = await desk.db.prepare('SELECT note FROM order_events WHERE order_id = ? AND note IN (?, ?) ORDER BY rowid DESC LIMIT 1').bind(stop.id, SEEN, LOST).first<string>('note');
  if (last === note) return;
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

/** What stands beside a stop that ended and was no one else's doing. */
const OWN_NOTES: readonly (string | null)[] = [...Object.values(OURS), SPLIT, COUNT, REPLACED, CRUMB, GREW];

/** One stop's event, oldest first. */
export interface StopEvent { stop: string; status: JournalOrderStatus; note: string | null; at: string }
/**
 * How long a holding has been without a working stop, added up over the gaps (RSK-030). A stop works from the round that
 * found it open to the last round before one that did not. Only one that has worked for ten minutes on end sets the sum back
 * to zero, so a broker that drops each stop after a minute cannot start the count again. `last` names that one time.
 * `from` is when the holding was first found without one, for when it never had any.
 */
export function minutesWithout(events: readonly StopEvent[], now: number, opened: number, from: number): { ms: number; last: string | null; dropped: number; lost: string[] } {
  const works = workingTimes(events, now);
  const held = works.filter(w => w.to - w.from >= NO_STOP_MS).at(-1);
  const start = Math.max(held ? held.to : Math.min(from, ...events.slice(0, 1).map(e => utcMillis(e.at))), opened);
  const worked = works.reduce((sum, w) => sum + Math.max(0, w.to - Math.max(w.from, start)), 0);
  const after = held ? events.filter(e => utcMillis(e.at) > held.to) : events;
  return { ms: Math.max(0, now - start - worked), last: held ? `${held.stop}:${held.from}` : null, dropped: new Set(after.filter(e => e.status === 'rejected' || e.note === LOST || (e.status === 'cancelled' && !OWN_NOTES.includes(e.note))).map(e => e.stop)).size, lost: after.filter(e => e.note === LOST && utcMillis(e.at) >= opened).map(e => e.at) };
}

/** When each stop worked. The last time goes on until `now`. */
export function workingTimes(events: readonly StopEvent[], now: number): { stop: string; from: number; to: number; open: boolean }[] {
  const works: { stop: string; from: number; to: number; open: boolean }[] = [];
  for (const e of events) {
    const at = utcMillis(e.at), last = works.at(-1), open = last?.open && last.stop === e.stop ? last : null;
    if ((e.note === SEEN || e.note === CRUMB) && !open) works.push({ stop: e.stop, from: at, to: now, open: true });
    else if (e.note === CRUMB) continue;
    // It was there in the round before this one, and nobody knows for how long after.
    else if (open && (e.note === LOST || e.note === GREW || ENDED.includes(e.status))) { open.to = Math.max(open.from, at - ROUND_MS); open.open = false; }
  }
  return works;
}

/** What a round has found out. Anything else means that a call got no answer, which says nothing about the stop. */
const SURE: readonly string[] = [SPLIT, COUNT, UNREAD, CHANGED, REFUSED, NOT_OPEN, PLACED, PART_OPEN, TOO_SMALL];
/** Whether its buy filled in this very round: one call without an answer is then no news, because the next round tries again. While the fill is not in the journal, a failed round just before says no. */
async function isNew(desk: Desk, accountId: string, entry: JournalOrder): Promise<boolean> {
  const filledAt = await desk.db.prepare('SELECT MAX(created_at) AS at FROM fills WHERE order_id = ?').bind(entry.id).first<string>('at'), now = utcMillis(desk.now());
  if (filledAt !== null) return now - utcMillis(filledAt) < ROUND_MS - ROUND_SLACK_MS;
  const failedAt = await desk.db.prepare("SELECT MAX(created_at) AS at FROM job_runs WHERE step = 'round' AND agent = ? AND ok = 0").bind(accountId).first<string>('at');
  return failedAt === null || now - utcMillis(failedAt) > 2 * ROUND_MS;
}

/** RSK-030: says so at once, and stops all trading when it adds up to ten minutes while the name trades. */
async function withoutStop(desk: Desk, accountId: string, held: BrokerPosition, why: string, was?: string): Promise<void> {
  const clock = held.assetClass === 'us_equity' ? await desk.broker.clock().catch(() => null) : null;
  if (clock?.isOpen === false) return;
  const mine = behind(await ordersFor(desk, accountId, held.symbol, was));
  if (!mine) return;
  // Whatever the reason, this round has not seen its stop at work.
  const resting = mine.sales.find(o => o.purpose === 'stop' && !ENDED.includes(o.status));
  if (resting && why !== PLACED && why !== BUSY) await mark(desk, resting, LOST);
  const { results: events } = await desk.db.prepare('SELECT o.id AS stop, e.status, e.note, e.created_at AS at FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.parent_order_id = ? ORDER BY e.rowid').bind(mine.entry.id).all<StopEvent>();
  // Only the time while the name trades counts.
  const opened = clock ? utcMillis(fromNewYork(clock.nextClose.slice(0, 10), '09:30')) : 0, now = desk.now();
  const first = minutesWithout(events, utcMillis(now), opened, utcMillis(now));
  const key = `no-stop:${mine.entry.id}:${first.last ?? 'never'}`, keys = [key, `${key}:split`, `${key}:changed`] as const;
  const toldAt = await desk.db.prepare('SELECT MIN(created_at) AS at FROM notifications WHERE dedupe_key IN (?, ?, ?)').bind(...keys.map(k => `${accountId}:${k}`)).first<string>('at');
  // The next one is on its way, and that is no news unless the broker did away with two before it.
  if ((why === PLACED || why === BUSY) && toldAt === null && first.dropped < 2) { await tellCancelled(desk, accountId, mine.sales, now); return; }
  if (toldAt === null && first.last === null && !SURE.includes(why) && await isNew(desk, accountId, mine.entry)) return;
  const { symbol } = held, tell = (title: string, body: string, as: string): Promise<void> => notify(desk.db, accountId, { kind: 'safety', category: 'trades', title, body, symbol, link: '/agents', key: as }, now);
  if (why === UNREAD) await tellUnread(desk, accountId, first.lost, now);
  else if (why === CHANGED) await tell(`Check ${symbol}'s stop-loss`, `It was changed at Alpaca. Cancel it in Alpaca's app and Pentad places a new one.`, keys[2]);
  else await tell(`${symbol} has no stop-loss`, `${why === REFUSED ? 'Alpaca turned it down twice.' : SENTENCES[why] ?? 'It could not be checked.'} Pentad keeps trying. ${await after10(desk, accountId, 'without one')}`, why === SPLIT || why === COUNT ? keys[1] : key);
  const { ms } = minutesWithout(events, utcMillis(now), opened, utcMillis(toldAt ?? now));
  if (ms < NO_STOP_MS) return;
  await turnOn(desk.db, accountId, 'no_stop', why === UNREAD ? 'The stops could not be checked for 10 minutes.' : `${symbol} had no working stop-loss for 10 minutes.${why === TOO_SMALL ? ' It is too small for Alpaca to take one.' : ''}${why === SPLIT || why === COUNT || why === TOO_SMALL ? ` Sell it in Alpaca's own app, then press Resume.` : ''}`, now, { about: [why === UNREAD ? 'unread' : symbol] });
}

/** ALR-014: a stop-loss that ended at Alpaca without Pentad's doing, and not with its day. Who did it nobody can tell. The next one is on its way, so the time without one stays as it is. Once an hour for a name at most. */
async function tellCancelled(desk: Desk, accountId: string, sales: readonly JournalOrder[], now: string): Promise<void> {
  const last = sales.filter(o => o.purpose === 'stop' && ENDED.includes(o.status)).at(-1);
  if (last?.status !== 'cancelled' || OWN_NOTES.includes(last.note) || utcMillis(now) - utcMillis(last.statusAt) > 2 * ROUND_MS) return;
  const title = `${last.symbol}'s stop-loss was cancelled at Alpaca`;
  if (await desk.db.prepare('SELECT 1 AS told FROM notifications WHERE account_id = ? AND title = ? AND julianday(created_at) > julianday(?) - 1.0 / 24').bind(accountId, title, now).first()) return;
  await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title, body: 'Pentad is placing a new one.', symbol: last.symbol, link: '/portfolio', key: `stop-cancelled:${last.id}` }, now);
}

/**
 * The broker's list of open orders cannot be read. The stops most likely rest, so one lost round is no news. From the second on,
 * in a row or not, it is said, once for the account until the stops have worked for ten minutes: those rounds add up as well.
 */
async function tellUnread(desk: Desk, accountId: string, lost: readonly string[], now: string): Promise<void> {
  const [lostAt] = lost;
  if (lostAt === undefined || (lost.length < 2 && utcMillis(now) - utcMillis(lostAt) < ROUND_MS - ROUND_SLACK_MS)) return;
  if (await desk.db.prepare("SELECT 1 AS told FROM notifications WHERE account_id = ? AND title = ? AND julianday(created_at) >= julianday(?)").bind(accountId, UNREAD_TITLE, lostAt).first()) return;
  await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: UNREAD_TITLE, body: `Alpaca is not answering. Your stop-losses may still be in place. ${await after10(desk, accountId, 'like this')}`, symbol: null, link: '/agents', key: `stops-unread:${now}` }, now);
}
/** What comes of it. Said as it is: while trading is stopped already, nothing more stops. */
const after10 = async (desk: Desk, accountId: string, how: string): Promise<string> => (await isSwitchOn(desk.db, accountId) ? 'Trading is stopped already.' : `After 10 minutes of trading ${how}, all trading stops.`);
const UNREAD_TITLE = 'Stop-losses could not be checked';

/**
 * Sends the Owner's sale. The stop holds the shares, so it is cancelled first, read back as closed, and the position is
 * read again: a stop that sold meanwhile leaves nothing to sell. While either cannot be read, nothing is sent. A sale that
 * was waiting for the market goes on waiting; one confirmed just now is `not_sent`, and only the Owner can send it again
 * (ADR-018, section 1: nothing else leaves later by itself).
 */
export async function sendSale(desk: Desk, sale: JournalOrder, checked: Checked, otherwise: 'waiting' | 'not_sent'): Promise<JournalOrderStatus> {
  const stops = (await ordersFor(desk, sale.accountId, sale.symbol)).filter(o => o.symbol === sale.symbol && o.purpose === 'stop' && !ENDED.includes(o.status));
  for (const stop of stops) await follow(desk, stop, OURS.sale).catch(() => undefined);
  const back = async (): Promise<JournalOrderStatus> => {
    if (otherwise === 'not_sent') await notify(desk.db, sale.accountId, { kind: 'order_ended', category: 'trades', title: `${sale.symbol} sale was not sent`, body: 'Its stop-loss could not be moved out of the way. Open the order to send it again.', symbol: sale.symbol, link: `/orders/${sale.id}`, key: `stuck:${sale.id}:${sale.seen}` }, desk.now());
    return note(desk, sale.id, otherwise, 'its stop could not be moved out of the way');
  };
  for (const stop of stops) if (!ENDED.includes((await loadOrders(desk.db, 'o.id = ?', stop.id))[0]!.status)) return back();
  const positions = await desk.broker.positions().catch(() => null);
  if (!positions) return back();
  const held = positions.find(p => p.symbol === sale.symbol)?.qty ?? 0n;
  const step = sale.assetClass === 'crypto' ? (await desk.broker.asset(sale.symbol).catch(() => null))?.qtyStep : desk.rules.sizing.shareQtyStep;
  if (!step) return back();
  if (sellQty(held, sale.assetClass, step) !== sale.qty) return end(desk, sale, { status: 'cancelled', filledQty: 0n, text: 'the position had changed before the sale' });
  return sendOrder(desk, clearOrder(sale, checked));
}

/** A reason fit for a lock screen: no figure, and short enough not to be cut off. */
const plain = (reason: string | undefined): string => (reason !== undefined && !/\d/.test(reason) && reason.length <= 70 ? reason : 'A check failed.');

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
      await notify(desk.db, accountId, { kind: 'order_ended', category: 'trades', title: `${sale.symbol} sale is waiting`, body: `${plain(checked.reasons[0])} Pentad tries again until the market closes. The stop-loss stays.`, symbol: sale.symbol, link: `/orders/${sale.id}`, key: `waiting:${sale.id}` }, now);
      continue; // tried again every minute until it passes, the session ends or the Owner cancels it
    }
    const written = await writeDecision(desk.db, version, [
      ['risk_reviews', { id: newId(now), proposal_id: p.id, stage: 'confirmed', passed: checked.risk.passed, checks_json: JSON.stringify(checked.risk.checks), limits_json: journalJson(desk.rules.limits), portfolio_json: journalJson({ ...checked.inputs, prechecks_result: checked.prechecks.checks, reasons: checked.reasons }), created_at: now }],
      ['order_events', { id: newId(now), order_id: sale.id, status: 'created', created_at: now }],
    ]);
    if (written) await sendSale(desk, (await loadOrders(desk.db, 'o.id = ?', sale.id))[0]!, checked, 'waiting');
  }
}
