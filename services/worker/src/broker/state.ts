// What the risk gate needs to know of an account, read once and fresh. The evening run and the Owner's approve and confirm
// all read it here, so they cannot disagree. Whatever could not be read is null, and null blocks.
import { londonDate, previousCloseValue } from '@pentad/core/days';
import { ONE } from '@pentad/core/decimal';
import type { EventsKnown } from '@pentad/core/events';
import { utcMillis } from '@pentad/core/indicators';
import type { TradingRules } from '@pentad/core/rules';
import { CENT, costCents, isLeftover, type Side } from '@pentad/core/sizing';
import { isOpen, type Broker, type BrokerAccount, type BrokerActivity, type BrokerAsset, type BrokerClock, type BrokerOrder, type BrokerPosition } from './broker.ts';
import { isProtectiveStop } from '../pipeline/state.ts';
import { BIG_MOVE_BPS } from '../run/history.ts';
import { membersOfVersion } from '../storage/members.ts';
import { versionOn } from '../storage/universe.ts';
import { ENDED, isLive, loadOrders, type JournalOrder } from './ledger.ts';

export interface Quote { price: bigint; at: string }
/** The last trade of each name, from the price provider, in one call. A name it has none for is left out. */
interface Prices { latest(symbols: readonly string[]): Promise<ReadonlyMap<string, Quote>> }

/** A share split by its ex-date. `factor` is the shares held after for each one before: 2 for a 2-for-1 split. */
export interface Split { exDate: string; factor: number; /** As the provider names it: `stock_dividend`, `forward_split` and so on. */ kind: string }
/** The price provider's own list of splits, those that are announced included, and when it was read. Null when it could not be. */
/** `since` is the day a holding was bought, so that none of its splits is missed. */
export interface Splits { of(symbol: string, since?: string): Promise<{ readAt: string; splits: readonly Split[] } | null> }

/** One New York session, in UTC. */
export interface Session { opensAt: string; closesAt: string }
/** The exchange's calendar for one New York day (YYYY-MM-DD). Null: no session on it. Undefined: it could not be read. */
export interface Sessions { on(day: string): Promise<Session | null | undefined> }

/** What a company has told the SEC of late (ADR-024), with the time its list was last read whole. Null when it never was. */
export interface Filings { of(symbol: string): Promise<EventsKnown | null> }

/** What the trading code works with. Everything outside it is handed in, the time included. */
export interface Desk {
  db: D1Database;
  broker: Broker;
  brokerName: 'fake' | 'alpaca';
  prices: Prices;
  splits: Splits;
  sessions: Sessions;
  filings: Filings;
  rules: TradingRules;
  /** RUN_TIME_LONDON in config/trading.json. */
  runTimeLondon: string;
  tradingMode: 'paper' | 'live';
  now: () => string;
}

export const orNull = <T>(read: Promise<T>): Promise<T | null> => read.catch(() => null);
/** One row for each key: the broker may say a thing twice. */
export const once = <T>(rows: readonly T[], key: (row: T) => string): T[] => [...new Map(rows.map(r => [key(r), r])).values()];

export interface GateState {
  mode: 'paper' | 'live' | null;
  /** Whether it can neither sell what it does not hold nor buy with borrowed money. Pentad buys with no other (BRK-014); it sells and protects what is held with any (RSK-021). */
  isSafe: boolean | null;
  canTrade: boolean | null;
  clock: BrokerClock | null;
  cashCents: bigint | null;
  /** What open buys, buys on their way and live approvals may still take. */
  reservedCents: bigint | null;
  positions: BrokerPosition[] | null;
  openOrders: BrokerOrder[] | null;
  /** Names with an open order other than a protective stop. */
  busySymbols: ReadonlySet<string> | null;
  /** Names with a protective stop that has not ended in the journal. One the journal does not know is in `busySymbols`. A buy waits for it: it could sell what is bought. */
  stopSymbols: ReadonlySet<string> | null;
  /** Cash and positions at the latest prices, worked out here. Null unless every holding has a fresh price and the broker's own figure agrees. */
  portfolioValueCents: bigint | null;
  previousCloseValueCents: bigint | null;
  netFlowsCents: bigint | null;
  buysStopped: boolean | null;
  killSwitchOn: boolean | null;
  approvedBuyIdsToday: string[] | null;
  /** Names Pentad bought that trade now with no stop or sale working, and buys that filled in part and are still open. No new buy while there is one. */
  withoutStop: string[] | null;
  /** Orders, trades and transfers made outside Pentad that the Owner has not answered for. No new buy while there is one. */
  unanswered: number | null;
  /** Held or on order under a name that was never in the universe: it may be one Pentad is about to buy, written another way. No new buy while there is one. */
  strangers: string[] | null;
}

/** `except` is the proposal that is being checked: its own approval and order do not stand in its way. */
export async function readGateState(desk: Desk, accountId: string, except: string | null = null): Promise<GateState> {
  const { db, broker } = desk, now = desk.now();
  const [account, allPositions, clock, allOpen, journal, killSwitchOn, buysStopped, approvedBuyIdsToday, loss] = await Promise.all([
    orNull(broker.account()), orNull(broker.positions()), orNull(broker.clock()), orNull(broker.openOrders()), orNull(ordersInPlay(db, accountId, except, now)),
    orNull(isSwitchOn(db, accountId)), orNull(areBuysStopped(db, accountId)), orNull(buysApprovedToday(db, accountId, now)), orNull(sinceLastClose(desk, accountId, now)),
  ]);
  const positions = allPositions && once(allPositions, p => p.symbol);
  const quotes = positions && await orNull(positions.length ? desk.prices.latest(positions.map(p => p.symbol)) : Promise.resolve(new Map<string, Quote>()));
  const openOrders = allOpen && journal && once(allOpen, o => o.brokerOrderId).filter(o => !journal.own.includes(o.clientOrderId));
  // An order the broker lists counts for what is left of it. One only the journal knows counts in full, until the
  // broker's answer has been written down. A buy without a limit, made elsewhere, could take everything.
  let reservedCents: bigint | null = null, busySymbols: Set<string> | null = null, stopSymbols: Set<string> | null = null;
  if (openOrders) {
    const stops = new Set(journal.orders.filter(o => o.purpose === 'stop').map(o => o.clientOrderId));
    stopSymbols = new Set(journal.orders.filter(o => o.purpose === 'stop').map(o => o.symbol));
    busySymbols = new Set([...openOrders.filter(o => !stops.has(o.clientOrderId)), ...journal.orders.filter(o => o.purpose !== 'stop')].map(o => o.symbol));
  }
  if (openOrders && account) {
    const listed = new Set(openOrders.map(o => o.clientOrderId));
    reservedCents = journal.approvedCents;
    for (const o of openOrders) if (o.side === 'buy') reservedCents += o.limitPrice === null ? account.cashCents : costCents(o.qty - o.filledQty, o.limitPrice);
    for (const o of journal.orders) if (o.side === 'buy' && !listed.has(o.clientOrderId)) reservedCents += o.maxCostCents ?? account.cashCents;
  }
  const strangers = positions && openOrders && await orNull(neverMembers(db, now, [...positions.filter(p => p.qty !== 0n), ...openOrders.filter(o => !isProtectiveStop(o))].map(o => o.symbol)));
  const unanswered = await orNull(countUnanswered(db, accountId));
  const withoutStop = positions && allOpen && await orNull(namesWithoutStop(desk, accountId, positions, allOpen, clock, quotes));
  return {
    mode: account && account.mode, isSafe: account && isSafe(account), canTrade: account && account.canTrade, clock, cashCents: account && account.cashCents, reservedCents, positions, openOrders, busySymbols, stopSymbols,
    portfolioValueCents: account && positions && quotes && portfolioValue(account, positions, quotes, clock, now), previousCloseValueCents: loss?.closeValueCents ?? null, netFlowsCents: loss?.netFlowsCents ?? null,
    buysStopped, killSwitchOn, approvedBuyIdsToday, withoutStop, unanswered, strangers,
  };
}

const READS = 3;
/**
 * The same for the evening run, which comes once a day: when something could not be read it looks again, twice at most, before
 * a broken line may cost the evening. What is still not known after that is null, and blocks.
 */
export async function readGateStateAgain(desk: Desk, accountId: string): Promise<GateState> {
  let state = await readGateState(desk, accountId);
  for (let k = 1; k < READS && Object.values(state).includes(null); k++) state = await readGateState(desk, accountId);
  return state;
}
/** The kind of account, as an order of this side has to know it. */
export const accountFor = (state: Pick<GateState, 'mode' | 'isSafe'>, side: Side): GateState['mode'] => (side === 'sell' || state.isSafe ? state.mode : null);
export const isSafe = (a: BrokerAccount): boolean => a.noShorting && a.marginMultiplier === ONE;

/** While a name trades, a price older than this is not fresh. */
export const FRESH_MS = 15 * 60_000;
/** While the US market is closed a share's last trade is older: at most from before a long weekend. */
const CLOSED_MS = 4 * 86_400_000;
/** How far the value worked out here may be from the broker's own: half a percent, a quarter of the daily loss limit. */
const VALUE_TOLERANCE_BPS = 50n;

/** Cash and each quantity at its latest price. Null when a quantity, a class or a price is not known, a price is not fresh, or the broker's own figure is too far off. */
export function portfolioValue(account: BrokerAccount, positions: readonly BrokerPosition[], quotes: ReadonlyMap<string, Quote>, clock: BrokerClock | null, now: string): bigint | null {
  let value = account.cashCents;
  for (const p of positions) {
    const quote = quotes.get(p.symbol);
    if (!quote || quote.price <= 0n || p.qty <= 0n || p.assetClass === 'other') return null;
    if (p.assetClass === 'us_equity' && clock === null) return null;
    const age = utcMillis(now) - utcMillis(quote.at);
    if (age < 0 || age > (p.assetClass === 'us_equity' && !clock!.isOpen ? CLOSED_MS : FRESH_MS)) return null;
    value += valueCents(p.qty, quote.price);
  }
  const gap = value - account.equityCents;
  return value > 0n && (gap < 0n ? -gap : gap) * 10_000n <= VALUE_TOLERANCE_BPS * account.equityCents ? value : null;
}
/** What a quantity is worth at a price, to the nearest cent. */
const valueCents = (qty: bigint, price: bigint): bigint => (2n * qty * price + ONE * CENT) / (2n * ONE * CENT);

/** The journal's orders that have not ended and the cash of buys with a live approval and no order yet, leaving out one proposal's own. */
async function ordersInPlay(db: D1Database, accountId: string, except: string | null, now: string): Promise<{ orders: JournalOrder[]; own: string[]; approvedCents: bigint }> {
  const all = await loadOrders(db, `o.account_id = ? AND e.status NOT IN (${ENDED.map(() => '?').join(', ')})`, accountId, ...ENDED);
  const { results } = await db.prepare(`
    SELECT max_cost_cents AS cents, s.since AS at
    FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.account_id = ? AND p.side = 'buy' AND p.id <> ? AND s.status = 'approved'`).bind(accountId, except ?? '').all<{ cents: number | null; at: string }>();
  const approved = results.filter(r => isLive(r.at, now));
  if (approved.some(r => r.cents === null)) throw new Error('an approved buy has no maximum cost');
  const own = all.filter(o => except !== null && o.proposalId === except);
  return { orders: all.filter(o => !own.includes(o)), own: own.map(o => o.clientOrderId), approvedCents: approved.reduce((sum, r) => sum + BigInt(r.cents!), 0n) };
}

/** Alpaca's smallest order by value, from its documentation; the probe confirms both (BRK-050). A coin has a smallest quantity as well. */
export const MIN_ORDER_CENTS = { us_equity: 100n, crypto: 1_000n };
/** The smallest order of a coin at a price. Null when its smallest quantity or the price is not known. */
export function leastOfCoin(asset: Pick<BrokerAsset, 'minQty'> | null, price: bigint | null): bigint | null {
  const byQty = asset?.minQty && price ? costCents(asset.minQty, price) : null;
  return byQty !== null && byQty < MIN_ORDER_CENTS.crypto ? MIN_ORDER_CENTS.crypto : byQty;
}

/**
 * Whether what is held of a coin is only a crumb that no order can take. No wrong price may make a real holding disappear.
 * So three figures must say so: the broker's price, ours, no further apart than a big move, and what was paid for it,
 * which is in the journal and which no price of today can change.
 */
export const isCrumb = (qty: bigint, theirs: bigint | null, ours: bigint | null, paid: bigint | null, least: bigint | null): boolean =>
  theirs !== null && ours !== null && [theirs, ours, paid].every(p => isLeftover(qty, 'crypto', p, least))
  && (theirs > ours ? theirs - ours : ours - theirs) * 10_000n <= BigInt(BIG_MOVE_BPS) * (theirs < ours ? theirs : ours);

/** How old our own quote may be when it says that a holding is a crumb. */
const CRUMB_QUOTE_MS = 60 * 60_000;
/** Our own quote, when it may still say what a coin's holding is worth. */
export function ourPrice(quote: Quote | null, now: string): bigint | null {
  const age = quote ? utcMillis(now) - utcMillis(quote.at) : -1;
  return quote && age >= 0 && age <= CRUMB_QUOTE_MS ? quote.price : null;
}
/**
 * Whether a holding without a stop must get one: every one but a coin's crumb (RSK-030). Ask only when no stop of its own is
 * open: an old stop left beside a crumb could sell what is bought next. It always takes two prices of today, the broker's and
 * ours, whatever was paid. A coin can be quiet for a while, so ours may be up to an hour old; without one it is a holding.
 */
export function needsStop(p: BrokerPosition, by: { quote: Quote | null; now: string; asset: Pick<BrokerAsset, 'minQty'> | null; paid: bigint | null }): boolean {
  if (p.assetClass !== 'crypto') return p.qty > 0n;
  const ours = ourPrice(by.quote, by.now);
  return p.qty > 0n && !isCrumb(p.qty, p.price, ours, by.paid, leastOfCoin(by.asset, ours));
}

/**
 * Whether what the broker shows as open is the sale that Pentad wrote, on the same terms, and covers all of `qty`. Its id
 * alone proves nothing: an order can be changed at the broker.
 */
export const covers = (shown: BrokerOrder | undefined, o: JournalOrder, qty: bigint): boolean => shown !== undefined && isOpen(shown.status) && shown.clientOrderId === o.clientOrderId
  && shown.side === 'sell' && o.side === 'sell' && shown.symbol === o.symbol && shown.type === o.type && shown.limitPrice === o.limitPrice
  && (o.type === 'market' || shown.stopPrice === o.stopPrice) && shown.qty - shown.filledQty >= qty;

async function namesWithoutStop(desk: Desk, accountId: string, positions: readonly BrokerPosition[], open: readonly BrokerOrder[], clock: BrokerClock | null, quotes: ReadonlyMap<string, Quote> | null): Promise<string[]> {
  const mine = await loadOrders(desk.db, 'o.account_id = ?', accountId), names: string[] = [];
  for (const symbol of new Set(mine.filter(o => o.purpose === 'entry').map(o => o.symbol))) {
    // Under another ticker by now, when a stop of this buy went out under it (ticker.ts).
    const buys = new Set(mine.filter(o => o.symbol === symbol && o.purpose === 'entry').map(o => o.id)), its = mine.filter(o => o.symbol === symbol || (o.parentOrderId !== null && buys.has(o.parentOrderId)));
    const left = its.reduce((n, o) => (o.side === 'buy' ? n + o.filledQty : n - o.filledQty), 0n), later = left > 0n ? its.filter(o => o.purpose === 'stop').at(-1)?.symbol : undefined;
    // Bought under that ticker as well, it is looked at there, and once.
    const held = positions.find(p => p.symbol === symbol && p.qty > 0n) ?? (mine.some(o => o.purpose === 'entry' && o.symbol === later) ? undefined : positions.find(p => p.symbol === later && p.qty > 0n));
    const trades = held !== undefined && (held.assetClass === 'crypto' || clock?.isOpen !== false);
    if (its.some(o => o.purpose === 'entry' && o.status === 'partially_filled')) names.push(symbol); // the buy, by its own ticker
    // What the broker shows as open now counts, not what the journal last heard.
    else if (trades) {
      const asset = held.assetClass === 'crypto' ? await desk.broker.asset(symbol) : null, step = held.assetClass === 'crypto' ? asset?.qtyStep : 1n;
      const covered = step && its.some(o => covers(open.find(x => x.clientOrderId === o.clientOrderId), o, held.qty - (held.qty % step)));
      if (!covered && (its.some(o => o.purpose === 'stop' && !ENDED.includes(o.status)) || needsStop(held, { quote: quotes?.get(held.symbol) ?? null, now: desk.now(), asset, paid: its.filter(o => o.purpose === 'entry' && o.filledQty > 0n).at(-1)?.avgFillPrice ?? null }))) names.push(held.symbol);
    }
  }
  return names;
}

async function neverMembers(db: D1Database, now: string, symbols: readonly string[]): Promise<string[]> {
  if (!symbols.length) return [];
  const version = await versionOn(db, londonDate(now));
  if (version === null) throw new Error('there is no universe');
  const known = new Set((await membersOfVersion(db, version, symbols)).map(m => m.symbol));
  return [...new Set(symbols)].filter(s => !known.has(s)).sort();
}

/** Of an outside event `x`: the Owner is asked about it and has not answered. */
export const UNANSWERED = `x.kind IN ('order', 'trade', 'transfer', 'other')
    AND NOT EXISTS (SELECT 1 FROM owner_actions a WHERE a.subject_kind = 'external_event' AND a.subject_id = x.id)`;
const countUnanswered = async (db: D1Database, accountId: string): Promise<number> => (await db.prepare(`
  SELECT COUNT(*) AS n FROM external_events x WHERE x.account_id = ? AND ${UNANSWERED}`).bind(accountId).first<number>('n'))!;

/** Off until it is first turned on. */
export const isSwitchOn = async (db: D1Database, accountId: string): Promise<boolean> =>
  (await db.prepare('SELECT state FROM v_switch_state WHERE account_id = ?').bind(accountId).first<string>('state')) === 'on';

/** RSK-025: from a loss day until the evening run of a later London day has finished, its own loss check included. */
/** Only the newest day of loss is asked about: a run that ended it came after every earlier one too. */
export const readBuysStopped = (db: D1Database, accountId: string | null): D1PreparedStatement => db.prepare(`
    SELECT EXISTS (SELECT 1 FROM loss_days l WHERE l.account_id = ?1 AND l.london_date = (SELECT MAX(london_date) FROM loss_days WHERE account_id = ?1) AND NOT EXISTS (
      SELECT 1 FROM runs r WHERE r.account_id = ?1 AND r.kind = 'daily' AND r.london_date > l.london_date
        AND (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) IN ('complete', 'degraded')
        AND EXISTS (SELECT 1 FROM job_runs j WHERE j.run_id = r.id AND j.step = 'loss_check' AND j.ok = 1))) AS stopped`).bind(accountId);
export const areBuysStopped = async (db: D1Database, accountId: string): Promise<boolean> => (await readBuysStopped(db, accountId).first<number>('stopped')) === 1;

/** The day's new trades: buys confirmed or sent in this London day, and buys whose approval is live. One that was lost and is sent again the next day counts on both. */
export async function buysApprovedToday(db: D1Database, accountId: string, now: string): Promise<string[]> {
  const since = new Date(utcMillis(now) - 26 * 3_600_000).toISOString(); // longer than any London day
  const { results } = await db.prepare(`
    SELECT p.id, e.status, e.created_at AS at, s.status AS now_status FROM proposal_events e JOIN proposals p ON p.id = e.proposal_id JOIN v_proposal_status s ON s.proposal_id = p.id
    WHERE p.account_id = ? AND p.side = 'buy' AND e.status IN ('approved', 'confirmed') AND e.created_at >= ?`)
    .bind(accountId, since).all<{ id: string; status: 'approved' | 'confirmed'; at: string; now_status: string }>();
  const { results: sent } = await db.prepare(`SELECT o.proposal_id AS id, e.created_at AS at FROM order_events e JOIN orders o ON o.id = e.order_id
    WHERE o.account_id = ? AND o.purpose = 'entry' AND e.status = 'created' AND e.created_at >= ?`).bind(accountId, since).all<{ id: string; at: string }>();
  const counts = results.filter(r => (r.status === 'confirmed' ? londonDate(r.at) === londonDate(now) : r.now_status === 'approved' && isLive(r.at, now)));
  return [...new Set([...counts, ...sent.filter(r => londonDate(r.at) === londonDate(now))].map(r => r.id))];
}

/** How late the broker may list something, and so how far back it is read again. */
export const LATE_MS = 3 * 86_400_000;
/** The activities with a day and no time that were listed when Pentad first looked, so what the account started with holds them already. */
export async function listedAtStart(db: D1Database, accountId: string): Promise<Set<string>> {
  const note = await db.prepare('SELECT note FROM job_runs WHERE id = ?').bind(`start-${accountId}`).first<string>('note');
  return new Set(note === null ? [] : JSON.parse(note) as string[]);
}

/**
 * Whether a close's stored value holds money that was paid in or out: the one rule of the daily loss limit and of the line that says how the last
 * day went (APP-263). One with a day and no time is in it when Pentad had seen it by the time the value was written. `seenAt` is null while it hasn't.
 */
export const isInClose = (paid: { at: string; dated: boolean; seenAt: string | null }, close: { at: string; written: string }): boolean =>
  (paid.dated ? paid.seenAt !== null && utcMillis(paid.seenAt) <= utcMillis(close.written) : utcMillis(paid.at) <= utcMillis(close.at));

/** The value at the close the daily loss is measured from, and the money paid in and out since. */
export async function sinceLastClose(desk: Desk, accountId: string, now: string): Promise<{ closeValueCents: bigint; netFlowsCents: bigint }> {
  const { results } = await desk.db.prepare("SELECT taken_at AS at, value_cents AS cents, created_at AS written FROM equity_snapshots WHERE account_id = ? AND reason = 'close' ORDER BY taken_at DESC LIMIT 10")
    .bind(accountId).all<{ at: string; cents: number; written: string }>();
  // Core picks the close. Handing it each row's place instead of its value tells which row it picked.
  const place = previousCloseValue(results.map((r, i) => ({ closedAt: r.at, valueCents: BigInt(i) })), now);
  if (place === null) throw new Error('no US close before today');
  const close = results[Number(place)]!;
  const moved = once(await desk.broker.activities(new Date(utcMillis(close.at) - LATE_MS).toISOString()), a => a.id).filter(a => a.kind === 'deposit' || a.kind === 'withdrawal');
  // Seen at the start, or in a round before the value was taken.
  const seen = new Map((await desk.db.prepare("SELECT id, created_at AS at FROM external_events WHERE account_id = ? AND kind = 'transfer'").bind(accountId).all<{ id: string; at: string }>()).results.map(r => [r.id, r.at]));
  const atStart = moved.some(a => a.dated) ? await listedAtStart(desk.db, accountId) : new Set();
  const inClose = (a: BrokerActivity): boolean => (a.dated === true && atStart.has(a.id)) || isInClose({ at: a.at, dated: a.dated === true, seenAt: seen.get(`${accountId}:activity-${a.id}`) ?? null }, close);
  const flows = moved.filter(a => !inClose(a));
  if (flows.some(a => a.amountCents === null)) throw new Error('a deposit or withdrawal has no amount');
  return { closeValueCents: BigInt(close.cents), netFlowsCents: flows.reduce((sum, a) => sum + a.amountCents!, 0n) };
}
