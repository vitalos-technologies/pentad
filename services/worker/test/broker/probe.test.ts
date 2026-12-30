// The probe itself, on the fake broker (BRK-050): it may only start on an empty paper account, says no figure, and leaves nothing behind.
import { expect, test, vi } from 'vitest';
import { BrokerError, type BrokerOrder, type OrderRequest } from '../../src/broker/broker.ts';
import type { FakeBroker } from '../../src/broker/fake.ts';
import { at, d } from './market.ts';
import { NotStarted, isConnected, mayNot, probe, report, type Found, type Tools } from './probe.ts';

const OPEN = '2026-12-29T15:00:00Z', PRICES: Record<string, bigint> = { NOVA: d('412.6'), 'COIN/USD': d('200') };
const start = (now = OPEN, over: Parameters<typeof at>[1] = {}): { broker: FakeBroker; clock: { now: string }; run: (id?: string) => Promise<Found[]> } => {
  const { broker, clock } = at(now, over);
  const tools: Omit<Tools, 'id'> = { price: async s => PRICES[s]!, wait: async s => { clock.now = new Date(Date.parse(clock.now) + s * 1_000).toISOString(); }, share: 'NOVA', coin: 'COIN/USD', madeUp: { account: () => Promise.reject(new BrokerError('refused', 'x')) } };
  return { broker, clock, run: (id = 't') => probe(broker, { ...tools, id }) };
};
const empty = async (b: FakeBroker): Promise<void> => { expect([await b.openOrders(), await b.positions()]).toEqual([[], []]); };

test('every case of the spec, and the account is as empty as before', async () => {
  const { broker, run } = start(), rows = await run();
  expect(rows.filter(r => r.same === false)).toEqual([]);
  expect(rows.map(r => r.what)).toEqual(expect.arrayContaining(['the same order id sent again', 'a sale while the stop-loss holds the shares', "a coin's stop-limit worth just under $10 at its limit", "when the coin's fee leaves the holding", 'the account after the probe']));
  expect(rows.length).toBeGreaterThan(18);
  await empty(broker);
});

test('the report and every row hold no figure of the account, no quantity, price or id', async () => {
  const text = report(await start().run(), '2026-12-29');
  expect(text.replace('2026-12-29', '').replace(/\$10/g, '').replace(/BRK-050|45-broker-spec/g, '')).not.toMatch(/\d/);
});

test('it does not start on a live account, a blocked one, one that may sell short or borrow, one that holds anything or has an order open, and says of all these the same; nor while the market is closed', async () => {
  const like = async (b: FakeBroker, over: object): Promise<void> => { const account = await b.account(); b.account = () => Promise.resolve({ ...account, ...over }); };
  const live = start(OPEN, { mode: 'live' }), blocked = start(), shorts = start(), borrows = start(), holds = start(), waits = start(), closed = start('2026-12-29T22:00:00Z');
  await like(blocked.broker, { canTrade: false }); await like(shorts.broker, { noShorting: false }); await like(borrows.broker, { marginMultiplier: d('2') });
  holds.broker.outside({ kind: 'other', symbol: 'WHOL', side: null, qty: d('1'), price: null, amountCents: null });
  await waits.broker.placeOrder({ clientOrderId: 'mine', symbol: 'NOVA', assetClass: 'us_equity', purpose: 'entry', qty: d('1'), limitPrice: d('1'), maxCostCents: 100n });
  for (const [what, s] of Object.entries({ live, blocked, shorts, borrows, holds, waits, closed })) {
    const sent = vi.spyOn(s.broker, 'placeOrder'), cancelled = vi.spyOn(s.broker, 'cancelOrder'), no = await s.run().catch((e: unknown) => e);
    expect(no, what).toBeInstanceOf(NotStarted);
    expect((no as Error).message, what).toBe(what === 'closed' ? 'the US market is closed' : 'the account is not as the probe needs it');
    expect([sent.mock.calls, cancelled.mock.calls], what).toEqual([[], []]);
  }
});

test('an order whose answer was lost and that turns up a while later is found by its id, cancelled or sold, whichever it was', async () => {
  for (const nth of [1, 8]) { // the buy of the share, and that of the coin
    const { broker, clock, run } = start(), place = broker.placeOrder.bind(broker), get = broker.getOrder.bind(broker);
    let n = 0, comesAt = Infinity, lost: OrderRequest | null = null;
    broker.placeOrder = o => { if (++n !== nth) return place(o); lost = o; comesAt = Date.parse(clock.now) + 45_000; return Promise.reject(new BrokerError('no_answer', 'x')); };
    broker.getOrder = async id => { if (lost && Date.parse(clock.now) >= comesAt) { const o = lost; lost = null; await place(o); } return get(id); };
    const rows = await run();
    expect([lost, rows.at(-1)], String(nth)).toMatchObject([null, { what: 'the account after the probe', same: true }]);
    await empty(broker);
  }
});

test('one that never turns up is said, and so is an account that cannot be read at the end', async () => {
  const a = start();
  a.broker.misbehave('placeOrder', 'lost_request');
  expect((await a.run()).at(-1)).toMatchObject({ same: false, found: 'AN ORDER WAS SENT AND NEVER TURNED UP: look in the account' });
  const b = start(), place = b.broker.placeOrder.bind(b.broker);
  b.broker.placeOrder = async o => { await place(o); b.broker.getOrder = () => Promise.reject(new BrokerError('no_answer', 'x')); throw new BrokerError('no_answer', 'x'); };
  const last = (await b.run()).at(-1)!;
  expect(last.same).toBe(false);
  expect(last.found).toMatch(/^IT COULD NOT BE READ/);
});

test('what somebody else buys under the same names while it runs is never sold, and an order of theirs is never cancelled; the last line says that the account is another', async () => {
  for (const nth of [1, 2, 4, 5, 7]) {
    const { broker, run } = start(), place = broker.placeOrder.bind(broker);
    let n = 0;
    broker.placeOrder = async o => {
      const done = await place(o);
      if (++n === nth) {
        broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'buy', qty: d('5'), price: d('412.6'), amountCents: -206_300n });
        broker.outside({ kind: 'fill', symbol: 'COIN/USD', side: 'buy', qty: d('3'), price: d('200'), amountCents: -60_000n });
        await place({ clientOrderId: 'theirs', symbol: 'WHOL', assetClass: 'us_equity', purpose: 'entry', qty: d('1'), limitPrice: d('9'), maxCostCents: 1_000n });
      }
      return done;
    };
    const rows = await run(), held = new Map((await broker.positions()).map(p => [p.symbol, p.qty]));
    expect(held.get('NOVA'), String(nth)).toBe(d('5'));
    expect(held.get('COIN/USD')! >= d('3') && held.get('COIN/USD')! < d('3.001'), String(nth)).toBe(true); // theirs, and at most the crumb that is kept back for a fee
    expect((await broker.openOrders()).map(o => o.clientOrderId), String(nth)).toEqual(['theirs']);
    expect(rows.at(-1), String(nth)).toMatchObject({ same: false, found: 'THE ACCOUNT IS NOT AS IT WAS BEFORE: look in the account' });
  }
});

test('when Alpaca carries out what it should refuse, the last line says so: a sale of what is not held, and a second order of one id', async () => {
  const unlisted = (b: FakeBroker, qty: bigint): void => { b.outside({ kind: 'other', symbol: 'NOVA', side: null, qty, price: null, amountCents: null }, false); };
  const isOther = { same: false, found: 'THE ACCOUNT IS NOT AS IT WAS BEFORE: look in the account' };

  const short = start(), place = short.broker.placeOrder.bind(short.broker), get = short.broker.getOrder.bind(short.broker), sold = new Map<string, BrokerOrder>();
  short.broker.getOrder = async id => sold.get(id) ?? get(id);
  short.broker.placeOrder = o => place(o).catch((error: unknown) => {
    if (o.purpose !== 'exit' || o.symbol !== 'NOVA') throw error;
    unlisted(short.broker, -o.qty); // filled, whether or not there was anything to sell
    const filled: BrokerOrder = { brokerOrderId: `s-${o.clientOrderId}`, clientOrderId: o.clientOrderId, symbol: o.symbol, side: 'sell', type: 'market', timeInForce: 'day', limitPrice: null, stopPrice: null, qty: o.qty, status: 'filled', filledQty: o.qty, avgFillPrice: d('412.6'), submittedAt: OPEN, reason: null };
    sold.set(o.clientOrderId, filled);
    return filled;
  });
  expect((await short.run()).at(-1)).toMatchObject(isOther);

  const twice = start(), first = twice.broker.placeOrder.bind(twice.broker), seen = new Set<string>();
  twice.broker.placeOrder = async o => { if (seen.has(o.clientOrderId)) unlisted(twice.broker, o.qty); seen.add(o.clientOrderId); return first(o); };
  expect((await twice.run()).at(-1)).toMatchObject(isOther);
});

test('at the first answer it does not know it tries nothing more, says so, and cleans up', async () => {
  for (const nth of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const { broker, run } = start(), place = broker.placeOrder.bind(broker);
    let n = 0;
    let after = 0;
    broker.placeOrder = async o => { if (n >= nth && !o.clientOrderId.includes('-clean-')) after++; const done = await place(o); if (++n === nth) throw new BrokerError('no_answer', 'x'); return done; }; // it was carried out, and nobody hears of it
    const rows = await run();
    expect(rows.slice(-3), String(nth)).toMatchObject([{ found: 'no answer', same: false }, { what: 'everything after that', same: false }, { what: 'the account after the probe', same: true }]);
    expect(after, String(nth)).toBe(0);
    expect(rows.filter(r => r.same === false), String(nth)).toHaveLength(2);
    await empty(broker);
  }
  // A state that has no name here counts as one.
  const { broker, run } = start(), get = broker.getOrder.bind(broker);
  broker.getOrder = async id => { const o = await get(id); return o && { ...o, status: 'other' }; };
  expect((await run()).at(-2)).toMatchObject({ what: 'everything after that' });
  broker.getOrder = get;
});

test('it can run again: with a crumb of its coin left from before, never beside anything else', async () => {
  const { broker, run } = start(), good = (rows: Found[]): unknown => expect(rows.filter(r => r.same === false)).toEqual([]);
  good(await run());
  broker.outside({ kind: 'other', symbol: 'COIN/USD', side: null, qty: d('0.00005'), price: null, amountCents: null });
  const placed = vi.spyOn(broker, 'placeOrder');
  good(await run('u'));
  expect(placed).toHaveBeenCalled();
  placed.mockClear();
  broker.outside({ kind: 'other', symbol: 'COIN/USD', side: null, qty: d('1'), price: null, amountCents: null }); // more than a crumb: somebody's
  await expect(run('v')).rejects.toBeInstanceOf(NotStarted);
  expect(placed).not.toHaveBeenCalled();
});

test('with the lock of the Worker shut the probe may run, and with it open it does not', () => {
  expect(isConnected()).toBe(false);
  expect(mayNot({ TRADING_MODE: 'paper', PROBE_PAPER_ACCOUNT: 'yes', ALPACA_KEY_ID: 'k', ALPACA_SECRET_KEY: 's' }, 'run', true)).toContain('connected');
});

test('the command needs paper mode, the word of the Owner and the keys, in that order, and none of them is a default', () => {
  const all = { TRADING_MODE: 'paper', PROBE_PAPER_ACCOUNT: 'yes', ALPACA_KEY_ID: 'k', ALPACA_SECRET_KEY: 's' };
  expect(mayNot(all, 'run', false)).toBeNull();
  expect([mayNot(all, undefined, false), mayNot({ ...all, TRADING_MODE: 'live' }, 'run', false), mayNot({ ...all, TRADING_MODE: undefined }, 'run', false), mayNot({ ...all, PROBE_PAPER_ACCOUNT: undefined }, 'run', false), mayNot({ ...all, PROBE_PAPER_ACCOUNT: '1' }, 'run', false), mayNot({ ...all, ALPACA_KEY_ID: undefined }, 'run', false)])
    .toEqual([expect.stringContaining('usage'), expect.stringContaining('not paper'), expect.stringContaining('not paper'), expect.stringContaining('the Owner'), expect.stringContaining('the Owner'), expect.stringContaining('waiting')]);
});
