// The probe (BRK-050): does with small orders on an empty PAPER account what docs/45-broker-spec.md section 2 says of Alpaca, and writes
// down in words what Alpaca did. Nobody runs it before the Owner's own word. It says no figure of the account, nor its number: the
// report is public (ADR-013). It ends by cancelling its own orders and selling what they bought and nothing else, also when it breaks off.
//
//   PROBE_PAPER_ACCOUNT=yes TRADING_MODE=paper node test/broker/probe.ts run
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { ONE, parseDecimal } from '@pentad/core/decimal';
import { roundPrice, sellQty, singleStep } from '@pentad/core/sizing';
import { AlpacaBroker } from '../../src/broker/alpaca-orders.ts';
import { optionsFor } from '../../src/broker/connect.ts';
import type { Env } from '../../src/env.ts';
import { BrokerError, isOpen, type Broker, type BrokerOrder, type BrokerPosition, type OrderRequest } from '../../src/broker/broker.ts';

export interface Found { what: string; expected: string; found: string; same: boolean | null }
export interface Tools { price: (symbol: string) => Promise<bigint>; wait: (seconds: number) => Promise<void>; id: string; share: string; coin: string; /** The same broker with keys that somebody made up. Never real ones of another kind. */ madeUp: Pick<Broker, 'account'> }
/** Not started: nothing was sent. */
export class NotStarted extends Error {}

const CENTS = 10_000_000n, SHARE_STEP = ONE / 1_000n, DOLLARS = 100n;
class Lost extends Error {}
const isCrumb = (p: BrokerPosition): boolean => p.assetClass === 'crypto' && p.valueCents !== null && p.valueCents < DOLLARS;
const saidNo = (error: unknown): boolean => error instanceof BrokerError && error.kind === 'refused';
const words = (error: unknown): string => (saidNo(error) ? 'turned down' : error instanceof BrokerError ? 'no answer' : 'the probe itself failed');

export async function probe(broker: Broker, { price, wait, id, share, coin, madeUp }: Tools): Promise<Found[]> {
  const [account, held, open, clock] = await Promise.all([broker.account(), broker.positions(), broker.openOrders(), broker.clock()]);
  // One sentence for whatever it is, because the log is public. The runbook has the list. A crumb of its coin may be there from an earlier run.
  if (account.mode !== 'paper' || !account.canTrade || !account.noShorting || account.marginMultiplier !== ONE || open.length || held.some(p => p.symbol !== coin || !isCrumb(p))) throw new NotStarted('the account is not as the probe needs it');
  if (!clock.isOpen) throw new NotStarted('the US market is closed');

  const rows: Found[] = [], made: BrokerOrder[] = [], sent = new Own(broker, wait), before = held.reduce((sum, p) => sum + p.qty, 0n);
  const step = async (what: string, expected: string, run: () => Promise<string>): Promise<void> => {
    let found: string, isKnown = true;
    try { found = await run(); } catch (error) { found = words(error); isKnown = saidNo(error); }
    rows.push({ what, expected, found, same: found === expected });
    // At the first answer that it does not know it tries nothing more, and only cleans up. `other` is a state of an order that has no name here.
    if (!isKnown || /\bother\b/.test(found)) throw new Lost();
  };
  let n = 0;
  type Of<T> = T extends unknown ? Omit<T, 'clientOrderId'> : never;
  const place = async (order: Of<OrderRequest>): Promise<BrokerOrder> => { const o = await sent.place({ ...order, clientOrderId: `probe-${id}-${++n}` }); made.push(o); return o; };
  const over = (o: BrokerOrder): Promise<BrokerOrder> => sent.over(o);
  const cancel = async (o: BrokerOrder): Promise<BrokerOrder> => { await broker.cancelOrder(o.brokerOrderId).catch(() => undefined); return over(o); };
  const qtyOf = async (symbol: string): Promise<bigint> => (await broker.positions()).find(p => p.symbol === symbol)?.qty ?? 0n;
  /** What its own orders bought and have not sold. Never what somebody else holds under the same name. */
  const mine = (symbol: string): Promise<bigint> => sent.left(symbol);
  const form = (o: BrokerOrder): string => `${o.type}, ${o.timeInForce}`;
  /** Whether it takes such an order at all. A taken one is cancelled again. */
  const takes = async (order: Of<OrderRequest>): Promise<string> => { try { await cancel(await place(order)); return 'taken'; } catch (error) { if (saidNo(error)) return 'turned down'; throw error; } };

  try {
    // The adapter believes only a 404 with a number of Alpaca's own; the log line beside this run has the number.
    await step('asking for an order that nobody sent', 'there is none', async () => (await broker.getOrder(`probe-${id}-none`) === null ? 'there is none' : 'an order'));
    await step('made-up keys', 'refused', async () => { try { await madeUp.account(); return 'taken'; } catch (error) { if (saidNo(error)) return 'refused'; throw error; } });
    // ---- shares ----
    const at = await price(share), cent = singleStep(CENTS), qty = (20n * ONE * ONE) / at / SHARE_STEP * SHARE_STEP, limit = roundPrice(at * 101n, cent, 100n), stop = roundPrice(at * 92n, cent, 100n);
    const buy = { symbol: share, assetClass: 'us_equity', purpose: 'entry', qty, limitPrice: limit, maxCostCents: 25n * DOLLARS } as const, sell = { symbol: share, assetClass: 'us_equity', purpose: 'exit' } as const;
    let bought: BrokerOrder | null = null;
    await step('a buy of a part of a share, limit, for the day', 'limit, day; filled', async () => { bought = await place(buy); return `${form(bought)}; ${(await over(bought)).status}`; });
    await step('the same order id sent again', 'the first order, and no second one', async () => {
      const again = await broker.placeOrder({ ...buy, clientOrderId: bought!.clientOrderId });
      return again.brokerOrderId === bought!.brokerOrderId ? 'the first order, and no second one' : 'a second order';
    });
    let guard: BrokerOrder | null = null;
    await step('a stop-loss for a part of a share, for the day', 'stop, day; it rests', async () => { guard = await place({ symbol: share, assetClass: 'us_equity', purpose: 'stop', qty: await mine(share), stopPrice: stop }); return `${form(guard)}; ${isOpen((await broker.getOrder(guard.clientOrderId))!.status) ? 'it rests' : 'it does not rest'}`; });
    await step('a sale while the stop-loss holds the shares', 'turned down', async () => takes({ ...sell, qty: await mine(share) }));
    await step('the stop-loss is cancelled', 'cancelled', async () => (await cancel(guard!)).status);
    await step('a sale of more than is held', 'turned down', async () => takes({ ...sell, qty: await qtyOf(share) * 2n }));
    await step('a sale of the whole holding at the market', 'market, day; filled; nothing is left', async () => { const o = await place({ ...sell, qty: await mine(share) }), end = await over(o); return `${form(o)}; ${end.status}; ${await qtyOf(share) === 0n ? 'nothing is left' : 'something is left'}`; });
    await step('a sale of shares that are not held', 'turned down', async () => (await qtyOf(share) === 0n ? takes({ ...sell, qty }) : 'not tried'));

    // ---- a coin ----
    const asset = await broker.asset(coin), now = await price(coin);
    if (!asset?.qtyStep || !asset.priceStep) throw new Error('the steps of the coin are not known');
    const { qtyStep } = asset, tick = singleStep(asset.priceStep), worth = (cents: bigint, p: bigint): bigint => ((cents * CENTS * ONE) / p / qtyStep) * qtyStep;
    const low = roundPrice(now * 92n, tick, 100n), under = roundPrice(low * 99n, tick, 100n);
    let coinBuy: BrokerOrder | null = null, end: BrokerOrder | null = null;
    await step('a buy of a coin, limit, until cancelled', 'limit, gtc; filled', async () => { coinBuy = await place({ symbol: coin, assetClass: 'crypto', purpose: 'entry', qty: worth(30n * DOLLARS, now), limitPrice: roundPrice(now * 101n, tick, 100n), maxCostCents: 35n * DOLLARS }); end = await over(coinBuy); return `${form(coinBuy)}; ${end.status}`; });
    await step("when the coin's fee leaves the holding", 'at the end of the day', async () => { await wait(10); const has = await qtyOf(coin); return has === before + end!.filledQty ? 'at the end of the day' : 'at once'; });
    const part = async (cents: bigint): Promise<string> => { const q = worth(cents, under) + qtyStep; return takes({ symbol: coin, assetClass: 'crypto', purpose: 'stop', qty: q, stopPrice: low, limitPrice: under }); };
    await step("a coin's stop-limit worth just under $10 at its limit", 'turned down', () => part(990n));
    await step("a coin's stop-limit worth just over $10 at its limit", 'taken', () => part(1_010n));
    const all = async (): Promise<bigint> => sellQty(await mine(coin), 'crypto', qtyStep);
    let rest: BrokerOrder | null = null;
    await step("a coin's stop-limit for the whole holding", 'stop_limit, gtc; it rests', async () => { rest = await place({ symbol: coin, assetClass: 'crypto', purpose: 'stop', qty: await all(), stopPrice: low, limitPrice: under }); return `${form(rest)}; ${isOpen((await broker.getOrder(rest.clientOrderId))!.status) ? 'it rests' : 'it does not rest'}`; });
    await step('a sale of the coin while its stop-limit holds it', 'turned down', async () => takes({ symbol: coin, assetClass: 'crypto', purpose: 'exit', qty: await all() }));
    await step("the coin's stop-limit is cancelled", 'cancelled', async () => (await cancel(rest!)).status);
    await step('a sale of the whole coin holding at the market', 'market, gtc; filled', async () => { const o = await place({ symbol: coin, assetClass: 'crypto', purpose: 'exit', qty: await all() }); return `${form(o)}; ${(await over(o)).status}`; });

    // ---- the books ----
    const own = new Set(made.map(o => o.brokerOrderId)), fills = [...new Map((await broker.activities(clock.at)).map(a => [a.id, a])).values()].filter(a => a.kind === 'fill' && own.has(a.brokerOrderId!));
    await step('every fill is on the list of activities', 'all of them', async () => {
      for (const o of made) { const filled = (await broker.getOrder(o.clientOrderId))!.filledQty; if (fills.filter(f => f.brokerOrderId === o.brokerOrderId).reduce((sum, f) => sum + f.qty!, 0n) !== filled) return 'not all of them yet'; }
      return 'all of them';
    });
    await step('the cash moved by the fills, each rounded to its cent', 'to the cent', async () => {
      const moved = (await broker.account()).cashCents - account.cashCents, sum = fills.reduce((t, f) => t + (f.side === 'buy' ? -1n : 1n) * roundedCents(f.qty!, f.price!), 0n);
      return moved === sum ? 'to the cent' : "not to the cent (a coin's sale pays its fee in dollars)";
    });
    rows.push({ what: 'an order that filled in several pieces', expected: 'seen', found: made.some(o => fills.filter(f => f.brokerOrderId === o.brokerOrderId).length > 1) ? 'seen' : 'did not come up', same: null });
    rows.push({ what: 'an order that a corporate action has replaced', expected: 'open, in a state of its own, and naming no successor', found: 'not tried: it takes a real corporate action', same: null });
  } catch (error) {
    rows.push({ what: 'everything after that', expected: 'tried', found: error instanceof Lost ? 'not tried: the answer before it is not known' : `not tried: ${words(error)}`, same: false });
  } finally {
    rows.push(await cleanUp(broker, id, sent, new Map([[share, 0n], [coin, before]])));
  }
  return rows;
}
const roundedCents = (qty: bigint, at: bigint): bigint => (qty * at + (ONE * CENTS) / 2n) / (ONE * CENTS);

/** Alpaca's highest fee for a coin, taken from what was bought. */
const FEE_BPS = 25n;
type Kind = OrderRequest['assetClass'];
/** The orders that the probe has sent, whether or not it heard of them. */
class Own {
  readonly #broker: Broker;
  readonly #wait: Tools['wait'];
  /** Null until Alpaca has shown it. */
  readonly orders = new Map<string, { symbol: string; assetClass: Kind; order: BrokerOrder | null }>();
  constructor(broker: Broker, wait: Tools['wait']) { this.#broker = broker; this.#wait = wait; }

  async place(order: OrderRequest): Promise<BrokerOrder> {
    const own = { symbol: order.symbol, assetClass: order.assetClass, order: null as BrokerOrder | null };
    this.orders.set(order.clientOrderId, own); // before it is sent: the answer may be lost
    try { own.order = await this.#broker.placeOrder(order); return own.order; } catch (error) { if (saidNo(error)) this.orders.delete(order.clientOrderId); throw error; }
  }
  /** The order when it is over, or as it stands after a minute. */
  async over(o: BrokerOrder): Promise<BrokerOrder> {
    for (let i = 0; i < 30; i++) { const now = await this.#broker.getOrder(o.clientOrderId); if (now && !isOpen(now.status)) return now; await this.#wait(2); }
    return (await this.#broker.getOrder(o.clientOrderId))!;
  }
  /** Every order as Alpaca has it now. One that nobody heard of may still turn up, so it is asked for over a minute. */
  async look(): Promise<void> {
    for (const [id, own] of this.orders) {
      let answered = false;
      for (let i = 0, tries = own.order ? 1 : 30; i < tries; i++) {
        const now = await this.#broker.getOrder(id).then(o => { answered = true; return o; }, () => null);
        if (now) { own.order = now; break; }
        if (i < tries - 1) await this.#wait(2);
      }
      if (!answered) throw new BrokerError('no_answer', 'no answer');
    }
  }
  #known(symbol: string): BrokerOrder[] { return [...this.orders.values()].flatMap(o => (o.symbol === symbol && o.order ? [o.order] : [])); }
  /** By the fills of its own orders. */
  net(symbol: string): bigint { return this.#known(symbol).reduce((sum, o) => (o.side === 'buy' ? sum + o.filledQty : sum - o.filledQty), 0n); }
  /** Of that, what is there to sell. More is held than it bought: some is somebody else's, and a coin's fee may have been taken from the probe's part. */
  async left(symbol: string): Promise<bigint> {
    for (const o of this.#known(symbol)) { const own = this.orders.get(o.clientOrderId)!; own.order = await this.#broker.getOrder(o.clientOrderId) ?? own.order; }
    const net = this.net(symbol), held = (await this.#broker.positions()).find(p => p.symbol === symbol)?.qty ?? 0n;
    if (net <= 0n) return 0n;
    return held <= net ? held : symbol.includes('/') ? net - (net * FEE_BPS) / 10_000n : net;
  }
  /** Nothing, or of a coin less than a dollar's worth at what was paid for it, too much or too little. */
  isCrumb(symbol: string, qty = this.net(symbol)): boolean {
    if (qty === 0n) return true;
    const paid = this.#known(symbol).find(o => o.side === 'buy' && o.avgFillPrice !== null)?.avgFillPrice ?? null;
    return symbol.includes('/') && paid !== null && roundedCents(qty < 0n ? -qty : qty, paid) < DOLLARS;
  }
}

/**
 * Its own orders are cancelled and what they bought is sold. Nothing else is touched. At the end the account is held against what it held
 * `before`: by its own orders alone nobody would see that Alpaca carried out what it should have refused.
 */
async function cleanUp(broker: Broker, id: string, sent: Own, before: ReadonlyMap<string, bigint>): Promise<Found> {
  const symbols = (): Map<string, Kind> => new Map([...sent.orders.values()].map(o => [o.symbol, o.assetClass]));
  /** All that carry its ids: should Alpaca make two orders of one id, `sent` knows only one of them. */
  const open = async (): Promise<BrokerOrder[]> => (await broker.openOrders()).filter(o => o.clientOrderId.startsWith(`probe-${id}-`));
  let isRead = false, isOther = false;
  for (let round = 0; round < 3; round++) {
    try {
      await sent.look();
      for (const { order } of [...sent.orders.values()]) if (order && isOpen(order.status)) { await broker.cancelOrder(order.brokerOrderId).catch(() => undefined); await sent.over(order); }
      for (const o of await open()) await broker.cancelOrder(o.brokerOrderId).catch(() => undefined);
      await sent.look();
      for (const [symbol, assetClass] of symbols()) {
        const step = assetClass === 'crypto' ? (await broker.asset(symbol))?.qtyStep : 1n, qty = step ? sellQty(await sent.left(symbol), assetClass, step) : 0n;
        if (qty > 0n && !sent.isCrumb(symbol)) await sent.over(await sent.place({ symbol, assetClass, purpose: 'exit', qty, clientOrderId: `probe-${id}-clean-${symbol.replace('/', '')}-${round}` }));
      }
      await sent.look();
      const held = new Map((await broker.positions()).map(p => [p.symbol, p.qty]));
      isOther = (await open()).length > 0 || [...before].some(([symbol, qty]) => !sent.isCrumb(symbol, (held.get(symbol) ?? 0n) - qty));
      isRead = true;
    } catch { isRead = false; /* tried again, and what is left is said below */ }
  }
  const all = [...sent.orders.values()], held = [...symbols().keys()].filter(s => sent.net(s) > 0n), expected = 'no order of its own is open, nothing of its own is held';
  const wrong = [
    !isRead && 'IT COULD NOT BE READ', all.some(o => o.order === null) && 'AN ORDER WAS SENT AND NEVER TURNED UP', all.some(o => o.order && isOpen(o.order.status)) && 'AN ORDER IS STILL OPEN', held.some(s => !sent.isCrumb(s)) && 'SOMETHING IS STILL HELD', isOther && 'THE ACCOUNT IS NOT AS IT WAS BEFORE',
  ].filter(Boolean);
  const found = wrong.length ? `${wrong.join(', ')}: look in the account` : held.length ? `${expected} but a coin's crumb` : expected;
  return { what: 'the account after the probe', expected, found, same: wrong.length === 0 };
}

export const report = (rows: readonly Found[], day: string): string => `# What Alpaca did with each kind of order (BRK-050)

Written by \`services/worker/test/broker/probe.ts\` on the paper account, ${day}. It holds no figure of the account.

| Case | Expected (\`docs/45-broker-spec.md\`) | Alpaca | |
| --- | --- | --- | --- |
${rows.map(r => `| ${r.what} | ${r.expected} | ${r.found} | ${r.same === null ? '' : r.same ? 'as expected' : '**differs**'} |`).join('\n')}
`;

/** Whether the lock in the Worker is open: with settings that would do, it hands out a connection. */
export const isConnected = (): boolean => optionsFor({ BROKER: 'alpaca', DATA_SOURCE: 'live', TRADING_MODE: 'paper', ALPACA_KEY_ID: 'x', ALPACA_SECRET_KEY: 'x' } as Env) !== null;
/** Why it may not start, or null. */
export function mayNot(env: Record<string, string | undefined>, word: string | undefined, isConnected: boolean): string | null {
  if (word !== 'run') return 'usage: probe.ts run';
  // Beside it Pentad would trade in the same account, and each would take the other's orders for a stranger's.
  if (isConnected) return 'not started: Pentad itself is connected to Alpaca';
  if (env.TRADING_MODE !== 'paper') return 'not started: TRADING_MODE is not paper';
  if (env.PROBE_PAPER_ACCOUNT !== 'yes') return 'not started: the Owner has to say so first, and then PROBE_PAPER_ACCOUNT is yes';
  if (!env.ALPACA_KEY_ID || !env.ALPACA_SECRET_KEY) return 'waiting: the Alpaca paper keys are not set, so the probe has not been done';
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const stop = (why: string): never => { console.error(why); process.exit(1); };
  const why = mayNot(process.env, process.argv[2], isConnected());
  if (why) stop(why);
  const keyId = process.env.ALPACA_KEY_ID!, secretKey = process.env.ALPACA_SECRET_KEY!;
  const price = async (symbol: string): Promise<bigint> => {
    const coin = symbol.includes('/'), at = `https://data.alpaca.markets/${coin ? 'v1beta3/crypto/us/latest/trades' : 'v2/stocks/trades/latest'}?symbols=${encodeURIComponent(symbol)}${coin ? '' : '&feed=iex'}`;
    const res = await fetch(at, { redirect: 'manual', headers: { 'APCA-API-KEY-ID': keyId, 'APCA-API-SECRET-KEY': secretKey } });
    if (!res.ok) throw new Error('no price');
    return parseDecimal(String((await res.json<{ trades: Record<string, { p: number }> }>()).trades[symbol]!.p), 'round');
  };
  const now = new Date();
  try {
    const rows = await probe(new AlpacaBroker({ setting: 'alpaca', mode: 'paper', keyId, secretKey }), { price, wait: s => new Promise(done => { setTimeout(done, s * 1_000); }), id: String(now.getTime()), share: 'SPY', coin: 'BTC/USD', madeUp: new AlpacaBroker({ setting: 'alpaca', mode: 'paper', keyId: 'made-up', secretKey: 'made-up' }) });
    writeFileSync(path.join(import.meta.dirname, '../../../../docs/reports/broker-probe.md'), report(rows, now.toISOString().slice(0, 10)));
    for (const r of rows) console.log(`${r.same === null ? '    ' : r.same ? 'ok  ' : 'DIFF'} ${r.what}: ${r.found}`);
    if (rows.some(r => r.same === false)) stop('Alpaca differs from the spec in some cases: correct docs/45-broker-spec.md, and the code where it relies on them');
  } catch (error) { stop(error instanceof NotStarted ? `not started: ${error.message}` : 'broke off'); }
}
