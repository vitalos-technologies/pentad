// Reading Alpaca as Pentad's broker (docs/45-broker-spec.md). Paper only: live needs Phase 10 and is refused here (ADR-006).
// This class has no way to place or cancel an order: everything it sends is a GET. Orders are in alpaca-orders.ts.
import { parseDecimal } from '@pentad/core/decimal';
import type { AssetClass } from '@pentad/core/indicators';
import { CENT } from '@pentad/core/sizing';
import { logWarning } from '../log.ts';
import { isObject, list, object, time } from '../providers/check.ts';
import {
  BrokerError, REPLACED, type ActivityKind, type Broker, type BrokerAccount, type BrokerActivity, type BrokerAsset, type BrokerClock, type BrokerOrder, type BrokerPosition, type OrderStatus,
} from './broker.ts';

const PAPER_HOST = 'https://paper-api.alpaca.markets';
const TIMEOUT_MS = 10_000;
const ORDERS_PAGE = 500, ACTIVITIES_PAGE = 100, MAX_PAGES = 20;

/** Where a request goes and with what. Made only for paper, and only with both keys. */
export type Connection = Required<Omit<AlpacaOptions, 'mode'>>;
export function connection({ setting, mode, keyId, secretKey, timeoutMs = TIMEOUT_MS, transport = request => fetch(request) }: AlpacaOptions): Connection {
  if (mode !== 'paper') throw new BrokerError('refused', 'live trading is locked');
  if (!keyId || !secretKey) throw new BrokerError('refused', 'the Alpaca keys are not set');
  return { setting, keyId, secretKey, timeoutMs, transport };
}
export interface AlpacaOptions { /** BROKER, as it is set. */ setting: 'fake' | 'alpaca'; mode: 'paper' | 'live'; keyId: string; secretKey: string; timeoutMs?: number; transport?: (request: Request) => Promise<Response> }

/** What a refusal can say of the account itself (connect.ts). */
export const NOT_PAPER = 'this is not a paper account', KEYS_REFUSED = 'the keys were refused';

export const silent = (what: string): BrokerError => new BrokerError('no_answer', what);
const string = (v: unknown): string => { if (typeof v !== 'string' || v === '') throw new Error('not text'); return v; };
/** Exact: Alpaca writes every amount as text, and one with more than nine decimals is rounded to the nearest. */
const units = (v: unknown): bigint => parseDecimal(typeof v === 'number' ? String(v) : string(v), 'round');
const unitsOrNull = (v: unknown): bigint | null => (v === null || v === undefined || v === '' ? null : units(v));
const cents = (v: unknown): bigint => { const u = units(v), half = CENT / 2n; return u < 0n ? -((-u + half) / CENT) : (u + half) / CENT; };
const sideOf = (v: unknown): 'buy' | 'sell' => { const s = string(v); if (s === 'buy') return 'buy'; if (s.startsWith('sell')) return 'sell'; throw new Error('not a side'); };
const idOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const classOf = (v: unknown): AssetClass | 'other' => (v === 'us_equity' || v === 'crypto' ? v : 'other');
const oneOf = <T extends string>(v: unknown, known: readonly T[]): T | 'other' => known.find(k => k === v) ?? 'other';

/** The one place where Alpaca's name for a coin becomes Pentad's: "BTCUSD" and "BTC/USD" are both "BTC/USD". A pair it cannot split is an error. */
export function symbolOf(v: unknown, isCoin: boolean): string {
  const symbol = string(v);
  if (!isCoin || symbol.includes('/')) return symbol;
  const pair = /^([A-Z0-9]+?)(USDT|USDC|USD|BTC)$/.exec(symbol);
  if (!pair) throw new Error('a coin pair with no known second half');
  return `${pair[1]!}/${pair[2]!}`;
}

/** What Alpaca calls an order's state. One that is being cancelled or replaced is still open, and so is anything not listed here. */
function statusOf(v: unknown, filled: bigint): OrderStatus {
  switch (string(v)) {
    case 'filled': return 'filled';
    case 'canceled': return 'cancelled';
    case 'expired': return 'expired';
    case 'rejected': return 'rejected';
    case 'new': case 'accepted': case 'pending_new': case 'partially_filled': case 'pending_cancel': case 'accepted_for_bidding': case 'held': return filled > 0n ? 'partially_filled' : 'accepted';
    default: return 'other';
  }
}

const KINDS: Record<string, ActivityKind> = { FILL: 'fill', CSD: 'deposit', CSW: 'withdrawal', CFEE: 'fee', FEE: 'fee', PTC: 'fee', DIVFEE: 'fee', SPLIT: 'split', SSP: 'split' };
/** Cash moved between accounts comes and goes under the same code, so its sign tells which it is. */
const kindOf = (code: string, amount: bigint | null): ActivityKind =>
  code === 'JNLC' || code === 'CSR' ? ((amount ?? 0n) < 0n ? 'withdrawal' : 'deposit') : (KINDS[code] ?? (code.startsWith('DIV') ? 'dividend' : 'other'));

/** What a broker answers, without what it does. */
export type BrokerReads = Omit<Broker, 'placeOrder' | 'cancelOrder'>;

/** Before an id goes into an address: an empty one, or one of dots, would make it the address of all orders. */
export function assertId(brokerOrderId: string): void {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(brokerOrderId)) throw new BrokerError('refused', 'this is no order id of Alpaca');
}
function mayTrade(a: Record<string, unknown>): boolean {
  // The host takes paper keys only. The number is a second witness: Alpaca's paper accounts start with PA.
  if (!string(a.account_number).startsWith('PA')) throw new BrokerError('refused', NOT_PAPER);
  return a.status === 'ACTIVE' && a.trading_blocked === false && a.account_blocked === false && a.trade_suspended_by_user === false;
}

export class AlpacaReads implements BrokerReads {
  readonly #to: Connection;
  constructor(options: AlpacaOptions) { this.#to = connection(options); }

  async account(): Promise<BrokerAccount> {
    const [account, settings] = await Promise.all([this.#read('/v2/account'), this.#read('/v2/account/configurations')]);
    return read(() => {
      const a = object(account), s = object(settings);
      return {
        mode: 'paper', canTrade: mayTrade(a),
        noShorting: s.no_shorting === true, marginMultiplier: units(a.multiplier), cashCents: cents(a.cash), equityCents: cents(a.equity), fractions: typeof s.fractional_trading === 'boolean' ? s.fractional_trading : null,
      };
    });
  }

  /** Whether the paper account is blocked, and nothing else: what a sale has to know. How it is set for buying is a question of its own, which may go unanswered. */
  async isBlocked(): Promise<boolean> {
    const account = await this.#read('/v2/account');
    return read(() => !mayTrade(object(account)));
  }

  async positions(): Promise<BrokerPosition[]> {
    const rows = await this.#read('/v2/positions');
    return read(() => list(rows).map(object).map(p => {
      const assetClass = classOf(p.asset_class), qty = units(p.qty), size = qty < 0n ? -qty : qty, short = p.side === 'short';
      return { symbol: symbolOf(p.symbol, assetClass === 'crypto'), assetClass, qty: short ? -size : qty, price: unitsOrNull(p.current_price), valueCents: p.market_value === null || p.market_value === undefined ? null : cents(p.market_value), assetId: idOrNull(p.asset_id) };
    }));
  }

  async clock(): Promise<BrokerClock> {
    const clock = await this.#read('/v2/clock');
    return read(() => {
      const c = object(clock);
      if (typeof c.is_open !== 'boolean') throw new Error('not a clock');
      return { at: moment(c.timestamp), isOpen: c.is_open, nextOpen: moment(c.next_open), nextClose: moment(c.next_close) };
    });
  }

  async asset(symbol: string): Promise<BrokerAsset | null> {
    const { status, body } = await this.#get(`/v2/assets/${encodeURIComponent(symbol)}`, 'asset');
    if (status === 404) return null;
    if (status !== 200) throw silent(`the asset could not be read (${status})`);
    return read(() => {
      const a = object(body), assetClass = classOf(a.class), coin = assetClass === 'crypto';
      if (symbolOf(a.symbol, coin) !== symbol) throw new Error('another asset');
      return {
        symbol, assetClass, tradable: a.tradable === true && a.status === 'active', fractionable: coin || a.fractionable === true,
        qtyStep: coin ? unitsOrNull(a.min_trade_increment) : null, priceStep: coin ? unitsOrNull(a.price_increment) : null, minQty: coin ? unitsOrNull(a.min_order_size) : null,
      };
    });
  }

  getOrder(clientOrderId: string): Promise<BrokerOrder | null> {
    return this.#order(`/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(clientOrderId)}`, o => o.clientOrderId === clientOrderId);
  }
  async getOrderById(brokerOrderId: string): Promise<BrokerOrder | null> { assertId(brokerOrderId); return this.#order(`/v2/orders/${encodeURIComponent(brokerOrderId)}`, o => o.brokerOrderId === brokerOrderId); }
  async #order(path: string, isIt: (o: BrokerOrder) => boolean): Promise<BrokerOrder | null> {
    const { status, body } = await this.#get(path, 'order');
    if (status === 404) return null;
    if (status !== 200) throw silent(`the order could not be read (${status})`);
    return read(() => { const order = orderOf(body); if (!isIt(order)) throw new Error('another order'); return order; });
  }

  async openOrders(): Promise<BrokerOrder[]> {
    const rows = await this.#read(`/v2/orders?status=open&limit=${ORDERS_PAGE}&direction=asc`);
    return read(() => {
      if (list(rows).length >= ORDERS_PAGE) throw new Error('more open orders than one page holds');
      return list(rows).map(orderOf);
    });
  }

  async activities(from: string): Promise<BrokerActivity[]> {
    // Alpaca answers what came after a time, and gives some rows a date only. So it is asked from a second before that day began, and what is older than wanted is left out here.
    const day = from.slice(0, 10), after = new Date(Date.parse(day) - 1000).toISOString().replace('.000Z', 'Z');
    const all: BrokerActivity[] = [];
    let token = '';
    for (let page = 0; page < MAX_PAGES; page++) {
      const rows = await this.#read(`/v2/account/activities?after=${encodeURIComponent(after)}&direction=asc&page_size=${ACTIVITIES_PAGE}${token ? `&page_token=${encodeURIComponent(token)}` : ''}`);
      const found = read(() => list(rows).map(activityOf));
      all.push(...found.filter((_, i) => object(list(rows)[i]).status !== 'canceled')); // a dividend or a fee that was taken back moved nothing
      if (found.length < ACTIVITIES_PAGE) return all.filter(a => (a.dated ? a.at.slice(0, 10) >= day : Date.parse(a.at) >= Date.parse(from)));
      token = found.at(-1)!.id;
    }
    throw silent('more activities than can be read at once');
  }

  async #read(path: string): Promise<unknown> {
    const { status, body } = await this.#get(path, path.split('?')[0]!.split('/').at(-1)!);
    if (status === 401 || status === 403) throw new BrokerError('refused', KEYS_REFUSED);
    if (status !== 200) throw silent(`no answer to a read (${status})`);
    return body;
  }

  #get(path: string, name: string): Promise<Answer> { return exchange(this.#to, 'GET', path, name); }
}

export interface Answer { status: number; body: unknown }
/** One request, never repeated here. A time-out, a redirect, a busy or a broken broker is no answer. `name` is what the log says. */
export async function exchange(to: Connection, method: 'GET' | 'POST' | 'DELETE', path: string, name: string, json?: object): Promise<Answer> {
  // Held here and not by who made this broker: the same key is there for prices while BROKER is still fake.
  if (to.setting !== 'alpaca') throw new BrokerError('refused', 'no broker is connected');
  const request = new Request(PAPER_HOST + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(to.timeoutMs), ...(json ? { body: JSON.stringify(json) } : {}),
    headers: { accept: 'application/json', 'APCA-API-KEY-ID': to.keyId, 'APCA-API-SECRET-KEY': to.secretKey, ...(json ? { 'content-type': 'application/json' } : {}) },
  });
  let status = 0, body: unknown = null;
  try {
    const response = await to.transport(request);
    status = response.status;
    const text = await response.text();
    body = text === '' ? null : JSON.parse(text);
  } catch {
    // Nothing of the error is kept: it can hold the address or a part of the answer.
    if (status < 400 || status >= 500) status = 0;
  }
  if (status < 200 || status >= 300) logWarning('alpaca', { part: name, answer: status, code: codeOf(body) });
  // "There is none" is believed only from Alpaca itself, in its own form: a gateway or a wrong path says 404 as well.
  if (status === 404 && !String(codeOf(body)).startsWith('404')) throw silent('a 404 that is not of Alpaca');
  if (status === 0 || status === 408 || status === 429 || status >= 500 || (status >= 300 && status < 400)) throw silent(`no answer (${status})`);
  return { status, body };
}

const moment = (v: unknown): string => time(typeof v === 'string' ? v.replace(/(\.\d{3})\d+/, '$1') : v);
/** Alpaca's own number for what is wrong. Its sentence can quote the account, so it is not kept. */
export const codeOf = (body: unknown): number | undefined => (isObject(body) && typeof body.code === 'number' ? body.code : undefined);
/** An answer that does not look as it should is no answer: what it said about an order may still be true. */
export function read<T>(parse: () => T): T {
  try { return parse(); } catch (error) { throw error instanceof BrokerError ? error : silent('the answer could not be read'); }
}

export function orderOf(v: unknown): BrokerOrder {
  const o = object(v), filledQty = units(o.filled_qty);
  // Changed at Alpaca: this order has ended, and the one that took its place has an id of its own. Alpaca writes `replaced` after a
  // corporate action as well, and then no other order is named: that one stays open here, in a state of its own.
  const gone = o.status === 'replaced' && typeof o.replaced_by === 'string' && o.replaced_by !== '';
  const qty = unitsOrNull(o.qty), limitPrice = unitsOrNull(o.limit_price), stopPrice = unitsOrNull(o.stop_price), avgFillPrice = unitsOrNull(o.filled_avg_price), type = string(o.type);
  if ((qty === null && unitsOrNull(o.notional) === null) || (type.endsWith('limit') && limitPrice === null) || (/^stop(_limit)?$/.test(type) && stopPrice === null)
    || (o.status === 'filled' && filledQty <= 0n) || (filledQty > 0n && avgFillPrice === null)) throw new Error('an order without what it must have');
  return {
    brokerOrderId: string(o.id), clientOrderId: string(o.client_order_id), symbol: symbolOf(o.symbol, o.asset_class === 'crypto'), side: sideOf(o.side),
    type: oneOf(o.type, ['limit', 'market', 'stop', 'stop_limit']), timeInForce: oneOf(o.time_in_force, ['day', 'gtc']), limitPrice, stopPrice,
    qty: qty ?? filledQty, // an order made elsewhere for an amount of money has no quantity until it fills
    status: gone ? 'cancelled' : statusOf(o.status, filledQty), filledQty, avgFillPrice, submittedAt: moment(o.submitted_at ?? o.created_at), reason: gone ? REPLACED : null, replaces: idOrNull(o.replaces), assetId: idOrNull(o.asset_id),
  };
}

function activityOf(v: unknown): BrokerActivity {
  const a = object(v), code = string(a.activity_type), isFill = code === 'FILL', amountCents = a.net_amount === undefined || a.net_amount === null ? null : cents(a.net_amount);
  const symbol = typeof a.symbol === 'string' && a.symbol !== '' ? a.symbol : null, qty = unitsOrNull(a.qty);
  const time = isFill ? a.transaction_time : a.created_at ?? null;
  return {
    id: string(a.id), kind: kindOf(code, amountCents), at: moment(time ?? `${string(a.date)}T00:00:00Z`), ...(time === null ? { dated: true } : {}),
    symbol: symbol === null ? null : symbolOf(symbol, code === 'CFEE' || (isFill && /^[A-Z0-9]+USD[TC]?$/.test(symbol))),
    brokerOrderId: isFill ? string(a.order_id) : null, side: isFill ? sideOf(a.side) : null,
    qty: kindOf(code, amountCents) === 'dividend' ? null : qty, // a dividend's quantity is what it was paid on, not a change
    price: isFill ? units(a.price) : null, amountCents,
  };
}
