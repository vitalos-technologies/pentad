// BRK-001, BRK-002, BRK-010, BRK-012, BRK-014: what every other broker test stands on.
import { expect, test } from 'vitest';
import { isOpen, orderForm, type BrokerOrder, type OrderRequest } from '../../src/broker/broker.ts';
import { at, d } from './market.ts';

const OPEN = '2026-12-29T15:00:00Z', NIGHT = '2026-12-29T22:00:00Z', NEXT_DAY = '2026-12-30T15:00:00Z';
const entry = (over: Partial<Extract<OrderRequest, { purpose: 'entry' }>> = {}): OrderRequest =>
  ({ clientOrderId: 'p1-entry', symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895'), purpose: 'entry', limitPrice: d('414'), maxCostCents: 100_000_000n, ...over });
const exit = (qty: string, clientOrderId = 'p2-exit'): OrderRequest => ({ clientOrderId, symbol: 'NOVA', assetClass: 'us_equity', qty: d(qty), purpose: 'exit' });
const stop = (qty: string, clientOrderId = 'p1-stop'): OrderRequest => ({ clientOrderId, symbol: 'NOVA', assetClass: 'us_equity', qty: d(qty), purpose: 'stop', stopPrice: d('379.6') });
const coin = { symbol: 'COIN/USD', assetClass: 'crypto' } as const;
const refused = (message: string): object => ({ name: 'BrokerError', kind: 'refused', message: expect.stringContaining(message) });
const NO_ANSWER = { name: 'BrokerError', kind: 'no_answer' };

test('BRK-014: every order Pentad can write, on the broker\'s form', () => {
  // @ts-expect-error -- a coin's stop has a limit
  const plain: OrderRequest = { ...coin, clientOrderId: 's', qty: d('1'), purpose: 'stop', stopPrice: d('184') };
  // @ts-expect-error -- a share's stop has none: the price could fall through it and leave the share unsold
  const limited: OrderRequest = { ...stop('1'), limitPrice: d('375') };
  expect([plain, limited]).toHaveLength(2);
  const coinStop: OrderRequest = { ...coin, clientOrderId: 's', qty: d('1'), purpose: 'stop', stopPrice: d('184'), limitPrice: d('182.16') };
  const every: OrderRequest[] = [entry(), exit('1'), stop('1'), entry(coin), { ...coin, clientOrderId: 'e', qty: d('1'), purpose: 'exit' }, coinStop];
  expect(every.map(orderForm).map(f => [f.side, f.type, f.timeInForce])).toEqual([
    ['buy', 'limit', 'day'], ['sell', 'market', 'day'], ['sell', 'stop', 'day'], ['buy', 'limit', 'gtc'], ['sell', 'market', 'gtc'], ['sell', 'stop_limit', 'gtc'],
  ]);
});

test('a buy at or above the price fills in the session, to the cent', async () => {
  const { broker } = at(OPEN);
  expect(await broker.placeOrder(entry())).toMatchObject({ status: 'accepted', filledQty: 0n, avgFillPrice: null });
  expect(await broker.getOrder('p1-entry')).toMatchObject({ status: 'filled', filledQty: d('9.895'), avgFillPrice: d('412.6') });
  expect(await broker.positions()).toEqual([{ symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895'), price: d('412.6'), valueCents: 408_268n, assetId: 'id-of-NOVA' }]); // 4,082.677
  expect(await broker.account()).toEqual({ mode: 'paper', canTrade: true, noShorting: true, marginMultiplier: d('1'), cashCents: 9_591_732n, equityCents: 10_000_000n, fractions: true });
  expect(await broker.activities(OPEN)).toEqual([{ id: 'fake-fill-1', kind: 'fill', at: OPEN, symbol: 'NOVA', brokerOrderId: 'fake-order-1', side: 'buy', qty: d('9.895'), price: d('412.6'), amountCents: -408_268n }]);
  expect(await broker.openOrders()).toEqual([]);
});

test('a limit under the price waits, and one on the price fills', async () => {
  const { broker } = at(OPEN);
  await broker.placeOrder(entry({ limitPrice: d('412.59') }));
  await broker.placeOrder(entry({ clientOrderId: 'p3-entry', limitPrice: d('412.6') }));
  expect((await broker.openOrders()).map(o => o.clientOrderId)).toEqual(['p1-entry']);
});

test('a Day order sent at night waits for the next session; unfilled at the close, it expires', async () => {
  const { broker, clock } = at(NIGHT);
  await broker.placeOrder(entry());
  expect(await broker.clock()).toEqual({ at: NIGHT, isOpen: false, nextOpen: '2026-12-30T14:30:00Z', nextClose: '2026-12-30T21:00:00Z' });
  expect((await broker.getOrder('p1-entry'))?.status).toBe('accepted');
  await broker.placeOrder(entry({ clientOrderId: 'low-entry', limitPrice: d('300') }));
  clock.now = '2026-12-30T21:00:00Z';
  expect(await broker.getOrder('p1-entry')).toMatchObject({ status: 'filled', avgFillPrice: d('413') });
  expect((await broker.getOrder('low-entry'))?.status).toBe('expired');
});

test('a stop sells when the price reaches it, even when nobody looked at that moment', async () => {
  const { broker, clock } = at(NEXT_DAY);
  await broker.placeOrder(entry());
  await broker.positions();
  await broker.placeOrder(stop('9.895'));
  clock.now = '2026-12-30T18:00:00Z'; // the price is 400 again by now
  expect(await broker.getOrder('p1-stop')).toMatchObject({ status: 'filled', avgFillPrice: d('379') });
  expect(await broker.positions()).toEqual([]);
});

test('a coin\'s stop-limit sells between its two prices, and rests unfilled when the price falls through both', async () => {
  for (const [price, limit, status] of [['184', '182.16', 'filled'], ['160', '158.4', 'accepted']] as const) {
    const { broker, clock } = at('2026-12-29T20:00:00Z');
    await broker.placeOrder(entry({ ...coin, qty: d('2'), limitPrice: d('202') }));
    await broker.positions();
    await broker.placeOrder({ ...coin, clientOrderId: 's', qty: d('2'), purpose: 'stop', stopPrice: d(price), limitPrice: d(limit) });
    clock.now = '2026-12-30T03:00:00Z';
    expect((await broker.getOrder('s'))?.status).toBe(status);
  }
});

test('no short sale: a sell is refused beyond what is held and not already spoken for by a resting stop', async () => {
  const { broker } = at(OPEN);
  await expect(broker.placeOrder(exit('1'))).rejects.toMatchObject(refused('insufficient quantity'));
  await broker.placeOrder(entry());
  await broker.positions();
  const { brokerOrderId } = await broker.placeOrder(stop('9.895'));
  await expect(broker.placeOrder(exit('9.895'))).rejects.toMatchObject(refused('insufficient quantity'));
  await broker.cancelOrder(brokerOrderId);
  await broker.placeOrder(exit('9.895'));
  expect(await broker.positions()).toEqual([]);
});

test.each<[string, OrderRequest]>([
  ['more than the cash', entry({ qty: d('242') })],
  ['a name that is not tradable', entry({ symbol: 'GONE' })],
  ['a name the broker does not know', entry({ symbol: 'NONE' })],
  ['part of a share that only trades whole', entry({ symbol: 'WHOL', qty: d('1.5') })],
  ['off the coin\'s step', entry({ ...coin, qty: d('0.00015') })],
  ['nothing', entry({ qty: 0n })],
  ['less than nothing', entry({ qty: d('-1') })],
  ['less than the coin\'s smallest order', entry({ ...coin, qty: d('0.00005') })],
  ['less than a dollar of a share', entry({ qty: d('0.002') })],
  ['a limit of zero', entry({ limitPrice: 0n })],
  ['a limit below zero', entry({ limitPrice: d('-414') })],
  ['a share\'s limit in parts of a cent', entry({ limitPrice: d('414.001') })],
  ['a coin\'s limit off its step', entry({ ...coin, qty: d('1'), limitPrice: d('202.005') })],
])('refused: %s', async (_, order) => {
  const { broker } = at(OPEN);
  await expect(broker.placeOrder(order)).rejects.toMatchObject(refused(''));
  expect(await broker.getOrder(order.clientOrderId)).toBeNull();
});

test('a stop is refused off the price step, and while part of the buy is still open', async () => {
  const { broker } = at(OPEN);
  broker.fillAtMost('p1-entry', d('4'));
  await broker.placeOrder(entry());
  const [buy] = await broker.openOrders();
  expect(buy?.status).toBe('partially_filled');
  await expect(broker.placeOrder(stop('4'))).rejects.toMatchObject(refused('other side'));
  await broker.cancelOrder(buy!.brokerOrderId);
  expect(await broker.getOrder('p1-entry')).toMatchObject({ status: 'cancelled', filledQty: d('4') });
  await expect(broker.placeOrder({ ...stop('4'), stopPrice: d('379.601') } as OrderRequest)).rejects.toMatchObject(refused('invalid price'));
  await broker.placeOrder(stop('4'));
  await expect(broker.placeOrder(entry({ clientOrderId: 'p3-entry' }))).rejects.toMatchObject(refused('other side'));
});

test('a state Pentad does not know counts as open', () => {
  expect((['accepted', 'partially_filled', 'other', 'filled', 'cancelled', 'expired', 'rejected'] as const).filter(isOpen)).toEqual(['accepted', 'partially_filled', 'other']);
});

test('cash waiting in an open buy is not spent twice', async () => {
  const { broker } = at(NIGHT);
  await broker.placeOrder(entry({ qty: d('200') })); // 82,800 of 100,000
  await expect(broker.placeOrder(entry({ clientOrderId: 'p3-entry', qty: d('42') }))).rejects.toMatchObject(refused('buying power'));
  await broker.placeOrder(entry({ clientOrderId: 'p3-entry', qty: d('41') }));
});

test('BRK-010: the same order again is the first one; another order under its id is refused', async () => {
  const { broker } = at(NIGHT);
  const twice = await Promise.all([broker.placeOrder(entry()), broker.placeOrder(entry())]);
  expect(twice[0].brokerOrderId).toBe(twice[1].brokerOrderId);
  await expect(broker.placeOrder(entry({ qty: d('1') }))).rejects.toMatchObject(refused('different order'));
  expect(await broker.openOrders()).toHaveLength(1);
});

test('misbehaving on an order: no, lost on the way there, lost on the way back, and late', async () => {
  const outcomes: Record<string, (BrokerOrder | null)[]> = {};
  for (const fault of ['refused', 'lost_request', 'lost_answer', 'late'] as const) {
    const { broker } = at(NIGHT);
    broker.misbehave('placeOrder', fault);
    await expect(broker.placeOrder(entry())).rejects.toMatchObject(fault === 'refused' ? refused('') : NO_ANSWER);
    outcomes[fault] = [await broker.getOrder('p1-entry'), await broker.getOrder('p1-entry')];
  }
  const there = expect.objectContaining({ status: 'accepted' });
  // `late` is the nasty one: the broker says "no such order", and then there is one.
  expect(outcomes).toEqual({ refused: [null, null], lost_request: [null, null], lost_answer: [there, there], late: [null, there] });
});

test('a refusal whose answer is lost is no answer either', async () => {
  const { broker } = at(OPEN);
  broker.misbehave('placeOrder', 'lost_answer');
  await expect(broker.placeOrder(entry({ symbol: 'GONE' }))).rejects.toMatchObject(NO_ANSWER);
  expect(await broker.getOrder('p1-entry')).toBeNull();
});

test('an order can be taken and then rejected', async () => {
  const { broker } = at(NIGHT);
  broker.misbehave('placeOrder', 'rejected');
  expect((await broker.placeOrder(entry())).status).toBe('accepted');
  await broker.account();
  expect(await broker.getOrder('p1-entry')).toMatchObject({ status: 'rejected', filledQty: 0n, reason: 'rejected by the broker' });
  expect(await broker.openOrders()).toEqual([]);
});

test('a late order that was sent again meanwhile is still one order', async () => {
  const { broker } = at(NIGHT);
  broker.misbehave('placeOrder', 'late');
  await expect(broker.placeOrder(entry())).rejects.toMatchObject(NO_ANSWER);
  await broker.placeOrder(entry());
  await broker.account();
  expect(await broker.openOrders()).toHaveLength(1);
});

test('a cancel: done, too late, lost on the way back, and late enough for the order to fill', async () => {
  const { broker, clock } = at(NIGHT);
  const { brokerOrderId } = await broker.placeOrder(entry());
  await broker.cancelOrder(brokerOrderId);
  expect((await broker.getOrder('p1-entry'))?.status).toBe('cancelled');
  await expect(broker.cancelOrder(brokerOrderId)).rejects.toMatchObject(refused('already cancelled'));
  await expect(broker.cancelOrder('nothing')).rejects.toMatchObject(refused('not found'));

  const lost = await broker.placeOrder(entry({ clientOrderId: 'lost' }));
  broker.misbehave('cancelOrder', 'lost_answer');
  await expect(broker.cancelOrder(lost.brokerOrderId)).rejects.toMatchObject(NO_ANSWER);
  expect((await broker.getOrder('lost'))?.status).toBe('cancelled');

  const late = await broker.placeOrder(entry({ clientOrderId: 'late' }));
  broker.misbehave('cancelOrder', 'late');
  await broker.cancelOrder(late.brokerOrderId);
  expect((await broker.getOrder('late'))?.status).toBe('accepted');
  clock.now = NEXT_DAY;
  expect((await broker.getOrder('late'))?.status).toBe('filled');
});

test('partly filled, then the rest at another price: two fills and their average', async () => {
  const { broker, clock } = at(OPEN);
  broker.fillAtMost('p1-entry', d('4'));
  await broker.placeOrder(entry({ qty: d('10'), limitPrice: d('425') }));
  expect(await broker.getOrder('p1-entry')).toMatchObject({ status: 'partially_filled', filledQty: d('4'), avgFillPrice: d('412.6') });
  clock.now = '2026-12-29T16:00:00Z';
  await broker.positions();
  broker.fillAtMost('p1-entry', d('10'));
  expect(await broker.getOrder('p1-entry')).toMatchObject({ status: 'filled', filledQty: d('10'), avgFillPrice: d('417.04') });
  expect((await broker.activities(OPEN)).map(a => a.qty)).toEqual([d('4'), d('6')]);
  expect(await broker.activities('2026-12-29T16:00:00Z')).toHaveLength(1);
});

test('silent, and saying everything twice', async () => {
  const { broker } = at(OPEN);
  await broker.placeOrder(entry());
  const reads = { account: () => broker.account(), positions: () => broker.positions(), clock: () => broker.clock(), asset: () => broker.asset('NOVA'), getOrder: () => broker.getOrder('p1-entry'), getOrderById: async () => broker.getOrderById((await broker.getOrder('p1-entry'))!.brokerOrderId), openOrders: () => broker.openOrders(), activities: () => broker.activities(OPEN) };
  for (const [call, read] of Object.entries(reads)) {
    broker.misbehave(call as keyof typeof reads, 'lost_answer');
    await expect(read(), call).rejects.toMatchObject(NO_ANSWER);
    await read(); // and the one after it answers
  }
  broker.misbehave('activities', 'twice');
  const [a, b, ...more] = await broker.activities(OPEN);
  expect([a, more]).toEqual([b, []]);
});

test('the same prices and calls give the same books, and nobody can change them from outside', async () => {
  const play = async (): Promise<unknown> => {
    const { broker, clock } = at(OPEN);
    (await broker.placeOrder(entry())).status = 'cancelled';
    clock.now = NEXT_DAY;
    return [await broker.getOrder('p1-entry'), await broker.account(), await broker.positions(), await broker.activities(OPEN)];
  };
  const first = await play();
  expect(await play()).toEqual(first);
  expect(first).toMatchObject([{ status: 'filled' }, {}, {}, {}]);
});
