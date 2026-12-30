// BRK-013, BRK-015, BRK-020 to BRK-023, RSK-025, TST-005: what became of an order.
import { expect, test, vi } from 'vitest';
import { CancelResult } from '@pentad/shared/schemas/changes';
import { Hono } from 'hono';
import type { FakeMarket } from '../../src/broker/fake.ts';
import type { App } from '../../src/env.ts';
import { approve, skip } from '../../src/broker/decide.ts';
import { expireProposals } from '../../src/broker/ledger.ts';
import { timeline } from '../../src/broker/timeline.ts';
import { readGateState } from '../../src/broker/state.ts';
import { lossCheck } from '../../src/broker/value.ts';
import { minute } from '../../src/broker/round.ts';
import { cancel, tick } from '../../src/broker/watch.ts';
import { orderChanges } from '../../src/routes/order-changes.ts';
import { EVENING, MORNING, all, bench, pid, quoted, type Bench, type Proposed, confirm } from './bench.ts';
import { d } from './market.ts';

const COIN = { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' };
/** A proposal that was approved and confirmed. */
const ordered = async (b: Bench, over: Proposed = {}): Promise<{ id: string; order: string }> => {
  const id = pid(), shown = await b.propose(id, over);
  await approve(b.desk, id);
  const result = await confirm(b.desk, id, shown);
  if (!('orderId' in result) || result.orderId === null) throw new Error(JSON.stringify(result, (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v)));
  return { id, order: result.orderId };
};
const states = async (order: string): Promise<string[]> => (await all<{ s: string }>("SELECT status || COALESCE(':' || filled_qty, '') AS s FROM order_events WHERE order_id = ? ORDER BY rowid", order)).map(r => r.s);
const closed = (id: string): Promise<unknown[]> => all("SELECT note FROM proposal_events WHERE proposal_id = ? AND status = 'closed'", id);
const notices = (b: Bench): Promise<unknown[]> => all('SELECT title, body, link FROM notifications WHERE account_id = ? ORDER BY rowid', b.account);
const turnOn = (b: Bench): Promise<void> => b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: b.clock.now });
const again = async (b: Bench, times = 3): Promise<void> => { for (let i = 0; i < times; i++) await tick(b.desk, b.account); };

test('no order open: the broker is not asked anything', async () => {
  const b = await bench();
  const spies = (['getOrder', 'openOrders', 'activities', 'account', 'positions'] as const).map(m => vi.spyOn(b.broker, m));
  await tick(b.desk, b.account);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

test('a fill: its row, a snapshot, a notification, the end of the order and of the proposal, once however often it is looked at', async () => {
  const b = await bench(), { id, order } = await ordered(b);
  await again(b);
  expect(await states(order)).toEqual(['created', 'accepted:0']);
  b.clock.now = MORNING;
  b.broker.misbehave('activities', 'twice');
  await Promise.all([tick(b.desk, b.account), tick(b.desk, b.account)]);
  await again(b);
  expect(await states(order)).toEqual(['created', 'accepted:0', 'filled:9.895']);
  expect(await all('SELECT qty, price, amount_cents, filled_at FROM fills WHERE order_id = ?', order)).toEqual([{ qty: '9.895', price: '413', amount_cents: 408_664, filled_at: '2026-12-30T14:30:00Z' }]);
  expect(await all("SELECT value_cents, cash_cents FROM equity_snapshots WHERE account_id = ? AND reason = 'fill'", b.account)).toEqual([{ value_cents: 10_000_000, cash_cents: 9_591_336 }]);
  expect(await notices(b)).toEqual([{ title: 'NOVA order filled', body: '9.895 shares bought at $413.00', link: `/orders/${order}` }]);
  expect(await closed(id)).toEqual([{ note: 'filled' }]);
});

test('BRK-020: the snapshot after a fill is taken in the next round when the account could not be read, and an order never waits for it for good', async () => {
  const b = await bench(), { order } = await ordered(b), account = b.broker.account.bind(b.broker);
  const shots = async (): Promise<number> => (await all("SELECT 1 FROM equity_snapshots WHERE account_id = ? AND reason = 'fill'", b.account)).length;
  b.clock.now = MORNING;
  b.broker.account = () => Promise.reject(new Error('down'));
  await again(b);
  expect([await shots(), (await states(order)).at(-1), (await b.broker.openOrders()).map(o => o.type)]).toEqual([0, 'accepted:0', ['stop']]); // the stop does not wait
  b.broker.account = account;
  await again(b);
  expect([await shots(), (await states(order)).at(-1)]).toEqual([1, 'filled:9.895']);

  const c = await bench(), its = await ordered(c);
  c.clock.now = MORNING;
  c.broker.account = () => Promise.reject(new Error('down'));
  await again(c);
  c.clock.now = '2026-12-30T15:10:00Z';
  await again(c);
  expect((await states(its.order)).at(-1)).toBe('filled:9.895');
});

test('BRK-012: "no such order" straight after a silence is not believed: a minute has to pass', async () => {
  const b = await bench();
  b.broker.misbehave('placeOrder', 'lost_request');
  const { order } = await ordered(b);
  b.clock.now = '2026-12-29T21:46:50Z';
  await again(b);
  expect((await states(order)).at(-1)).toBe('unknown');
  b.clock.now = '2026-12-29T21:47:00Z';
  await again(b);
  expect((await states(order)).at(-1)).toBe('not_sent');
  expect(await notices(b)).toEqual([{ title: 'NOVA buy was not sent', body: 'Alpaca did not get it. Open the order to send it again.', link: `/orders/${order}` }]);
});

test('an order the Owner cancelled while nobody could say where it was is never sent again', async () => {
  const b = await bench(), id = pid(), shown = await b.propose(id);
  await approve(b.desk, id);
  b.broker.misbehave('placeOrder', 'lost_request');
  const { orderId } = await confirm(b.desk, id, shown) as { orderId: string }, get = b.broker.getOrder.bind(b.broker);
  b.broker.getOrder = () => Promise.reject(new Error('down'));
  await cancel(b.desk, orderId);
  b.broker.getOrder = get;
  b.clock.now = '2026-12-29T21:48:00Z';
  const place = vi.spyOn(b.broker, 'placeOrder');
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'not_sent' });
  expect(place).not.toHaveBeenCalled();
});

test('BRK-013: a Day limit that was not reached expires at the close', async () => {
  const b = await bench();
  b.desk.prices = quoted(d('400'), () => '2026-12-29T20:59:00Z');
  const { id, order } = await ordered(b, { limit: '401.4', stop: '368', reference: '400' });
  b.clock.now = '2026-12-30T15:59:00Z'; // 413 all morning
  await again(b);
  b.broker.fillAtMost(`pentad-${id}-entry`, 0n);
  b.clock.now = '2026-12-30T21:00:00Z';
  await again(b);
  expect(await states(order)).toEqual(['created', 'accepted:0', 'expired:0']);
  expect(await closed(id)).toEqual([{ note: 'not filled' }]);
  expect(await notices(b)).toMatchObject([{ title: 'NOVA order not filled', body: 'The limit was not reached' }]);
});

test('partly filled: the rest is cancelled, because the broker takes no stop while the buy is open', async () => {
  const b = await bench(MORNING);
  b.desk.prices = quoted(d('413'), () => MORNING);
  const id = pid(), shown = await b.propose(id);
  b.broker.fillAtMost(`pentad-${id}-entry`, d('4'));
  await approve(b.desk, id);
  const result = await confirm(b.desk, id, shown), order = 'orderId' in result ? result.orderId! : '';
  await again(b);
  expect(await states(order)).toEqual(['created', 'accepted:0', 'cancelled:4']);
  expect(await cancel(b.desk, order)).toMatchObject({ status: 'cancelled', order: { filledQty: d('4') } });
  expect(await all("SELECT subject_kind AS kind, subject_id AS id, shown_json AS shown FROM owner_actions WHERE account_id = ? AND action = 'cancel'", b.account)).toEqual([{ kind: 'order', id: order, shown: '{"status":"cancelled","filledQty":"4000000000"}' }]);
  expect(await closed(id)).toEqual([{ note: 'partly filled' }]);
  expect(await notices(b)).toMatchObject([{ title: 'NOVA order partly filled', body: '4 of 9.895 shares bought at $413.00. Pentad cancelled the rest, so that the stop-loss can be placed.' }]);

  // Cancelled for another reason, it says no more than that.
  const c = await bench(MORNING), other = pid(), its = await c.propose(other);
  c.desk.prices = b.desk.prices;
  c.broker.fillAtMost(`pentad-${other}-entry`, d('4'));
  await approve(c.desk, other); await confirm(c.desk, other, its);
  await turnOn(c);
  await again(c);
  expect(await notices(c)).toMatchObject([{ body: '4 of 9.895 shares bought at $413.00. The rest was cancelled.' }]);
  expect((await timeline(b.desk.db, order, null)).map(s => s.step)).toEqual(['checks_passed', 'approved', 'partly_filled', 'cancelled']);
});

test('the list of fills lags behind the order: nothing is written until they agree', async () => {
  const b = await bench(), { order } = await ordered(b), activities = b.broker.activities.bind(b.broker);
  b.clock.now = MORNING;
  b.broker.activities = async () => [];
  await again(b);
  // The third row only says that a round saw it filled and not listed.
  expect(await states(order)).toEqual(['created', 'accepted:0', 'accepted']);
  b.broker.activities = activities;
  await tick(b.desk, b.account);
  expect(await states(order)).toEqual(['created', 'accepted:0', 'accepted', 'filled:9.895']);
});

test('cut short at any step, the next round finishes the work', async () => {
  for (const table of ['fills', 'equity_snapshots', 'notifications', 'proposal_events', 'order_events']) {
    const b = await bench(), { id, order } = await ordered(b), db = b.desk.db;
    b.clock.now = MORNING;
    b.desk.db = new Proxy(db, { get: (target, key) => {
      if (key === 'prepare') return (sql: string) => { if (sql.startsWith(`INSERT INTO ${table} `)) throw new Error('the Worker died'); return target.prepare(sql); };
      const value: unknown = Reflect.get(target, key);
      return typeof value === 'function' ? (value.bind(target) as unknown) : value;
    } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await tick(b.desk, b.account);
    expect((await states(order)).at(-1), table).toBe('accepted:0');
    b.desk.db = db;
    await tick(b.desk, b.account);
    expect((await states(order)).at(-1), table).toBe('filled:9.895');
    expect([await all('SELECT 1 FROM fills WHERE order_id = ?', order), await all("SELECT 1 FROM notifications WHERE account_id = ? AND kind = 'order_filled'", b.account), await closed(id)].map(r => r.length), table).toEqual([1, 1, 1]);
  }
});

test('BRK-022: cancelled only when the broker says so; too late when it had filled', async () => {
  const b = await bench(), first = await ordered(b);
  expect(await cancel(b.desk, first.order)).toMatchObject({ status: 'cancelled' });
  expect([await notices(b), await closed(first.id)]).toEqual([[], [{ note: 'not filled' }]]); // he did it himself: no notification
  const late = await bench(), second = await ordered(late);
  late.broker.misbehave('cancelOrder', 'late');
  expect(await cancel(late.desk, second.order)).toMatchObject({ status: 'accepted' });
  await again(late, 1);
  expect((await states(second.order)).at(-1)).toBe('cancelled:0');
  const slow = await bench(), third = await ordered(slow);
  slow.clock.now = MORNING;
  expect(await cancel(slow.desk, third.order)).toMatchObject({ status: 'filled' });
  expect(await cancel(b.desk, 'none')).toEqual({ refused: 'not_found' });
});

test('a cancel the broker did not get is asked again, and one for an order that turns up late still works', async () => {
  const b = await bench(), { order } = await ordered(b);
  b.broker.misbehave('cancelOrder', 'lost_request');
  expect(await cancel(b.desk, order)).toMatchObject({ status: 'accepted' });
  await tick(b.desk, b.account);
  expect((await states(order)).at(-1)).toBe('cancelled:0');

  const late = await bench(), id = pid(), shown = await late.propose(id);
  await approve(late.desk, id);
  late.broker.misbehave('placeOrder', 'late');
  late.broker.misbehave('getOrder', 'lost_answer');
  const result = await confirm(late.desk, id, shown);
  expect(result).toMatchObject({ outcome: 'unknown' });
  await cancel(late.desk, (result as { orderId: string }).orderId);
  await again(late);
  expect(await late.broker.openOrders()).toEqual([]);
  expect((await states((result as { orderId: string }).orderId)).at(-1)).toBe('cancelled:0');
});

test('an order that never reached the broker: cancelled by the Owner, it cannot be sent again', async () => {
  const b = await bench(), id = pid(), shown = await b.propose(id);
  await approve(b.desk, id);
  b.broker.misbehave('placeOrder', 'lost_request');
  const { orderId } = await confirm(b.desk, id, shown) as { orderId: string };
  await cancel(b.desk, orderId);
  b.clock.now = '2026-12-29T21:47:00Z';
  await tick(b.desk, b.account);
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'cancelled' });
  expect(await b.broker.openOrders()).toEqual([]);
  expect(await closed(id)).toEqual([{ note: 'not filled' }]);
});

test('orders the broker never got: without a tap they are looked up, and once they are too old to send they end and free their name and cash', async () => {
  for (const side of ['buy', 'sell'] as const) {
    const b = await bench('2026-12-30T15:00:00Z', { prices: { NOVA: [{ at: '2026-12-30T14:59:00Z', price: d('412.6') }] } });
    if (side === 'sell') { b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'buy', qty: d('9.895'), price: d('412.6'), amountCents: -408_268n }, false); b.desk.prices = quoted(d('412.6'), () => b.clock.now); }
    const id = pid(), shown = await b.propose(id, { side });
    await approve(b.desk, id);
    b.broker.misbehave('placeOrder', 'lost_request');
    b.broker.misbehave('getOrder', 'lost_answer');
    const order = (await confirm(b.desk, id, shown) as { orderId: string }).orderId;
    expect((await states(order)).at(-1), side).toBe('unknown');
    b.clock.now = '2026-12-30T15:01:00Z';
    await tick(b.desk, b.account);
    expect((await states(order)).at(-1), side).toBe('not_sent');
    expect((await readGateState(b.desk, b.account)).busySymbols).toEqual(new Set(['NOVA']));
    b.clock.now = '2026-12-30T21:15:00Z';
    await tick(b.desk, b.account);
    expect([(await states(order)).at(-1), await closed(id)], side).toEqual(['cancelled:0', [{ note: 'not filled' }]]);
    expect(await readGateState(b.desk, b.account)).toMatchObject({ busySymbols: new Set(), reservedCents: 0n });
  }
});

test('BRK-015: a coin buy that has not filled is cancelled when the next evening run is due, even if there is none', async () => {
  const b = await bench('2026-12-29T23:05:00Z', { prices: { 'COIN/USD': [{ at: '2026-12-29T23:00:00Z', price: d('186') }] } });
  const { id, order } = await ordered(b, COIN);
  b.clock.now = '2026-12-30T21:14:00Z';
  await again(b);
  expect((await states(order)).at(-1)).toBe('accepted:0');
  b.clock.now = '2026-12-30T21:15:00Z';
  await again(b);
  expect([(await states(order)).at(-1), await closed(id), await notices(b)]).toMatchObject(['cancelled:0', [{ note: 'not filled' }], [{ body: 'The limit was not reached' }]]);
});

/** Round by round, as the cron does it, at these times. */
const rounds = async (b: Bench, ...times: string[]): Promise<void> => { for (const at of times) for (let i = 0; i < 2; i++) { b.clock.now = at; expect(await minute(b.desk, b.account), at).toMatch(/good|nothing to do/); } };
/** A holiday and a weekend, then a half day. */
const BREAK: Partial<FakeMarket> = {
  sessions: [{ open: '2026-12-31T14:30:00Z', close: '2026-12-31T21:00:00Z' }, { open: '2027-01-04T14:30:00Z', close: '2027-01-04T18:00:00Z' }, { open: '2027-01-05T14:30:00Z', close: '2027-01-05T21:00:00Z' }],
  prices: { NOVA: [{ at: '2026-12-31T20:59:00Z', price: d('412.6') }], 'COIN/USD': [{ at: '2026-12-31T21:44:00Z', price: d('183.5') }] },
};
const EVE = '2026-12-31T21:50:00Z', madeAt = '2026-12-31T21:16:00Z';
/** New Year's Eve, a Thursday: no session before Monday. */
const beforeTheBreak = async (over: Partial<FakeMarket> = {}): Promise<Bench> => {
  const b = await bench(EVE, { ...BREAK, ...over });
  b.desk.prices = { latest: async names => new Map(names.map(s => [s, { price: s === 'NOVA' ? d('412.6') : d('183.5'), at: s === 'NOVA' ? '2026-12-31T20:59:00Z' : b.clock.now }])) };
  // As a round writes it: this evening's close came before the order, so it is not the close of the order's session.
  await b.insert('equity_snapshots', { id: `close-${b.account}-2026-12-31T21:00:00Z`, account_id: b.account, taken_at: '2026-12-31T21:00:00Z', session_date: '2026-12-31', reason: 'close', value_cents: 10_000_000, cash_cents: 10_000_000, invested_cents: 0, positions_json: '[]', created_at: '2026-12-31T21:00:30Z' });
  return b;
};
const RUNS = ['2027-01-01T21:15:00Z', '2027-01-02T21:15:00Z', '2027-01-03T21:15:00Z'];

test('BRK-013: a share buy confirmed before a holiday and a weekend waits for the next session, through every evening run, and keeps its cash and its name', async () => {
  const b = await beforeTheBreak({ prices: { ...BREAK.prices, NOVA: [{ at: '2026-12-31T20:59:00Z', price: d('412.6') }, { at: '2027-01-04T14:30:00Z', price: d('413') }] } }), { id, order } = await ordered(b, { madeAt });
  // No round took tonight's close, so the evening run did, after the order was sent: that is not the close of the order's session.
  await b.insert('equity_snapshots', { id: `${b.account}:close:2026-12-31`, account_id: b.account, taken_at: '2026-12-31T21:55:00Z', session_date: '2026-12-31', reason: 'close', value_cents: 10_000_000, cash_cents: 10_000_000, invested_cents: 0, positions_json: '[]', created_at: '2026-12-31T21:55:00Z' });
  for (const at of RUNS) {
    await rounds(b, at);
    expect([(await states(order)).at(-1), await closed(id), await notices(b)], at).toEqual(['accepted:0', [], []]);
    expect(await readGateState(b.desk, b.account), at).toMatchObject({ busySymbols: new Set(['NOVA']), reservedCents: 409_653n });
  }
  await rounds(b, '2027-01-04T14:30:00Z');
  expect([(await states(order)).at(-1), await notices(b), (await b.broker.openOrders()).map(o => o.type)]).toMatchObject(['filled:9.895', [{ title: 'NOVA order filled' }], ['stop']]);
});

test('BRK-013: while it waits over the break, a stop on trading and the daily loss limit each cancel it, and confirming it again sends nothing', async () => {
  for (const [stopIt, why] of [[turnOn, 'trading was stopped'], [(b: Bench): Promise<void> => b.lossDay('2027-01-02'), 'the daily loss limit was reached']] as const) {
    const b = await beforeTheBreak(), id = pid(), shown = await b.propose(id, { madeAt });
    await approve(b.desk, id);
    const first = await confirm(b.desk, id, shown) as { orderId: string }, sent = vi.spyOn(b.broker, 'placeOrder');
    await rounds(b, RUNS[0]!);
    expect(await confirm(b.desk, id, shown), why).toMatchObject({ orderId: first.orderId });
    expect([sent.mock.calls.length, (await b.broker.openOrders()).length], why).toEqual([0, 1]);
    b.clock.now = '2027-01-02T12:00:00Z';
    await stopIt(b);
    await rounds(b, '2027-01-02T12:01:00Z');
    expect([(await states(first.orderId)).at(-1), await b.broker.openOrders(), (await notices(b)).at(-1)], why).toMatchObject(['cancelled:0', [], { title: 'NOVA order not filled', body: `Cancelled: ${why}` }]);
    expect(await confirm(b.desk, id, shown), why).toMatchObject({ orderId: first.orderId });
    expect(sent, why).not.toHaveBeenCalled();
  }
});

test('BRK-013: not reached, it ends at the close of its session, an early one here, and the Owner reads why', async () => {
  const b = await beforeTheBreak({ prices: { NOVA: [{ at: '2026-12-31T20:59:00Z', price: d('412.6') }, { at: '2027-01-04T14:30:00Z', price: d('430') }] } }), { id, order } = await ordered(b, { madeAt });
  await rounds(b, ...RUNS, '2027-01-04T14:30:00Z', '2027-01-04T17:59:00Z');
  expect([(await states(order)).at(-1), await notices(b)]).toEqual(['accepted:0', []]);
  await rounds(b, '2027-01-04T18:00:00Z');
  expect([await states(order), await closed(id), await notices(b)]).toMatchObject([['created', 'accepted:0', 'expired:0'], [{ note: 'not filled' }], [{ title: 'NOVA order not filled', body: 'The limit was not reached' }]]);
});

test('BRK-015: a coin buy of the same evening ends at the next one, and a share buy that never reached the broker does too', async () => {
  const b = await beforeTheBreak({ prices: { ...BREAK.prices, 'COIN/USD': [{ at: '2026-12-31T21:44:00Z', price: d('186') }] } }), coin = await ordered(b, { ...COIN, madeAt });
  b.broker.misbehave('placeOrder', 'lost_request');
  const share = await ordered(b, { madeAt });
  await rounds(b, '2026-12-31T21:52:00Z', '2027-01-01T21:14:00Z');
  expect([(await states(coin.order)).at(-1), (await states(share.order)).at(-1)]).toEqual(['accepted:0', 'not_sent']);
  await rounds(b, RUNS[0]!);
  expect([(await states(coin.order)).at(-1), (await states(share.order)).at(-1)]).toEqual(['cancelled:0', 'cancelled:0']);
  expect((await notices(b)).slice(1)).toMatchObject([{ title: 'COIN/USD order not filled', body: 'The limit was not reached' }, { title: 'NOVA order not filled', body: 'Cancelled: not sent in time' }]);
  expect(await readGateState(b.desk, b.account)).toMatchObject({ busySymbols: new Set(), reservedCents: 0n });
});

test('BRK-013: a share order that Alpaca still has open an hour after the close is cancelled, and the Owner is told once if it stays', async () => {
  for (const stays of [false, true]) {
    const b = await beforeTheBreak(), { order } = await ordered(b, { madeAt }), get = b.broker.getOrder.bind(b.broker);
    let gone = false;
    const shown = (await get(((await b.broker.openOrders())[0]!).clientOrderId))!;
    b.broker.getOrder = async id => (id === shown.clientOrderId ? { ...shown, status: gone ? 'cancelled' : 'accepted' } : get(id));
    b.broker.openOrders = () => Promise.resolve(gone ? [] : [shown]);
    const cancels = vi.spyOn(b.broker, 'cancelOrder').mockImplementation(() => { gone = !stays; return Promise.resolve(); });
    await rounds(b, '2027-01-04T14:30:00Z', '2027-01-04T18:00:00Z', '2027-01-04T18:59:00Z');
    expect([cancels.mock.calls.length, await notices(b)], String(stays)).toEqual([0, []]);
    await rounds(b, '2027-01-04T19:00:00Z', '2027-01-04T19:01:00Z');
    expect([(await states(order)).at(-1), await notices(b)], String(stays)).toMatchObject(stays
      ? ['accepted:0', [{ title: 'NOVA order is still open', body: "Its day is over, but Alpaca has not closed it. Cancel it in Alpaca's own app.", link: `/orders/${order}` }]]
      : ['cancelled:0', [{ title: 'NOVA order not filled', body: 'The limit was not reached' }]]);
  }
});

test('RSK-021: a stop-loss that Alpaca still shows as open an hour after the close is left alone', async () => {
  const b = await bench(EVENING, { prices: { NOVA: [{ at: '2026-12-29T20:59:00Z', price: d('412.6') }] } });
  await ordered(b);
  await rounds(b, '2026-12-29T21:50:00Z', MORNING);
  const stop = (await b.broker.openOrders())[0]!, get = b.broker.getOrder.bind(b.broker), cancels = vi.spyOn(b.broker, 'cancelOrder');
  expect(stop.type).toBe('stop');
  b.broker.getOrder = async id => (id === stop.clientOrderId ? stop : get(id));
  b.broker.openOrders = () => Promise.resolve([stop]);
  await rounds(b, '2026-12-30T21:00:00Z', '2026-12-30T22:00:00Z', '2026-12-30T22:30:00Z');
  expect(await all("SELECT 1 FROM equity_snapshots WHERE account_id = ? AND id LIKE 'close-%-2026-12-30T21:00:00Z'", b.account)).toHaveLength(1); // the close was seen
  expect([cancels.mock.calls, (await notices(b)).length]).toEqual([[], 1]); // the buy's own
});

test('RSK-033: a loss on the day a share split and the paper account did not follow: the limit holds as ever, and the notice says why', async () => {
  for (const [day, body] of [['2026-12-29', 'The daily loss limit was reached. NOVA split today and your paper account did not follow, which is probably why. You can still sell.'], ['2026-12-28', 'The daily loss limit was reached. You can still sell.']] as const) {
    const b = await bench(EVENING, { cashCents: 9_800_000n });
    await b.insert('notifications', { id: pid(), account_id: b.account, kind: 'safety', category: 'trades', title: 'x', body: 'x', symbol: 'NOVA', link: '/portfolio', dedupe_key: `${b.account}:split-price:NOVA:${day}`, created_at: EVENING });
    expect(await lossCheck(b.desk, b.account)).toBe(true);
    expect((await notices(b)).at(-1), day).toMatchObject({ title: 'Buys stopped', body });
    expect(await all('SELECT value_cents FROM loss_days WHERE account_id = ?', b.account)).toEqual([{ value_cents: 9_800_000 }]);
  }
});

test('a loss of 2%: written down once, open buys cancelled, waiting buys expired, sells left alone, the switch still off', async () => {
  const b = await bench(EVENING, { cashCents: 9_800_000n }); // 100,000.00 at the last close: exactly 2%
  await b.insert('proposal_events', { id: pid(), proposal_id: 'none', status: 'approved', created_at: EVENING });
  const buy = pid(), sell = pid();
  await b.propose(buy);
  await b.propose(sell, { side: 'sell' });
  await b.broker.placeOrder({ clientOrderId: 'x', symbol: 'WHOL', assetClass: 'us_equity', qty: d('1'), purpose: 'entry', limitPrice: d('9'), maxCostCents: 100_000n });
  expect(await lossCheck(b.desk, b.account)).toBe(true);
  expect(await lossCheck(b.desk, b.account)).toBe(true);
  expect(await all('SELECT london_date, baseline_cents, net_flows_cents, value_cents FROM loss_days WHERE account_id = ?', b.account)).toEqual([{ london_date: '2026-12-29', baseline_cents: 10_000_000, net_flows_cents: 0, value_cents: 9_800_000 }]);
  expect(await all("SELECT proposal_id, note FROM proposal_events WHERE status = 'expired' AND proposal_id IN (?, ?)", buy, sell)).toEqual([{ proposal_id: buy, note: 'the daily loss limit was reached' }]);
  expect(await notices(b)).toMatchObject([{ title: 'Buys stopped', body: 'The daily loss limit was reached. You can still sell.' }]);
  expect(await all('SELECT 1 FROM switch_events WHERE account_id = ?', b.account)).toEqual([]);
});

test('an open buy is cancelled on a loss day and when the switch goes on', async () => {
  for (const [stop, body] of [[(b: Bench) => b.lossDay('2026-12-29'), 'Cancelled: the daily loss limit was reached'], [turnOn, 'Cancelled: trading was stopped']] as const) {
    const b = await bench(), { order } = await ordered(b);
    await stop(b);
    await tick(b.desk, b.account);
    expect([(await states(order)).at(-1), await notices(b)]).toMatchObject(['cancelled:0', [{ body }]]);
  }
});

test('RSK-025: on a loss day the open buy of a coin is cancelled as well', async () => {
  const b = await bench('2026-12-29T23:05:00Z', { prices: { 'COIN/USD': [{ at: '2026-12-29T23:00:00Z', price: d('186') }] } }), { order } = await ordered(b, COIN);
  await tick(b.desk, b.account);
  expect((await states(order)).at(-1)).toBe('accepted:0');
  await b.lossDay('2026-12-29');
  await tick(b.desk, b.account);
  expect([(await states(order)).at(-1), await notices(b)]).toMatchObject(['cancelled:0', [{ body: 'Cancelled: the daily loss limit was reached' }]]);
});

test('the loss check: just under the limit, a deposit is no gain, and no answer is not a pass', async () => {
  const dayOf = async (cashCents: bigint, happen: (b: Bench) => void = () => {}): Promise<[boolean, number]> => {
    const b = await bench(EVENING, { cashCents });
    happen(b);
    return [await lossCheck(b.desk, b.account), (await all('SELECT 1 FROM loss_days WHERE account_id = ?', b.account)).length];
  };
  expect(await dayOf(9_800_001n)).toEqual([true, 0]);
  const deposit = { id: 'dep', kind: 'deposit', at: '2026-12-29T10:00:00Z', symbol: null, brokerOrderId: null, side: null, qty: null, price: null } as const;
  expect(await dayOf(10_300_000n, b => { b.broker.activities = async () => [{ ...deposit, amountCents: 500_000n }]; })).toEqual([true, 1]);
  expect(await dayOf(9_700_000n, b => { b.broker.activities = async () => [{ ...deposit, amountCents: null }]; })).toEqual([false, 0]);
  for (const call of ['account', 'positions', 'activities'] as const) {
    const failing = (times: number) => (b: Bench): void => { for (let k = 0; k < times; k++) b.broker.misbehave(call, 'lost_answer'); };
    expect(await dayOf(9_000_000n, failing(2)), call).toEqual([true, 1]); // it asks three times
    expect(await dayOf(9_000_000n, failing(3)), call).toEqual([false, 0]);
  }
});

test('expireProposals: only what still waits, and not what is decided before the batch runs', async () => {
  const b = await bench(), [waiting, blocked, skipped, approved, racing] = [pid(), pid(), pid(), pid(), pid()] as const;
  await b.propose(waiting);
  await b.propose(blocked, { status: 'blocked' });
  for (const id of [skipped, approved, racing]) await b.propose(id);
  await skip(b.desk, skipped);
  await approve(b.desk, approved);
  const statements = await expireProposals(b.desk.db, b.account, EVENING, { because: 'daily_loss' });
  await skip(b.desk, racing);
  await b.desk.db.batch(statements);
  const newest = async (id: string): Promise<unknown> => (await all<{ status: string }>('SELECT status FROM proposal_events WHERE proposal_id = ? ORDER BY rowid DESC LIMIT 1', id))[0]?.status;
  expect(await Promise.all([waiting, blocked, skipped, approved, racing].map(newest))).toEqual(['expired', undefined, 'skipped', 'expired', 'skipped']);
});

test('the timeline of an order waiting for the market', async () => {
  const b = await bench(), { order } = await ordered(b);
  expect(await timeline(b.desk.db, order, await b.broker.clock())).toEqual([
    { step: 'checks_passed', state: 'done', at: EVENING, opens_at: null }, { step: 'approved', state: 'done', at: EVENING, opens_at: null },
    { step: 'waiting_open', state: 'waiting', at: null, opens_at: '2026-12-30T14:30:00Z' }, { step: 'awaiting_fill', state: 'todo', at: null, opens_at: null },
  ]);
  b.clock.now = MORNING;
  await tick(b.desk, b.account);
  expect((await timeline(b.desk.db, order, await b.broker.clock())).at(-1)).toEqual({ step: 'filled', state: 'done', at: MORNING, opens_at: null });
});

test('the cancel route says what is known; a stop cannot be cancelled there', async () => {
  const b = await bench(), { order } = await ordered(b), app = new Hono<App>().route('/o', orderChanges(() => b.desk));
  const post = (id: string): Promise<Response> => Promise.resolve(app.request(`/o/${id}/cancel`, { method: 'POST' }, { DATA_SOURCE: 'demo' }));
  b.broker.misbehave('cancelOrder', 'lost_request');
  expect(CancelResult.parse(await (await post(order)).json())).toMatchObject({ outcome: 'checking' });
  expect(CancelResult.parse(await (await post(order)).json())).toMatchObject({ outcome: 'cancelled', message: 'Cancelled.', filled_qty: '0' });
  expect((await post('none')).status).toBe(404);
  await b.insert('orders', { id: `stop-${order}`, account_id: b.account, client_order_id: `stop-${order}`, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'stop', order_type: 'stop', time_in_force: 'day', qty: '1', created_at: EVENING });
  await b.insert('order_events', { id: `stop-${order}`, order_id: `stop-${order}`, status: 'accepted', created_at: EVENING });
  expect((await post(`stop-${order}`)).status).toBe(409);
});

/** A small repeatable source of chance (mulberry32). */
const chance = (seed: number) => (n: number): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
};

test('TST-005: whatever the Owner taps, the broker does and the clock says, no proposal makes two orders or costs more than it said', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const faults = ['refused', 'rejected', 'lost_request', 'lost_answer', 'late', 'twice'] as const, calls = ['placeOrder', 'getOrder', 'cancelOrder', 'activities', 'account'] as const;
  let sent = 0, filled = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const pick = chance(seed), b = await bench(EVENING, { cashCents: 1_000_000n } satisfies Partial<FakeMarket>);
    await b.insert('equity_snapshots', { id: pid(), account_id: b.account, taken_at: '2026-12-28T21:00:01Z', reason: 'close', value_cents: 1_000_000, cash_cents: 1_000_000, invested_cents: 0, positions_json: '[]', created_at: EVENING });
    const placed = vi.spyOn(b.broker, 'placeOrder'), id = pid(), shown = await b.propose(id, { qty: '2' });
    const order = async (): Promise<string> => (await all<{ id: string }>('SELECT id FROM orders WHERE proposal_id = ?', id))[0]?.id ?? 'none';
    const acts = [() => approve(b.desk, id), () => confirm(b.desk, id, shown), () => confirm(b.desk, id, shown), async () => cancel(b.desk, await order()), () => tick(b.desk, b.account)];
    b.broker.fillAtMost(`pentad-${id}-entry`, d(String(pick(3))));
    await approve(b.desk, id);
    for (let step = 0; step < 12; step++) {
      if (pick(3) === 0) b.broker.misbehave(calls[pick(calls.length)]!, faults[pick(faults.length)]!);
      if (pick(3) === 0) b.clock.now = new Date(Date.parse(b.clock.now) + [1_000, 61_000, 3_600_000, 17 * 3_600_000][pick(4)]!).toISOString();
      await Promise.allSettled(Array.from({ length: 1 + pick(2) }, () => acts[pick(acts.length)]!()));
    }
    b.broker.behave();
    for (const at of ['2026-12-31T21:30:00Z', '2026-12-31T21:32:00Z', '2026-12-31T21:34:00Z', '2026-12-31T21:36:00Z']) {
      if (b.clock.now < at) b.clock.now = at;
      await tick(b.desk, b.account);
    }
    const ids = new Set(placed.mock.calls.filter(([o]) => o.purpose === 'entry').map(([o]) => o.clientOrderId)), journal = await all('SELECT id FROM orders WHERE proposal_id = ?', id);
    expect([ids.size, journal.length].every(n => n <= 1), `seed ${seed}`).toBe(true);
    const theirs = await b.broker.getOrder(`pentad-${id}-entry`), trades = await b.broker.activities('2026-12-01T00:00:00Z'), bought = trades.filter(a => a.side === 'buy');
    const spent = bought.reduce((sum, a) => sum - a.amountCents!, 0n);
    expect(spent <= shown.maxCostCents!, `seed ${seed}: spent ${spent}`).toBe(true);
    const total = (side: string): bigint => trades.filter(a => a.side === side).reduce((sum, a) => sum + a.qty!, 0n);
    expect(total('sell') <= total('buy'), `seed ${seed}: sold more than was bought`).toBe(true);
    // And the journal tells the same story as the broker.
    const mine = await all<{ n: number; cents: number | null }>('SELECT COUNT(*) AS n, SUM(amount_cents) AS cents FROM fills WHERE order_id = ?', await order());
    expect([mine[0]!.n, BigInt(mine[0]!.cents ?? 0)], `seed ${seed}`).toEqual([bought.length, spent]);
    if (theirs) expect((await states(await order())).at(-1), `seed ${seed}`).toBe(`${theirs.status}:${theirs.filledQty / 1_000_000_000n}`);
    if (ids.size) sent++;
    if (spent) filled++;
  }
  expect(sent).toBeGreaterThan(20); // the sequences did reach the broker
  expect(filled).toBeGreaterThan(5);
}, 30_000);
