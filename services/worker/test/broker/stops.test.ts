// RSK-021, RSK-030 to RSK-033: whatever Pentad holds has a stop, and nothing is ever sold twice.
import { expect, test, vi } from 'vitest';
import { approve, confirm } from '../../src/broker/decide.ts';
import type { FakeMarket } from '../../src/broker/fake.ts';
import { settlePartFilledBuys } from '../../src/broker/stops.ts';
import { cancel, tick } from '../../src/broker/watch.ts';
import { MORNING, all, bench, pid, quoted, type Bench, type Proposed } from './bench.ts';
import { d } from './market.ts';

const COIN = { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' };
const NIGHT = '2026-12-29T23:05:00Z';
const wait = async (b: Bench, minutes: number): Promise<void> => {
  for (let i = 0; i < minutes; i++) { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await tick(b.desk, b.account); }
};
const order = async (b: Bench, over: Proposed = {}): Promise<Awaited<ReturnType<typeof confirm>>> => {
  const id = pid(), shown = await b.propose(id, over);
  const approval = await approve(b.desk, id);
  if ('refused' in approval || !approval.checked.ok) throw new Error(`not approved: ${'refused' in approval ? approval.refused : [...approval.checked.risk.checks, ...approval.checked.prechecks.checks].filter(c => !c.ok).map(c => c.key).join() + approval.checked.reasons.join()}`);
  return confirm(b.desk, id, shown);
};
const stops = (b: Bench): Promise<unknown[]> => all(`SELECT o.order_type AS type, o.qty, o.stop_price AS stop, o.limit_price AS "limit", e.status FROM orders o JOIN order_events e ON e.rowid = (SELECT MAX(rowid) FROM order_events WHERE order_id = o.id)
  WHERE o.account_id = ? AND o.purpose = 'stop' ORDER BY o.rowid`, b.account);
const resting = async (b: Bench): Promise<unknown[]> => (await b.broker.openOrders()).map(o => [o.symbol, o.side, o.type, o.qty]);
const isStopped = async (b: Bench): Promise<unknown> => (await all('SELECT state, cause FROM switch_events WHERE account_id = ?', b.account))[0];
const titles = async (b: Bench): Promise<string[]> => (await all<{ title: string }>('SELECT title FROM notifications WHERE account_id = ? ORDER BY rowid', b.account)).map(r => r.title);
/** Flat prices, so that only what a test does can move them. */
const flat = (nova: { at: string; price: bigint }[], coin: { at: string; price: bigint }[] = []): Partial<FakeMarket> => ({ prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, ...nova], 'COIN/USD': [{ at: '2026-12-29T23:00:00Z', price: d('183.5') }, ...coin] } });
/** Holding 9.895 NOVA on Wednesday morning, bought at 412.60, with its stop. */
const holding = async (market: Partial<FakeMarket> = flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }])): Promise<Bench> => {
  const b = await bench('2026-12-29T21:46:00Z', market);
  await order(b);
  b.clock.now = MORNING;
  await tick(b.desk, b.account);
  return b;
};

test('RSK-030: a filled buy has its stop in the same round, 8% under the average fill, for what was filled', async () => {
  const b = await holding();
  expect(await stops(b)).toEqual([{ type: 'stop', qty: '9.895', stop: '379.6', limit: null, status: 'accepted' }]);
  expect(await b.broker.openOrders()).toMatchObject([{ clientOrderId: expect.stringMatching(/^pentad-.*-stop-1$/), side: 'sell', type: 'stop', timeInForce: 'day', stopPrice: d('379.6') }]);
  const spy = vi.spyOn(b.broker, 'placeOrder');
  await wait(b, 5);
  await Promise.all([tick(b.desk, b.account), tick(b.desk, b.account)]);
  expect(spy).not.toHaveBeenCalled();
});

test('a coin has a stop-limit on its own steps, until cancelled', async () => {
  const b = await bench(NIGHT, flat([]));
  await order(b, COIN);
  await tick(b.desk, b.account);
  expect(await stops(b)).toEqual([{ type: 'stop_limit', qty: '2', stop: '168.82', limit: '167.13', status: 'accepted' }]);
  expect((await b.broker.openOrders())[0]?.timeInForce).toBe('gtc');
});

test('RSK-031: a share\'s stop ends with the day, and the next one is there before the next session', async () => {
  const b = await holding();
  b.clock.now = '2026-12-30T21:00:00Z';
  await tick(b.desk, b.account);
  expect(await stops(b)).toMatchObject([{ status: 'expired' }, { status: 'accepted', stop: '379.6' }]);
  expect(await titles(b)).toEqual(['NOVA order filled']); // the evening's change of stops is no news
});

test('a stop that is reached sells everything once, and the Owner is told', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-30T15:01:30Z', price: d('379') }]));
  await wait(b, 5);
  expect(await b.broker.positions()).toEqual([]);
  expect(await stops(b)).toMatchObject([{ status: 'filled' }]);
  expect(await all("SELECT title, body FROM notifications WHERE account_id = ? ORDER BY rowid DESC LIMIT 1", b.account)).toEqual([{ title: 'NOVA order filled', body: '9.895 shares sold at $379.00' }]);
});

test('a coin that falls through its stop and its limit is sold at market', async () => {
  const b = await bench(NIGHT, flat([], [{ at: '2026-12-29T23:07:30Z', price: d('160') }]));
  await order(b, COIN);
  await wait(b, 5);
  expect(await stops(b)).toEqual([
    { type: 'stop_limit', qty: '2', stop: '168.82', limit: '167.13', status: 'cancelled' }, { type: 'market', qty: '2', stop: '168.82', limit: null, status: 'filled' }]);
  expect(await b.broker.positions()).toEqual([]);
});

test('the price is under the stop before there is one: sold at market, and only while the name trades', async () => {
  const b = await bench('2026-12-29T21:46:00Z', flat([{ at: '2026-12-30T14:31:00Z', price: d('370') }]));
  await order(b);
  b.clock.now = '2026-12-30T14:32:00Z'; // bought at the open at 412.60, and it has fallen since
  await tick(b.desk, b.account);
  expect(await stops(b)).toMatchObject([{ type: 'market', stop: '379.6' }]);
  await wait(b, 2);
  expect(await b.broker.positions()).toEqual([]);
});

test('a buy filled in part: the rest is cancelled first, then what was bought gets its stop', async () => {
  const b = await bench('2026-12-29T21:46:00Z', flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  const id = pid(), shown = await b.propose(id);
  b.broker.fillAtMost(`pentad-${id}-entry`, d('4'));
  await approve(b.desk, id);
  await confirm(b.desk, id, shown);
  b.clock.now = MORNING;
  b.broker.misbehave('cancelOrder', 'lost_request');
  expect(await settlePartFilledBuys(b.desk, { accountId: b.account })).toEqual({ items: 0, dropped: 1, costMicroUsd: 0, note: 'no working stop-loss: NOVA' });
  expect(await titles(b)).toContain('NOVA has no stop-loss');
  const other = pid();
  await b.propose(other, { ...COIN });
  b.desk.prices = quoted(d('183.5'), () => b.clock.now);
  expect(await approve(b.desk, other)).toMatchObject({ checked: { ok: false, reasons: ['NOVA has no working stop-loss, so buying waits.'] } });
  expect(await settlePartFilledBuys(b.desk, { accountId: b.account })).toEqual({ items: 1, dropped: 0, costMicroUsd: 0, note: null });
  expect(await stops(b)).toMatchObject([{ qty: '4', status: 'accepted' }]);
  expect(await approve(b.desk, other)).toMatchObject({ checked: { ok: true } });
});

test('RSK-030: no working stop: said at once, tried again every minute, and after ten minutes trading stops', async () => {
  const b = await holding(), place = b.broker.placeOrder.bind(b.broker);
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId); // in the broker's own app
  b.broker.placeOrder = async () => { throw Object.assign(new Error('x'), { name: 'BrokerError' }); };
  b.broker.getOrder = ((get) => async (id: string) => (id.endsWith('stop-2') ? null : get(id)))(b.broker.getOrder.bind(b.broker));
  await wait(b, 1);
  expect(await titles(b)).toContain('NOVA has no stop-loss');
  await wait(b, 9);
  expect(await isStopped(b)).toBeUndefined();
  await wait(b, 1);
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'no_stop' });
  expect((await titles(b)).filter(t => t !== 'NOVA order filled')).toEqual(['NOVA has no stop-loss', 'Trading stopped']);
  // RSK-021: with the switch on the stop still goes out as soon as the broker takes it.
  b.broker.placeOrder = place;
  await wait(b, 2);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
});

test('a stop that never reached the broker is sent again under its own id', async () => {
  const b = await bench(NIGHT, flat([]));
  await order(b, COIN);
  b.broker.misbehave('placeOrder', 'lost_request');
  await wait(b, 4);
  expect(await stops(b)).toMatchObject([{ status: 'accepted' }]);
  const late = await bench(NIGHT, flat([]));
  await order(late, COIN);
  late.broker.misbehave('placeOrder', 'late');
  await wait(late, 4);
  expect([await stops(late), await resting(late)]).toMatchObject([[{ status: 'accepted' }], [['COIN/USD', 'sell', 'stop_limit', d('2')]]]);
});

test('RSK-033, RSK-032: after a split the stop follows in number and price; otherwise it never moves down', async () => {
  const b = await holding(), positions = b.broker.positions.bind(b.broker), activities = b.broker.activities.bind(b.broker);
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: p.qty * 2n, price: p.price! / 2n }));
  b.broker.activities = async from => [...await activities(from), { id: 'split', kind: 'split', at: MORNING, symbol: 'NOVA', brokerOrderId: null, side: null, qty: null, price: null, amountCents: null }];
  const place = vi.spyOn(b.broker, 'placeOrder').mockImplementation(async o => ({ brokerOrderId: 'after-split', clientOrderId: o.clientOrderId, symbol: o.symbol, side: 'sell', type: 'stop', timeInForce: 'day', limitPrice: null, stopPrice: null, qty: o.qty, status: 'accepted', filledQty: 0n, avgFillPrice: null, submittedAt: MORNING, reason: null }));
  await tick(b.desk, b.account);
  expect(place.mock.calls).toMatchObject([[{ purpose: 'stop', qty: d('19.79'), stopPrice: d('189.8') }]]);

  const c = await holding();
  await c.desk.db.prepare("INSERT INTO orders (id, account_id, parent_order_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, stop_price, created_at) SELECT id || '-high', account_id, id, id || '-high', broker, mode, symbol, 'sell', 'stop', 'stop', 'day', qty, '390', created_at FROM orders WHERE account_id = ? AND purpose = 'entry'").bind(c.account).run();
  await c.desk.db.prepare("INSERT INTO order_events (id, order_id, status, created_at) SELECT id, id, 'expired', created_at FROM orders WHERE account_id = ? AND id LIKE '%-high'").bind(c.account).run();
  await wait(c, 1);
  expect((await stops(c)).at(-1)).toMatchObject({ stop: '390', status: 'accepted' });
});

const SELL: Proposed = { side: 'sell' };
test('a sale while the market is open: the stop makes way, then the whole holding goes, once', async () => {
  const b = await holding();
  expect(await order(b, SELL)).toMatchObject({ outcome: 'accepted' });
  await wait(b, 3);
  expect(await b.broker.positions()).toEqual([]);
  expect(await stops(b)).toMatchObject([{ status: 'cancelled' }]);
  expect(await b.broker.openOrders()).toEqual([]);
});

test('a sale at night waits here with its stop in place, and goes out at the open on fresh checks', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-31T14:30:00Z', price: d('412.6') }]));
  b.clock.now = '2026-12-30T21:46:00Z';
  await tick(b.desk, b.account);
  const sale = await order(b, { ...SELL, madeAt: '2026-12-30T21:42:00Z' });
  expect(sale).toMatchObject({ outcome: 'waiting' });
  await wait(b, 2);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
  b.clock.now = '2026-12-31T14:29:00Z';
  await wait(b, 3);
  expect(await b.broker.positions()).toEqual([]);
  expect(await all("SELECT stage FROM risk_reviews r JOIN proposals p ON p.id = r.proposal_id WHERE p.account_id = ? AND p.side = 'sell' ORDER BY r.rowid", b.account)).toEqual([{ stage: 'approved' }, { stage: 'confirmed' }, { stage: 'confirmed' }]);
});

test('a waiting sale can be cancelled, ends when the switch goes on, and ends when the stop sold first', async () => {
  const night = async (nova: { at: string; price: bigint }[] = []): Promise<[Bench, string]> => {
    const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, ...nova]));
    b.clock.now = '2026-12-30T21:46:00Z';
    await tick(b.desk, b.account);
    return [b, (await order(b, { ...SELL, madeAt: '2026-12-30T21:42:00Z' }) as { orderId: string }).orderId];
  };
  const last = async (id: string): Promise<unknown> => (await all('SELECT status, note FROM order_events WHERE order_id = ? ORDER BY rowid DESC LIMIT 1', id))[0];
  const [a, one] = await night();
  expect(await cancel(a.desk, one)).toMatchObject({ status: 'cancelled' });
  expect(await resting(a)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
  const [b, two] = await night();
  await b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: b.clock.now });
  await tick(b.desk, b.account);
  expect([await last(two), await resting(b)]).toMatchObject([{ status: 'cancelled', note: 'trading was stopped' }, [['NOVA', 'sell', 'stop', d('9.895')]]]);
  const [c, three] = await night([{ at: '2026-12-31T14:30:00Z', price: d('370') }]);
  c.clock.now = '2026-12-31T14:31:00Z';
  await tick(c.desk, c.account);
  expect([await last(three), await c.broker.positions()]).toMatchObject([{ status: 'cancelled', note: 'the position had changed before the sale' }, []]);
});

const UNREADABLE = [['cancelOrder', 'lost_request'], ['cancelOrder', 'late'], ['positions', 'lost_answer']] as const;
/** The next cancel goes wrong, or the position cannot be read once the stop is out of the way. */
const spoil = (b: Bench, [call, fault]: (typeof UNREADABLE)[number]): void => {
  if (call !== 'positions') { b.broker.misbehave(call, fault); return; }
  const cancel = b.broker.cancelOrder.bind(b.broker);
  b.broker.cancelOrder = async id => { await cancel(id); b.broker.misbehave('positions', 'lost_answer'); b.broker.cancelOrder = cancel; };
};
const sold = async (b: Bench): Promise<unknown[]> => (await b.broker.activities('2026-12-01T00:00:00Z')).filter(a => a.side === 'sell').map(a => a.qty);

test('ADR-018: the stop cannot be moved out of the way at confirm: nothing is sent, nothing leaves later by itself, and the holding has its stop', async () => {
  for (const how of UNREADABLE) {
    const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }])), id = pid(), shown = await b.propose(id, SELL);
    b.desk.prices = quoted(d('412.6'), () => b.clock.now);
    await approve(b.desk, id);
    spoil(b, how);
    expect(await confirm(b.desk, id, shown), how[0] + how[1]).toMatchObject({ outcome: 'not_sent' });
    await wait(b, 5);
    expect([await sold(b), await resting(b)], how[0] + how[1]).toEqual([[], [['NOVA', 'sell', 'stop', d('9.895')]]]);
    // Only the Owner's next tap sends it.
    expect(await confirm(b.desk, id, shown), how[0] + how[1]).toMatchObject({ outcome: 'accepted' });
    await wait(b, 2);
    expect([await sold(b), await b.broker.openOrders()], how[0] + how[1]).toEqual([[d('9.895')], []]);
  }
});

test('ADR-018: a sale that waited for the opening goes on trying, and leaves once', async () => {
  for (const how of UNREADABLE) {
    const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
    b.clock.now = '2026-12-30T21:46:00Z';
    await tick(b.desk, b.account);
    b.desk.prices = quoted(d('412.6'), () => b.clock.now);
    expect(await order(b, { ...SELL, madeAt: '2026-12-30T21:42:00Z' })).toMatchObject({ outcome: 'waiting' });
    b.clock.now = '2026-12-31T14:29:30Z';
    spoil(b, how);
    await wait(b, 5);
    expect([await sold(b), await b.broker.positions()], how[0] + how[1]).toEqual([[d('9.895')], []]);
  }
});

test('the broker turns the sale down: the stop is back in the next round', async () => {
  const b = await holding();
  b.broker.misbehave('placeOrder', 'refused');
  expect(await order(b, SELL)).toMatchObject({ outcome: 'rejected' });
  await wait(b, 1);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
});

test('the keeper and a sale at the same moment: one of them gives way, and nothing is sold twice', async () => {
  for (let i = 0; i < 6; i++) {
    const b = await holding(), id = pid(), shown = await b.propose(id, SELL);
    await approve(b.desk, id);
    if (i % 2) for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
    const [first] = await Promise.all([confirm(b.desk, id, shown), tick(b.desk, b.account), ...(i % 3 ? [tick(b.desk, b.account)] : [])]);
    if ('refused' in first) { expect(first).toEqual({ refused: 'busy' }); await confirm(b.desk, id, shown); } // told to try again, he does
    await wait(b, 4);
    const held = await b.broker.positions(), sold = (await b.broker.activities('2026-12-01T00:00:00Z')).filter(a => a.side === 'sell');
    expect([held, sold.map(a => a.qty)]).toEqual([[], [d('9.895')]]);
  }
});
