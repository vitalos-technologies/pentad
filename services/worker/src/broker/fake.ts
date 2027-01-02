// A broker made of recorded prices and a clock that is handed in (BRK-002). The same prices, times and calls always give
// the same fills. It keeps Alpaca's rules as docs/45-broker-spec.md has them, and it can be told to misbehave.
import { ONE } from '@pentad/core/decimal';
import type { AssetClass } from '@pentad/core/indicators';
import { CENT, costCents, isOnPriceStep, singleStep, type PriceSteps } from '@pentad/core/sizing';
import { REPLACED,
  BrokerError, assertSendable, isOpen, orderForm,
  type Broker, type BrokerAccount, type BrokerActivity, type BrokerAsset, type BrokerClock, type BrokerOrder, type BrokerPosition, type OrderRequest,
} from './broker.ts';

export interface FakeMarket {
  /** Each name's recorded prices, oldest first. A price stands until the next one. */
  prices: Readonly<Record<string, readonly { at: string; price: bigint }[]>>;
  assets: readonly BrokerAsset[];
  /** US sessions, oldest first. Shares trade only inside one; coins always trade. */
  sessions: readonly { open: string; close: string }[];
  cashCents: bigint;
  mode?: 'paper' | 'live';
  /** Starts its order and fill ids, which are unique at a real broker. */
  name?: string;
}

/**
 * How the next call of a kind goes wrong.
 * - `refused`: the broker says no.
 * - `lost_request`: no answer, and the broker never got the request.
 * - `lost_answer`: no answer, but the request was carried out.
 * - `late`: the request is carried out only after the next call has been answered, so that call still sees the old state.
 *   A late order gets no answer; a late cancel is told yes.
 * - `rejected`: an order is taken, and by the call after next the broker has rejected it.
 * - `twice`: a list repeats every row.
 */
export type Fault = 'refused' | 'rejected' | 'lost_request' | 'lost_answer' | 'late' | 'twice';

/** A share's price is in whole cents from $1, and in hundredths of a cent below. */
const SHARE_STEPS: PriceSteps = { high: CENT, low: CENT / 100n, threshold: ONE };
/** The least a share order may be worth. */
const MIN_SHARE_CENTS = 100n, MIN_COIN_CENTS = 1_000n;

type Held = BrokerOrder & { assetClass: AssetClass; expiresAt: string | null; triggered: boolean; /** Sum of quantity times price over its fills. */ paid: bigint };

const ms = (utc: string): number => Date.parse(utc);
/** What a fill moves in cash, to the nearest cent. */
const amountCents = (qty: bigint, price: bigint): bigint => (2n * qty * price + ONE * CENT) / (2n * ONE * CENT);

export class FakeBroker implements Broker {
  readonly #market: FakeMarket;
  readonly #now: () => string;
  readonly #orders: Held[] = [];
  readonly #late: { act: () => void; callsToWait: number }[] = [];
  readonly #holdings = new Map<string, bigint>();
  readonly #activities: BrokerActivity[] = [];
  readonly #faults: { call: keyof Broker; fault: Fault }[] = [];
  readonly #fillLimits = new Map<string, bigint>();
  /** A later ticker, and the one the market was made with. */
  readonly #tickers = new Map<string, string>();
  #cash: bigint;
  #settledTo: string;

  constructor(market: FakeMarket, now: () => string) {
    this.#market = market;
    this.#now = now;
    this.#cash = market.cashCents;
    this.#settledTo = now();
  }

  /** The next call of this kind goes wrong in this way. Several are used up in the order they were given. */
  misbehave(call: keyof Broker, fault: Fault): void { this.#faults.push({ call, fault }); }

  /** No more faults: what was asked for and has not happened yet is forgotten. What is already late still comes. */
  behave(): void { this.#faults.length = 0; }

  /** This order fills no further than `qty` until it is told otherwise. */
  fillAtMost(clientOrderId: string, qty: bigint): void { this.#fillLimits.set(clientOrderId, qty); }

  /** Something done to the account that no order explains, or an order made in the broker's own app. `listed: false` leaves it out of the activities, and `day` lists it under that day alone. */
  outside(what: Pick<BrokerActivity, 'kind' | 'symbol' | 'side' | 'qty' | 'price' | 'amountCents'>, listed = true, day: string | null = null): void {
    this.#cash += what.amountCents ?? 0n;
    if (what.symbol !== null && what.qty !== null) this.#holdings.set(what.symbol, (this.#holdings.get(what.symbol) ?? 0n) + (what.side === 'sell' ? -what.qty : what.qty));
    if (listed) this.#activities.push({ ...what, id: `${this.#market.name ?? 'fake'}-outside-${this.#activities.length + 1}`, at: day === null ? this.#now() : `${day}T00:00:00Z`, ...(day === null ? {} : { dated: true }), brokerOrderId: null });
  }

  /** An open order changed in the broker's own app: it ends, and another one with an id of its own takes its place. */
  changeInApp(clientOrderId: string, terms: Partial<Pick<BrokerOrder, 'qty' | 'stopPrice' | 'limitPrice' | 'type'>>): void {
    const old = this.#orders.find(o => o.clientOrderId === clientOrderId && isOpen(o.status))!, n = this.#orders.length + 1;
    this.#orders.push({ ...old, ...terms, brokerOrderId: `${this.#market.name ?? 'fake'}-order-${n}`, clientOrderId: `app-${this.#market.name ?? 'fake'}-${n}`, replaces: old.brokerOrderId });
    Object.assign(old, { status: 'cancelled', reason: REPLACED });
  }

  /** The company changes its ticker: the shares are held under the new one, with the id they had. Open orders stay as they are. */
  newTicker(from: string, to: string): void {
    this.#tickers.set(to, this.#first(from));
    this.#holdings.set(to, this.#holdings.get(from) ?? 0n);
    this.#holdings.delete(from);
  }
  #first(symbol: string): string { return this.#tickers.get(symbol) ?? symbol; }
  #idOf(symbol: string): string { return `id-of-${this.#first(symbol)}`; }
  #assetOf(symbol: string): BrokerAsset | undefined { return this.#market.assets.find(a => a.symbol === this.#first(symbol)); }

  account(): Promise<BrokerAccount> {
    return this.#answer('account', () => {
      const equityCents = this.#positions().reduce((sum, p) => sum + (p.valueCents ?? 0n), this.#cash);
      return { mode: this.#market.mode ?? 'paper', canTrade: true, noShorting: true, marginMultiplier: ONE, cashCents: this.#cash, equityCents, fractions: true };
    });
  }

  positions(): Promise<BrokerPosition[]> { return this.#list('positions', () => this.#positions()); }

  clock(): Promise<BrokerClock> {
    return this.#answer('clock', () => {
      const at = this.#now();
      const opens = this.#market.sessions.find(s => ms(s.open) > ms(at)), closes = this.#market.sessions.find(s => ms(s.close) > ms(at));
      if (!opens || !closes) throw new Error('the fake market has no session after this time');
      return { at, isOpen: this.#inSession(at), nextOpen: opens.open, nextClose: closes.close };
    });
  }

  asset(symbol: string): Promise<BrokerAsset | null> { return this.#answer('asset', () => { const asset = this.#assetOf(symbol); return asset ? { ...asset, symbol } : null; }); }

  async placeOrder(order: OrderRequest): Promise<BrokerOrder> {
    const fault = await this.#begin('placeOrder');
    if (fault === 'late') {
      this.#late.push({ callsToWait: 1, act: () => {
        try { this.#place(order); } catch (error) { if (!(error instanceof BrokerError)) throw error; } // refused, with nobody left to tell
      } });
      throw new BrokerError('no_answer', 'no answer');
    }
    let placed: Held;
    try { placed = this.#place(order); } catch (error) { throw fault === 'lost_answer' ? new BrokerError('no_answer', 'no answer') : error; }
    if (fault === 'lost_answer') throw new BrokerError('no_answer', 'no answer');
    if (fault === 'rejected') this.#late.push({ callsToWait: 1, act: () => { if (isOpen(placed.status)) Object.assign(placed, { status: 'rejected', reason: 'rejected by the broker' }); } });
    return show(placed);
  }

  getOrder(clientOrderId: string): Promise<BrokerOrder | null> {
    return this.#answer('getOrder', () => {
      const order = this.#orders.find(o => o.clientOrderId === clientOrderId);
      return order ? show(order) : null;
    });
  }

  getOrderById(brokerOrderId: string): Promise<BrokerOrder | null> {
    return this.#answer('getOrderById', () => {
      const order = this.#orders.find(o => o.brokerOrderId === brokerOrderId);
      return order ? show(order) : null;
    });
  }

  openOrders(): Promise<BrokerOrder[]> { return this.#list('openOrders', () => this.#orders.filter(o => isOpen(o.status)).map(show)); }

  async cancelOrder(brokerOrderId: string): Promise<void> {
    const fault = await this.#begin('cancelOrder');
    const order = this.#orders.find(o => o.brokerOrderId === brokerOrderId);
    if (!order) throw new BrokerError('refused', 'order not found');
    if (!isOpen(order.status)) throw new BrokerError('refused', `order is already ${order.status}`);
    const cancel = (): void => { if (isOpen(order.status)) order.status = 'cancelled'; };
    if (fault === 'late') this.#late.push({ callsToWait: 1, act: cancel });
    else cancel();
    if (fault === 'lost_answer') throw new BrokerError('no_answer', 'no answer');
  }

  activities(from: string): Promise<BrokerActivity[]> { return this.#list('activities', () => this.#activities.filter(a => (a.dated ? a.at.slice(0, 10) >= from.slice(0, 10) : ms(a.at) >= ms(from))).map(a => ({ ...a }))); }

  /** Brings the books up to now, then applies the faults that are the same for every call. */
  async #begin(call: keyof Broker): Promise<Fault | null> {
    await Promise.resolve(); // as any call over a network does, so two calls at once really overlap
    this.#settle();
    for (const late of this.#late.splice(0)) {
      if (late.callsToWait-- > 0) this.#late.push(late);
      else late.act();
    }
    const i = this.#faults.findIndex(f => f.call === call);
    const fault = i < 0 ? null : this.#faults.splice(i, 1)[0]!.fault;
    if (fault === 'refused') throw new BrokerError('refused', 'the broker said no');
    if (fault === 'lost_request') throw new BrokerError('no_answer', 'no answer');
    return fault;
  }

  /** A read has nothing to carry out, so an answer that is late or lost is simply no answer. */
  async #answer<T>(call: keyof Broker, read: (fault: Fault | null) => T): Promise<T> {
    const fault = await this.#begin(call);
    if (fault === 'late' || fault === 'lost_answer') throw new BrokerError('no_answer', 'no answer');
    return read(fault);
  }

  #list<T>(call: keyof Broker, read: () => T[]): Promise<T[]> {
    return this.#answer(call, fault => (fault === 'twice' ? read().flatMap(row => [row, row]) : read()));
  }

  #price(symbol: string, at: string): bigint | null { return (this.#market.prices[this.#first(symbol)] ?? []).filter(p => ms(p.at) <= ms(at)).at(-1)?.price ?? null; }
  #inSession(at: string): boolean { return this.#market.sessions.some(s => ms(s.open) <= ms(at) && ms(at) < ms(s.close)); }

  #positions(): BrokerPosition[] {
    return [...this.#holdings].filter(([, qty]) => qty !== 0n).map(([symbol, qty]) => {
      const price = this.#price(symbol, this.#now())!; // held, so it was bought at a price
      return { symbol, assetClass: this.#assetOf(symbol)!.assetClass, qty, price, valueCents: amountCents(qty, price), assetId: this.#idOf(symbol) };
    });
  }

  #place(order: OrderRequest): Held {
    assertSendable(order);
    const form = orderForm(order);
    const first = this.#orders.find(o => o.clientOrderId === order.clientOrderId);
    if (first) {
      const same = first.symbol === order.symbol && first.qty === order.qty && first.side === form.side && first.type === form.type
        && first.limitPrice === form.limitPrice && first.stopPrice === form.stopPrice;
      if (!same) throw new BrokerError('refused', 'this client order id belongs to a different order');
      return first;
    }
    const asset = this.#assetOf(order.symbol);
    if (!asset?.tradable || asset.assetClass !== order.assetClass) throw new BrokerError('refused', 'asset is not tradable');
    if (order.qty <= 0n || order.qty < (asset.minQty ?? 0n) || (asset.qtyStep !== null && order.qty % asset.qtyStep !== 0n)) throw new BrokerError('refused', 'invalid quantity');
    const steps = asset.priceStep === null ? SHARE_STEPS : singleStep(asset.priceStep);
    for (const price of [form.limitPrice, form.stopPrice]) if (price !== null && !isOnPriceStep(price, steps)) throw new BrokerError('refused', 'invalid price');
    if (asset.assetClass === 'us_equity' && form.limitPrice !== null && costCents(order.qty, form.limitPrice) < MIN_SHARE_CENTS) throw new BrokerError('refused', 'order value is too small');
    // As Alpaca probably does with a stop as well: a coin's order is worth $10 or more (the probe confirms it, BRK-050).
    const at = form.limitPrice ?? this.#price(order.symbol, this.#now());
    if (asset.assetClass === 'crypto' && at !== null && costCents(order.qty, at) < MIN_COIN_CENTS) throw new BrokerError('refused', 'order value is too small');
    if (!asset.fractionable && order.qty % ONE !== 0n) throw new BrokerError('refused', 'asset is not fractionable');

    const open = this.#orders.filter(o => isOpen(o.status));
    // So a buy that is filled in part and still open cannot have its stop yet.
    if (open.some(o => o.symbol === order.symbol && o.side !== form.side)) throw new BrokerError('refused', 'an order on the other side is open for this name');
    if (form.side === 'buy') {
      const reserved = open.filter(o => o.side === 'buy').reduce((sum, o) => sum + costCents(o.qty - o.filledQty, o.limitPrice!), 0n);
      if (costCents(order.qty, form.limitPrice!) > this.#cash - reserved) throw new BrokerError('refused', 'insufficient buying power');
    } else {
      // A resting stop holds its shares: a second sell of the same shares would be a short sale.
      const spoken = open.filter(o => o.side === 'sell' && o.symbol === order.symbol).reduce((sum, o) => sum + o.qty - o.filledQty, 0n);
      if (order.qty > (this.#holdings.get(order.symbol) ?? 0n) - spoken) throw new BrokerError('refused', 'insufficient quantity available');
    }

    const now = this.#now();
    const session = this.#market.sessions.find(s => ms(s.close) > ms(now));
    if (form.timeInForce === 'day' && !session) throw new Error('the fake market has no session after this time');
    const held: Held = {
      ...form, brokerOrderId: `${this.#market.name ?? 'fake'}-order-${this.#orders.length + 1}`, clientOrderId: order.clientOrderId, symbol: order.symbol, assetClass: order.assetClass,
      qty: order.qty, status: 'accepted', filledQty: 0n, avgFillPrice: null, submittedAt: now, reason: null,
      expiresAt: form.timeInForce === 'day' ? session!.close : null, triggered: false, paid: 0n, assetId: this.#idOf(order.symbol),
    };
    this.#orders.push(held);
    return held;
  }

  /** Plays the recorded prices from the last look until now, in time order. */
  #settle(): void {
    const now = this.#now();
    const marks = [
      this.#settledTo, now, ...this.#market.sessions.flatMap(s => [s.open, s.close]), ...Object.values(this.#market.prices).flatMap(list => list.map(p => p.at)),
    ].filter(at => ms(at) >= ms(this.#settledTo) && ms(at) <= ms(now)).sort((a, b) => ms(a) - ms(b));
    for (const at of marks) for (const order of this.#orders) if (isOpen(order.status)) this.#work(order, at);
    this.#settledTo = now;
  }

  #work(order: Held, at: string): void {
    if (order.expiresAt !== null && ms(at) >= ms(order.expiresAt)) { order.status = 'expired'; return; }
    const price = this.#price(order.symbol, at);
    if (price === null || (order.assetClass === 'us_equity' && !this.#inSession(at))) return;
    if (order.stopPrice !== null && price <= order.stopPrice) order.triggered = true;
    if (order.stopPrice !== null && !order.triggered) return;
    if (order.limitPrice !== null && (order.side === 'buy' ? price > order.limitPrice : price < order.limitPrice)) return;

    const limit = this.#fillLimits.get(order.clientOrderId) ?? order.qty;
    const qty = (limit < order.qty ? limit : order.qty) - order.filledQty;
    if (qty <= 0n) return;
    order.filledQty += qty;
    order.paid += qty * price;
    order.avgFillPrice = order.paid / order.filledQty;
    order.status = order.filledQty === order.qty ? 'filled' : 'partially_filled';
    const amount = order.side === 'buy' ? -amountCents(qty, price) : amountCents(qty, price);
    this.#cash += amount;
    this.#holdings.set(order.symbol, (this.#holdings.get(order.symbol) ?? 0n) + (order.side === 'buy' ? qty : -qty));
    this.#activities.push({
      id: `${this.#market.name ?? 'fake'}-fill-${this.#activities.length + 1}`, kind: 'fill', at, symbol: order.symbol, brokerOrderId: order.brokerOrderId, side: order.side, qty, price, amountCents: amount,
    });
  }
}

/** A copy without the fake's own notes, so a caller cannot change the books. */
const show = (o: Held): BrokerOrder => ({
  brokerOrderId: o.brokerOrderId, clientOrderId: o.clientOrderId, symbol: o.symbol, side: o.side, type: o.type, timeInForce: o.timeInForce, qty: o.qty,
  limitPrice: o.limitPrice, stopPrice: o.stopPrice, status: o.status, filledQty: o.filledQty, avgFillPrice: o.avgFillPrice, submittedAt: o.submittedAt, reason: o.reason, replaces: o.replaces ?? null, assetId: o.assetId ?? null,
});
