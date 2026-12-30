// The probe itself, on the fake broker (BRK-050): it may only start on an empty paper account, says no figure, and leaves nothing behind.
import { expect, test, vi } from 'vitest';
import { BrokerError } from '../../src/broker/broker.ts';
import type { FakeBroker } from '../../src/broker/fake.ts';
import { at, d } from './market.ts';
import { NotStarted, mayNot, probe, report, type Found, type Tools } from './probe.ts';

const OPEN = '2026-12-29T15:00:00Z', PRICES: Record<string, bigint> = { NOVA: d('412.6'), 'COIN/USD': d('200') };
const start = (now = OPEN, over: Parameters<typeof at>[1] = {}): { broker: FakeBroker; run: (id?: string) => Promise<Found[]> } => {
  const { broker, clock } = at(now, over);
  const tools: Omit<Tools, 'id'> = { price: async s => PRICES[s]!, wait: async s => { clock.now = new Date(Date.parse(clock.now) + s * 1_000).toISOString(); }, share: 'NOVA', coin: 'COIN/USD', madeUp: { account: () => Promise.reject(new BrokerError('refused', 'x')) } };
  return { broker, run: (id = 't') => probe(broker, { ...tools, id }) };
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

test('it does not start on a live account, one that may borrow, one that holds anything or has an order open, nor while the market is closed', async () => {
  const live = start(OPEN, { mode: 'live' }), closed = start('2026-12-29T22:00:00Z'), holds = start(), waits = start(), borrows = start();
  holds.broker.outside({ kind: 'other', symbol: 'WHOL', side: null, qty: d('1'), price: null, amountCents: null });
  await waits.broker.placeOrder({ clientOrderId: 'mine', symbol: 'NOVA', assetClass: 'us_equity', purpose: 'entry', qty: d('1'), limitPrice: d('1'), maxCostCents: 100n });
  const account = borrows.broker.account.bind(borrows.broker);
  borrows.broker.account = async () => ({ ...await account(), marginMultiplier: d('2') });
  for (const s of [live, closed, holds, waits, borrows]) {
    const sent = vi.spyOn(s.broker, 'placeOrder'), cancelled = vi.spyOn(s.broker, 'cancelOrder');
    await expect(s.run()).rejects.toBeInstanceOf(NotStarted);
    expect([sent.mock.calls, cancelled.mock.calls]).toEqual([[], []]);
  }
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

test('the command needs paper mode, the word of the Owner and the keys, in that order, and none of them is a default', () => {
  const all = { TRADING_MODE: 'paper', PROBE_PAPER_ACCOUNT: 'yes', ALPACA_KEY_ID: 'k', ALPACA_SECRET_KEY: 's' };
  expect(mayNot(all, 'run')).toBeNull();
  expect([mayNot(all, undefined), mayNot({ ...all, TRADING_MODE: 'live' }, 'run'), mayNot({ ...all, TRADING_MODE: undefined }, 'run'), mayNot({ ...all, PROBE_PAPER_ACCOUNT: undefined }, 'run'), mayNot({ ...all, PROBE_PAPER_ACCOUNT: '1' }, 'run'), mayNot({ ...all, ALPACA_KEY_ID: undefined }, 'run')])
    .toEqual([expect.stringContaining('usage'), expect.stringContaining('not paper'), expect.stringContaining('not paper'), expect.stringContaining('the Owner'), expect.stringContaining('the Owner'), expect.stringContaining('waiting')]);
});
