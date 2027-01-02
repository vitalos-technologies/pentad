// `GET /api/protection` (APP-238): what Alpaca shows and what the software watches are two things, and one that is only sent is neither.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Protection, type Protected } from '@pentad/shared/schemas';
import { approve } from '../src/broker/decide.ts';
import { tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { protection } from '../src/routes/protection.ts';
import { MORNING, bench, confirm, db, pid, quoted, type Bench, type Proposed } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv } from './helpers.ts';
import { sayYes } from './passkeys.ts';

beforeEach(async () => { vi.restoreAllMocks(); await db.prepare('DELETE FROM accounts').run(); });

const COIN = { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' };
const read = async (b: Bench | null): Promise<Protection> => Protection.parse(await (await new Hono<App>().get('/protection', protection(() => b?.desk ?? null)).request('/protection', {}, makeEnv({ DATA_SOURCE: 'live' }))).json());
const first = async (b: Bench): Promise<Protected> => (await read(b)).holdings![0]!;
const good = (b: Bench, at = b.clock.now): Promise<unknown> => db.prepare('INSERT INTO broker_rounds (account_id, started_at, good_at) VALUES (?1, ?2, ?2) ON CONFLICT (account_id) DO UPDATE SET good_at = ?2').bind(b.account, at).run();
const FLAT = { NOVA: ['2026-12-29T14:30:00Z', '2026-12-30T14:59:00Z'].map(at => ({ at, price: d('412.6') })), 'COIN/USD': ['2026-12-29T22:59:00Z', '2026-12-29T23:05:00Z'].map(at => ({ at, price: d('183.5') })) };
const start = async (): Promise<Bench> => {
  await db.prepare('DELETE FROM accounts').run();
  const b = await bench('2026-12-29T23:00:00Z', { prices: FLAT });
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  return b;
};
const send = async (b: Bench, over: Proposed = {}): Promise<void> => { const id = pid(), shown = await b.propose(id, over); await approve(b.desk, id); await confirm(b.desk, id, shown); };
/** Holding NOVA on Wednesday at three, its stop at rest, the watch on time and a price of this minute. */
const holding = async (): Promise<Bench> => {
  const b = await start();
  await send(b); b.clock.now = MORNING;
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await tick(b.desk, b.account); await good(b);
  return b;
};

test('APP-238: a holding with its stop at rest at Alpaca, and the watch beside it', async () => {
  const b = await holding();
  expect(await read(b)).toEqual({ as_of: MORNING, mode: 'paper', sample: false, connected: true, holdings: [{
    name: { symbol: 'NOVA', sub: 'NOVA', logo: null }, qty: '9.895', unit: 'shares', broker: { state: 'whole', covers: '9.895', stop: '379.6' }, sent: false, watch: { state: 'on', stop: '379.6', priced_at: MORNING },
  }] });
});

test('APP-238: a stop that the journal has and Alpaca does not show is only sent: no protection, and the watch still stands', async () => {
  const b = await holding();
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  expect(await first(b)).toMatchObject({ broker: { state: 'none', covers: '0', stop: null }, sent: true, watch: { state: 'on', stop: '379.6' } });
});

test('APP-238: a stop for a part says for how many; two together count as one, at the lower price', async () => {
  const b = await holding(), [stop] = await b.broker.openOrders();
  b.broker.openOrders = async () => [{ ...stop!, qty: d('5'), filledQty: d('1') }];
  expect((await first(b)).broker).toEqual({ state: 'part', covers: '4', stop: '379.6' });
  b.broker.openOrders = async () => [{ ...stop!, qty: d('5') }, { ...stop!, clientOrderId: 'own', qty: d('4.895'), stopPrice: d('300') }];
  expect((await first(b)).broker).toEqual({ state: 'whole', covers: '9.895', stop: '300' });
  // Not a stop-loss: a buy, another name's, one that has ended, and a sale at a price.
  b.broker.openOrders = async () => [{ ...stop!, side: 'buy' }, { ...stop!, symbol: 'WHOL' }, { ...stop!, status: 'expired' }];
  expect((await first(b)).broker.state).toBe('none');
  // Nor is a sale made in Alpaca's own app, of one share or of all: nothing of Pentad's stands behind it, and buying waits for it as well.
  for (const qty of [d('1'), d('9.895')]) { b.broker.openOrders = async () => [{ ...stop!, clientOrderId: 'own', type: 'limit', limitPrice: d('900'), stopPrice: null, qty }]; expect((await first(b)).broker).toEqual({ state: 'none', covers: '0', stop: null }); }
});

test('APP-238: what could not be read is unknown, never "none" and never an empty list', async () => {
  const b = await holding(), positions = b.broker.positions.bind(b.broker), down = () => Promise.reject(new Error('down'));
  b.broker.openOrders = down;
  expect(await first(b)).toMatchObject({ broker: { state: 'unknown', covers: null, stop: null }, sent: false });
  b.broker.clock = down;
  expect((await first(b)).watch.state).toBe('unknown');
  b.broker.positions = down;
  expect(await read(b)).toMatchObject({ connected: true, holdings: null });
  b.broker.positions = async () => (await positions()).slice(0, 0);
  expect((await read(b)).holdings).toEqual([]);
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: -p.qty }));
  expect((await read(b)).holdings).toEqual([]); // sold short is owed, not held: nothing for a stop-loss to sell
  expect(await read(null)).toMatchObject({ connected: false, holdings: null });
  await db.prepare('DELETE FROM accounts').run(); // before the first round nobody has looked
  expect(await read(b)).toMatchObject({ connected: true, holdings: null });
});

test('APP-238: the watch counts only while it runs, New York is open and it has a price of today', async () => {
  const b = await holding(), at = (now: string): string => (b.clock.now = now), state = async (): Promise<string> => (await first(b)).watch.state;
  await good(b, '2026-12-30T14:50:00Z');
  expect(await state()).toBe('on');
  await good(b, '2026-12-30T14:49:59Z');
  expect(await state()).toBe('late');
  await good(b);
  b.desk.prices = quoted(d('412.6'), '2026-12-30T14:45:00Z');
  expect(await state()).toBe('on');
  b.desk.prices = quoted(d('412.6'), '2026-12-30T14:44:59Z');
  expect(await state()).toBe('no_price');
  b.desk.prices = { latest: () => Promise.reject(new Error('down')) };
  expect((await first(b)).watch).toEqual({ state: 'no_price', stop: '379.6', priced_at: null });
  // Two minutes after the opening, a price from before it is fresh and is not used.
  await good(b, at('2026-12-31T14:32:00Z'));
  b.desk.prices = quoted(d('412.6'), '2026-12-31T14:29:00Z');
  expect(await state()).toBe('no_price');
  at('2026-12-31T21:30:00Z');
  expect(await state()).toBe('closed');
  await db.prepare('DELETE FROM broker_rounds').run();
  at('2026-12-31T15:00:00Z');
  expect(await state()).toBe('late');
});

test('APP-238: a coin is watched at night too; what Pentad did not buy is not, and the least protected comes first', async () => {
  const b = await start();
  await send(b, COIN);
  await tick(b.desk, b.account); await good(b);
  expect(await first(b)).toMatchObject({ unit: 'units', broker: { state: 'whole', stop: '168.82' }, watch: { state: 'on', stop: '168.82' } });
  const [coin] = await b.broker.positions();
  b.broker.positions = async () => [coin!, { ...coin!, symbol: 'WHOL', assetClass: 'us_equity', qty: d('3') }];
  expect((await read(b)).holdings).toMatchObject([{ name: { symbol: 'WHOL' }, broker: { state: 'none' }, sent: false, watch: { state: 'not_ours', stop: null } }, { name: { symbol: 'COIN/USD' } }]);
  // A crumb of a coin needs no order, and is not told as a holding without a stop-loss.
  b.broker.openOrders = async () => [];
  b.broker.positions = async () => [{ ...coin!, qty: d('0.00005'), price: d('183.5') }];
  expect((await first(b)).broker.state).toBe('crumb');
});

test('APP-238: a stop from an earlier holding of the same name says nothing about this one, and nothing is sent or changed', async () => {
  const b = await start();
  await send(b, COIN); await tick(b.desk, b.account);
  b.broker.outside({ kind: 'fill', symbol: 'COIN/USD', side: 'sell', price: d('183.5'), amountCents: 0n, qty: d('1.9461') });
  b.clock.now = '2026-12-29T23:05:00Z';
  await tick(b.desk, b.account); await good(b);
  expect((await first(b)).broker.state).toBe('crumb');
  await send(b, COIN);
  const events = (): Promise<number | null> => db.prepare('SELECT COUNT(*) AS n FROM order_events').first<number>('n'), before = await events(), place = vi.spyOn(b.broker, 'placeOrder'), cancel = vi.spyOn(b.broker, 'cancelOrder');
  expect((await first(b)).watch).toMatchObject({ state: 'buying', stop: null });
  expect([place.mock.calls, cancel.mock.calls, await events()]).toEqual([[], [], before]);
});

test('APP-238: "being sold" is Pentad\u2019s own sale of all of it, as the gate has it; changed at Alpaca to a part, the rest has no stop-loss', async () => {
  const b = await holding(), id = pid();
  vi.spyOn(b.broker, 'positions').mockResolvedValue(await b.broker.positions()); // it does not fill at once
  const [sample] = await b.broker.openOrders(), sale = `pentad-${id}-exit`;
  await b.propose(id, { side: 'sell' });
  await b.insert('proposal_events', { id: pid(), proposal_id: id, status: 'approved', note: null, created_at: b.clock.now });
  await sayYes(db, id, b.clock.now);
  await b.insert('proposal_events', { id: pid(), proposal_id: id, status: 'confirmed', note: null, created_at: b.clock.now });
  await b.insert('orders', { id: `o-${id}`, account_id: b.account, proposal_id: id, parent_order_id: null, client_order_id: sale, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'exit', order_type: 'market', time_in_force: 'day', qty: '9.895', limit_price: null, stop_price: null, max_cost_cents: null, created_at: b.clock.now });
  await b.insert('order_events', { id: pid(), order_id: `o-${id}`, status: 'accepted', created_at: b.clock.now });
  for (const [qty, state] of [['9.895', 'selling'], ['9', 'none']] as const) {
    b.broker.openOrders = async () => [{ ...sample!, clientOrderId: sale, type: 'market', stopPrice: null, limitPrice: null, qty: d(qty) }];
    expect([qty, (await first(b)).broker.state]).toEqual([qty, state]);
  }
});

test('APP-238: nothing can be sold while Alpaca has blocked the account, and nobody knows while the account cannot be read', async () => {
  const b = await holding(), account = await b.broker.account();
  b.broker.account = async () => ({ ...account, canTrade: false });
  expect((await first(b)).watch.state).toBe('blocked');
  b.broker.account = () => Promise.reject(new Error('down'));
  expect((await first(b)).watch.state).toBe('unknown');
});

test('APP-238: a share under its new ticker is still one that Pentad bought', async () => {
  const b = await holding();
  b.broker.newTicker('NOVA', 'NEWT');
  for (let i = 0; i < 2; i++) { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await tick(b.desk, b.account); await good(b); }
  expect((await read(b)).holdings).toMatchObject([{ name: { symbol: 'NEWT' }, broker: { state: 'whole', stop: '379.6' }, watch: { state: 'on', stop: '379.6' } }]);
});
