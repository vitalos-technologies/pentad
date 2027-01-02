// RSK-021, RSK-030 to RSK-033: whatever Pentad holds has a stop, and nothing is ever sold twice.
import { expect, test, vi } from 'vitest';
import { bareNow, readBare, readLastBuy } from '../../src/broker/bare.ts';
import { approve } from '../../src/broker/decide.ts';
import { BrokerError } from '../../src/broker/broker.ts';
import type { FakeMarket } from '../../src/broker/fake.ts';
import { paidFor } from '../../src/broker/ledger.ts';
import { deskOf } from '../../src/broker/desk.ts';
import { ProviderClient } from '../../src/providers/client.ts';
import { makeEnv } from '../helpers.ts';
import { reconcile } from '../../src/broker/reconcile.ts';
import { minute } from '../../src/broker/round.ts';
import { keepStops, minutesWithout, settlePartFilledBuys, type StopEvent } from '../../src/broker/stops.ts';
import { needsStop, readGateState } from '../../src/broker/state.ts';
import { cancel, tick, watch } from '../../src/broker/watch.ts';
import { MORNING, all, bench, db, pid, quoted, type Bench, type Proposed, confirm } from './bench.ts';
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
const quotedEach = (prices: Record<string, bigint>, at: string): Bench['desk']['prices'] => ({ latest: async names => new Map(names.flatMap(n => (prices[n] === undefined ? [] : [[n, { price: prices[n], at }] as const]))) });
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

test('APP-262: each round writes down which holdings have no working stop-loss, and one that could not look writes nothing', async () => {
  const b = await holding(), row = async (): Promise<unknown> => { const [r] = await all<{ about: string; at: string }>('SELECT about, checked_at AS at FROM signals WHERE name = ?', `no_stop:${b.account}`); return r && [JSON.parse(r.about), r.at]; };
  const says = async (bare: unknown[], held = 1): Promise<void> => { expect(await row()).toEqual([{ held, bare }, b.clock.now]); };
  await says([{ symbol: 'NOVA', placing: true }]); // placed in this round, not yet seen at rest
  await wait(b, 1);
  await says([]);
  const open = vi.spyOn(b.broker, 'openOrders').mockResolvedValue([]);
  await wait(b, 1);
  await says([{ symbol: 'NOVA', placing: false }]);
  const before = await row();
  open.mockRejectedValue(new BrokerError('no_answer', 'no answer'));
  await wait(b, 1);
  expect(await row()).toEqual(before);
  open.mockRestore();
  const held = vi.spyOn(b.broker, 'positions').mockRejectedValue(new BrokerError('no_answer', 'no answer'));
  await wait(b, 1);
  expect(await row()).toEqual(before);
  held.mockRestore();
  await wait(b, 1);
  await says([]);
  b.clock.now = '2026-12-30T21:00:00Z'; // the day's stop has ended, and the next one is placed: no gap while New York is closed
  await tick(b.desk, b.account);
  await says([]);
});

test('APP-262: the first holding fills and can\'t be looked at: not known until a round has looked, and never "nothing is missing"', async () => {
  const b = await bench('2026-12-29T21:46:00Z', flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  const says = async (): Promise<unknown> => bareNow((await readBare(db, b.account).first<{ about: string; at: string }>()) ?? undefined, { openSince: null, boughtAt: await readLastBuy(db, b.account).first<string>('at') }, b.clock.now, 10 * 60_000);
  await order(b);
  expect(await says()).toEqual([]); // nothing is held yet
  b.clock.now = MORNING;
  const clock = vi.spyOn(b.broker, 'clock').mockRejectedValue(new BrokerError('no_answer', 'no answer'));
  await tick(b.desk, b.account);
  for (let i = 0; i < 4; i++) { expect(await says()).toBeNull(); await wait(b, 13); }
  clock.mockRestore();
  await wait(b, 2);
  expect(await says()).toEqual([]);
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

test('RSK-030: a name that has left the list while it is held keeps its stop, gets the next session\'s, and can still be sold', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-31T14:59:00Z', price: d('412.6') }]));
  await db.prepare("UPDATE universe_members SET valid_to = '2026-12-30' WHERE valid_to IS NULL").run();
  await db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('other', 'v2', 'OTHER', 'OTHER', 'us_equity', 'us', 1, '0.001', '2026-12-30')").run();
  try {
    await wait(b, 15);
    expect(await stops(b)).toMatchObject([{ status: 'accepted', qty: '9.895', stop: '379.6' }]);
    b.clock.now = '2026-12-30T21:00:00Z';
    await tick(b.desk, b.account);
    expect(await stops(b)).toMatchObject([{ status: 'expired' }, { status: 'accepted', qty: '9.895', stop: '379.6' }]);
    b.clock.now = '2026-12-31T15:00:00Z';
    await b.insert('equity_snapshots', { id: `left-${b.account}`, account_id: b.account, taken_at: '2026-12-30T21:00:00Z', session_date: '2026-12-30', reason: 'close', value_cents: 10_000_000, cash_cents: 10_000_000, invested_cents: 0, positions_json: '[]', created_at: '2026-12-30T21:00:30Z' });
    expect(await order(b, { side: 'sell', madeAt: '2026-12-30T21:42:00Z' })).toMatchObject({ outcome: 'accepted' });
    await wait(b, 2);
    expect([await b.broker.positions(), await b.broker.openOrders(), await isStopped(b)]).toEqual([[], [], undefined]);
  } finally {
    await db.prepare('DELETE FROM universe_members').run(); // the next bench builds its own
  }
});

test('a stop that is reached sells everything once, and the Owner is told', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-30T15:01:30Z', price: d('379') }]));
  await wait(b, 5);
  expect(await b.broker.positions()).toEqual([]);
  expect(await stops(b)).toMatchObject([{ status: 'filled' }]);
  expect(await all("SELECT kind, title, body FROM notifications WHERE account_id = ? ORDER BY rowid", b.account)).toEqual([{ kind: 'order_filled', title: 'NOVA order filled', body: '9.895 shares bought at $412.60' }, { kind: 'stop_sold', title: 'NOVA stop-loss sold', body: '9.895 shares sold at $379.00' }]);
});

test('a sale on the Owner\u2019s word is an order that filled, not a stop-loss that sold', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-30T15:02:30Z', price: d('412.6') }]));
  await order(b, { side: 'sell', madeAt: b.clock.now });
  await wait(b, 3);
  expect(await b.broker.positions()).toEqual([]);
  expect(await all('SELECT kind, title, body FROM notifications WHERE account_id = ? ORDER BY rowid DESC LIMIT 1', b.account)).toEqual([{ kind: 'order_filled', title: 'NOVA order filled', body: '9.895 shares sold at $412.60' }]);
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

const gaps = (b: Bench): Promise<unknown[]> => all("SELECT title, body FROM notifications WHERE account_id = ? AND title LIKE 'Pentad has no fresh price%' ORDER BY rowid", b.account);
test('RSK-031: a holding without a fresh price for ten minutes of trading: told once a day, and whether its stop-loss at Alpaca stands', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }])), none = { latest: async () => new Map() };
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await wait(b, 3);
  b.desk.prices = none;
  await wait(b, 10);
  expect(await gaps(b)).toEqual([]); // ten rounds are nine minutes and some seconds
  await wait(b, 1);
  expect(await gaps(b)).toEqual([{ title: 'Pentad has no fresh price for NOVA', body: 'Its stop-loss at Alpaca stands.' }]);
  await wait(b, 25);
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await wait(b, 1);
  b.desk.prices = { latest: () => Promise.reject(new Error('down')) }; // a second time on the same day is not told
  await wait(b, 15);
  expect(await gaps(b)).toHaveLength(1);

  // While the market is closed nothing counts, and the next session begins anew.
  b.clock.now = '2026-12-31T14:29:00Z';
  await wait(b, 10);
  expect(await gaps(b)).toHaveLength(1);
  await wait(b, 1);
  expect(await gaps(b)).toHaveLength(2);
});

test('RSK-031: a price that is too old is none, a gap of nine minutes is no news, also four times in a row', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  b.desk.prices = quoted(d('412.6'), '2026-12-30T15:00:00Z'); // the last trade, and none after it
  await wait(b, 25);
  expect(await gaps(b)).toEqual([]); // old from 15:15 on
  await wait(b, 1);
  expect(await gaps(b)).toHaveLength(1);

  // An evening like any other: the last trade grows old, and that is no news.
  const e = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  e.desk.prices = quoted(d('412.6'), '2026-12-30T20:59:00Z');
  e.clock.now = '2026-12-30T21:20:00Z';
  await wait(e, 25);
  expect(await gaps(e)).toEqual([]);
  expect(await all('SELECT about FROM signals WHERE name = ?', `price_gaps:${e.account}`)).toEqual([]); // nor is anything written, minute after minute

  const c = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  for (let i = 0; i < 4; i++) { c.desk.prices = { latest: async () => new Map() }; await wait(c, 9); c.desk.prices = quoted(d('412.6'), () => c.clock.now); await wait(c, 1); }
  expect(await gaps(c)).toEqual([]);
});

/** A share and a coin on Wednesday morning, each with its stop, and from now on no price of either. */
const twoSilent = async (): Promise<Bench> => {
  const b = await bench('2026-12-29T21:46:00Z', flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }], [{ at: '2026-12-29T21:40:00Z', price: d('183.5') }]));
  b.desk.prices = { latest: async names => new Map(names.map(s => [s, { price: s === 'NOVA' ? d('412.6') : d('183.5'), at: s === 'NOVA' && b.clock.now < '2026-12-30' ? '2026-12-29T20:59:00Z' : b.clock.now }])) };
  await order(b); await order(b, COIN);
  b.clock.now = MORNING;
  await tick(b.desk, b.account); await tick(b.desk, b.account);
  expect(await resting(b)).toHaveLength(2);
  b.desk.prices = { latest: async () => new Map() };
  return b;
};
const drop = async (b: Bench, symbol: string): Promise<void> => b.broker.cancelOrder((await b.broker.openOrders()).find(o => o.symbol === symbol)!.brokerOrderId);
test('RSK-031: several holdings without a price are one notice, and it names those without a working stop-loss', async () => {
  const b = await twoSilent();
  await drop(b, 'NOVA');
  b.broker.placeOrder = () => Promise.reject(new BrokerError('refused', 'x'));
  await wait(b, 11);
  expect(await gaps(b)).toEqual([{ title: 'Pentad has no fresh price for 2 holdings', body: "COIN/USD, NOVA. No stop-loss is working at Alpaca for NOVA. Look in Alpaca's own app." }]);
  const c = await twoSilent();
  await wait(c, 11);
  expect(await gaps(c)).toEqual([{ title: 'Pentad has no fresh price for 2 holdings', body: 'COIN/USD, NOVA. Their stop-losses at Alpaca stand.' }]);
});

test('RSK-031: "none is working" is never said when nobody can know: the list unread in that minute, a stop placed just then, or one sent without an answer', async () => {
  const unread = await twoSilent(), list = unread.broker.openOrders.bind(unread.broker);
  await wait(unread, 10);
  unread.broker.openOrders = () => Promise.reject(new Error('down'));
  await wait(unread, 1);
  unread.broker.openOrders = list;
  expect(await gaps(unread)).toEqual([{ title: 'Pentad has no fresh price for 2 holdings', body: "COIN/USD, NOVA. The stop-loss of COIN/USD, NOVA could not be checked. Look in Alpaca's own app." }]);

  const placed = await twoSilent();
  await wait(placed, 10);
  await drop(placed, 'NOVA');
  await wait(placed, 1); // this round places it again
  expect(await resting(placed)).toHaveLength(2);
  expect(await gaps(placed)).toMatchObject([{ body: "COIN/USD, NOVA. The stop-loss of NOVA could not be checked. Look in Alpaca's own app." }]);

  const silent = await twoSilent();
  await wait(silent, 10);
  await drop(silent, 'NOVA');
  silent.broker.placeOrder = () => Promise.reject(new BrokerError('no_answer', 'x'));
  await wait(silent, 1);
  expect(await gaps(silent)).toMatchObject([{ body: "COIN/USD, NOVA. The stop-loss of NOVA could not be checked. Look in Alpaca's own app." }]);
});

test('RSK-031: "stands" is said only of a stop-loss that covers the whole holding and is in order, also for shares that Pentad did not buy; without any stop those are not told', async () => {
  const theirs = async (covered: string | null, status?: 'cancelled'): Promise<unknown[]> => {
    const b = await holding({ prices: { ...flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]).prices, WHOL: [{ at: '2026-12-29T14:30:00Z', price: d('10') }] } });
    b.broker.outside({ kind: 'fill', symbol: 'WHOL', side: 'buy', qty: d('10'), price: d('10'), amountCents: -10_000n });
    if (covered) await b.broker.placeOrder({ clientOrderId: 'their-own', symbol: 'WHOL', assetClass: 'us_equity', purpose: 'stop', qty: d(covered), stopPrice: d('0.5') });
    b.desk.prices = quotedEach({ NOVA: d('412.6') }, '2026-12-30T15:30:00Z');
    b.clock.now = '2026-12-30T15:15:00Z';
    if (status) { const list = b.broker.openOrders.bind(b.broker); b.broker.openOrders = async () => (await list()).map(o => (o.symbol === 'WHOL' ? { ...o, status } : o)); }
    await wait(b, 11);
    return gaps(b);
  };
  expect(await theirs('1')).toEqual([{ title: 'Pentad has no fresh price for WHOL', body: "At Alpaca a stop-loss covers only 1 of 10 WHOL. Look in Alpaca's own app." }]);
  expect(await theirs('10')).toEqual([{ title: 'Pentad has no fresh price for WHOL', body: 'Its stop-loss at Alpaca stands.' }]);
  expect(await theirs(null)).toEqual([]);
  expect(await theirs('10', 'cancelled')).toEqual([]); // still on the list, and over

  // What is left of a coin below its step is in no order: its stop covers all that can be sold.
  const speck = await twoSilent(), held = speck.broker.positions.bind(speck.broker);
  speck.broker.positions = async () => (await held()).map(p => (p.symbol === 'COIN/USD' ? { ...p, qty: p.qty + d('0.00005') } : p));
  await wait(speck, 11);
  expect(await gaps(speck)).toMatchObject([{ body: 'COIN/USD, NOVA. Their stop-losses at Alpaca stand.' }]);

  // Ours, for all of it, but at a price that somebody changed in the app, again and again.
  const b = await twoSilent(), list = b.broker.openOrders.bind(b.broker);
  b.broker.openOrders = async () => (await list()).map(o => (o.symbol === 'NOVA' ? { ...o, stopPrice: d('20') } : o));
  await wait(b, 11);
  expect(await gaps(b)).toMatchObject([{ body: "COIN/USD, NOVA. The stop-loss of NOVA could not be checked. Look in Alpaca's own app." }]);
});

test('RSK-031: a name that was told today is left out when another one follows', async () => {
  const b = await twoSilent();
  b.desk.prices = { latest: async names => new Map(names.filter(n => n !== 'NOVA').map(n => [n, { price: d('183.5'), at: b.clock.now }])) };
  await wait(b, 11);
  b.desk.prices = { latest: async () => new Map() };
  await wait(b, 11);
  expect((await gaps(b) as { title: string }[]).map(n => n.title)).toEqual(['Pentad has no fresh price for NOVA', 'Pentad has no fresh price for COIN/USD']);
});

test('DAT-014: the software stop sells on the desk\'s own price, which comes from the snapshot endpoint, one call for all names and kept for a minute', async () => {
  const b = await bench('2026-12-29T21:46:00Z', { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }] } }), id = pid(), shown = await b.propose(id);
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  b.clock.now = MORNING;
  const asked: URL[] = [], now = (): number => Date.parse(b.clock.now), live = { ...makeEnv({ DATA_SOURCE: 'live' }), DB: db };
  const transport = async (request: Request): Promise<Response> => { asked.push(new URL(request.url)); return Response.json({ NOVA: { latestTrade: { p: 350, t: b.clock.now } }, WHOL: { latestTrade: { p: 10, t: b.clock.now } } }); };
  const desk = { ...b.desk, prices: deskOf({ DB: db, TRADING_MODE: 'paper' }, b.broker, () => new ProviderClient(live, { transport, clock: { now, sleep: async ms => { b.clock.now = new Date(now() + ms).toISOString(); } }, patienceMs: 20_000 }), now).prices };
  // Far under the stop at $379.60 before there is one: only a price can sell it.
  await desk.prices.latest(['NOVA', 'WHOL']);
  await tick(desk, b.account);
  expect(asked.map(u => [u.pathname, u.searchParams.get('symbols')])).toEqual([['/v2/stocks/snapshots', 'NOVA,WHOL']]);
  expect([(await b.broker.activities('2026-12-29T00:00:00Z')).map(a => [a.kind, a.side, a.qty]), await b.broker.positions()]).toEqual([[['fill', 'buy', d('9.895')], ['fill', 'sell', d('9.895')]], []]);
});

test('DAT-014: a holding whose name Alpaca refuses costs no other holding its price: the other is still sold under its stop', async () => {
  const b = await bench('2026-12-29T21:46:00Z', { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }], WHOL: [{ at: '2026-12-29T14:30:00Z', price: d('10') }] } });
  b.desk.prices = quotedEach({ NOVA: d('412.6'), WHOL: d('10') }, '2026-12-29T20:59:00Z');
  await order(b); await order(b, { symbol: 'WHOL', qty: '10', limit: '10.03', stop: '9.2', reference: '10' });
  b.clock.now = MORNING;
  const now = (): number => Date.parse(b.clock.now), live = { ...makeEnv({ DATA_SOURCE: 'live' }), DB: db }, asked: string[] = [];
  const transport = async (request: Request): Promise<Response> => {
    const names = new URL(request.url).searchParams.get('symbols')!;
    asked.push(names);
    return names.split(',').includes('WHOL') ? Response.json({ message: 'invalid symbol: WHOL' }, { status: 400 }) : Response.json({ NOVA: { latestTrade: { p: 350, t: b.clock.now } } });
  };
  const desk = { ...b.desk, prices: deskOf({ DB: db, TRADING_MODE: 'paper' }, b.broker, () => new ProviderClient(live, { transport, clock: { now, sleep: async ms => { b.clock.now = new Date(now() + ms).toISOString(); } }, patienceMs: 20_000 }), now).prices };
  await tick(desk, b.account);
  expect(asked).toEqual(['NOVA,WHOL', 'NOVA']);
  expect((await b.broker.positions()).map(p => p.symbol)).toEqual(['WHOL']);
  expect(await resting(b)).toEqual([['WHOL', 'sell', 'stop', d('10')]]); // its own stop-loss at Alpaca stands
});

test('RSK-021: with trading stopped a holding under its stop, and with none resting, is still sold; one above its stop is not', async () => {
  for (const [price, held] of [['370', []], ['412.6', [{ symbol: 'NOVA', qty: d('9.895') }]]] as const) {
    const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-30T15:30:00Z', price: d(price) }]));
    for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId); // in the broker's own app
    await b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: b.clock.now });
    b.clock.now = '2026-12-30T15:31:00Z';
    await wait(b, 3);
    expect(await b.broker.positions(), price).toMatchObject(held);
    expect((await b.broker.positions()).length, price).toBe(held.length);
    expect((await stops(b)).at(-1), price).toMatchObject({ type: held.length ? 'stop' : 'market' });
  }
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
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d(n === 'NOVA' ? '412.6' : '183.5'), at: b.clock.now }])) };
  expect(await approve(b.desk, other)).toMatchObject({ checked: { ok: false, reasons: ['NOVA has no working stop-loss, so buying waits.'] } });
  expect(await settlePartFilledBuys(b.desk, { accountId: b.account })).toEqual({ items: 1, dropped: 0, costMicroUsd: 0, note: null });
  expect(await stops(b)).toMatchObject([{ qty: '4', status: 'accepted' }]);
  expect(await approve(b.desk, other)).toMatchObject({ checked: { ok: true } });
});

test('RSK-030: no working stop: said at once, tried again every minute, and after ten minutes trading stops', async () => {
  const b = await holding(), place = b.broker.placeOrder.bind(b.broker);
  await wait(b, 11); // it has worked for ten minutes
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId); // in the broker's own app
  b.broker.placeOrder = async () => { throw Object.assign(new Error('x'), { name: 'BrokerError' }); };
  b.broker.getOrder = ((get) => async (id: string) => (id.endsWith('stop-2') ? null : get(id)))(b.broker.getOrder.bind(b.broker));
  await wait(b, 1);
  expect(await titles(b)).toContain('NOVA has no stop-loss');
  await wait(b, 8);
  expect(await isStopped(b)).toBeUndefined();
  await wait(b, 1);
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'no_stop' });
  expect((await titles(b)).filter(t => t !== 'NOVA order filled')).toEqual(['NOVA has no stop-loss', 'Trading stopped']);
  // RSK-021: with the switch on the stop still goes out as soon as the broker takes it.
  b.broker.placeOrder = place;
  await wait(b, 2);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
});

const alarms = async (b: Bench): Promise<number> => (await titles(b)).filter(t => t === 'NOVA has no stop-loss').length;
const attempts = async (b: Bench): Promise<number> => (await stops(b)).length;

test('ALR-009: a holding without a stop while trading is stopped already is told once, whatever the reason says from one minute to the next', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  await b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: b.clock.now });
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  const [stop] = await b.broker.openOrders();
  await b.broker.cancelOrder(stop!.brokerOrderId);
  b.broker.placeOrder = () => Promise.reject(new BrokerError('no_answer', 'x'));
  const told = async (): Promise<string[]> => (await all<{ body: string }>("SELECT body FROM notifications WHERE account_id = ? AND title = 'There is something else to look at'", b.account)).map(r => r.body);
  await wait(b, 14);
  // Trading is stopped already, so it does not say that it will be.
  expect(await all("SELECT body FROM notifications WHERE account_id = ? AND title = 'NOVA has no stop-loss'", b.account)).toEqual([{ body: 'Alpaca has not answered. Pentad keeps trying. Trading is stopped already.' }]);
  expect(await told()).toEqual(['NOVA had no working stop-loss for 10 minutes. Trading was stopped already.']);
  b.broker.outside({ kind: 'other', symbol: 'NOVA', side: null, qty: d('5'), price: null, amountCents: null }, false); // now it is the number that nobody can explain
  await wait(b, 14);
  expect(await all("SELECT 1 FROM notifications WHERE account_id = ? AND body LIKE 'The number held changed%'", b.account)).toHaveLength(1);
  expect(await told()).toHaveLength(1);
});

test('RSK-030: a broker that takes each stop and turns it down a moment later: told once, stopped after ten minutes, and not a new row a minute', async () => {
  // Without the rule about two refusals in a row (RSK-022), which stops trading sooner.
  const wait = async (b: Bench, minutes: number): Promise<void> => { for (let i = 0; i < minutes; i++) { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await watch(b.desk, b.account); await keepStops(b.desk, b.account); } };
  const b = await bench('2026-12-29T21:46:00Z', flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  await order(b);
  b.clock.now = MORNING;
  for (let i = 0; i < 100; i++) b.broker.misbehave('placeOrder', 'rejected');
  await tick(b.desk, b.account);
  expect(await alarms(b)).toBe(0); // the first one is on its way
  await wait(b, 9);
  expect([await alarms(b), await isStopped(b)]).toEqual([1, undefined]);
  await wait(b, 2);
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'no_stop' });
  await wait(b, 49);
  expect(await alarms(b)).toBe(1);
  expect(await attempts(b)).toBeLessThan(16);
  b.broker.behave();
  await wait(b, 7);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
}, 30_000);

test('RSK-030: a stop closed at the broker that cannot be read does not count as working, for the alarm nor for a new buy', async () => {
  for (const part of [false, true]) {
    const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, ...(part ? [{ at: '2026-12-30T15:01:30Z', price: d('379') }] : [])]));
    const [stop] = await b.broker.openOrders();
    if (part) b.broker.fillAtMost(stop!.clientOrderId, d('4'));
    await wait(b, 1);
    if (part) { b.clock.now = '2026-12-30T15:01:40Z'; await b.broker.positions(); }
    await b.broker.cancelOrder(stop!.brokerOrderId);
    if (part) vi.spyOn(b.broker, 'activities').mockRejectedValue(new Error('down'));
    else b.broker.getOrder = ((get) => async (id: string) => { if (id === stop!.clientOrderId) throw new Error('down'); return get(id); })(b.broker.getOrder.bind(b.broker));
    await wait(b, 1);
    expect(await alarms(b), String(part)).toBe(1);
    expect((await readGateState(b.desk, b.account)).withoutStop, String(part)).toEqual(['NOVA']);
    await wait(b, 11);
    expect(await isStopped(b), String(part)).toEqual({ state: 'on', cause: 'no_stop' });
  }
}, 30_000);

test('RSK-030: a stop changed at the broker under its own name protects nothing: told, no new buy, and trading stops after ten minutes', async () => {
  const other = [{ qty: d('4.9475') }, { qty: d('1') }, { stopPrice: d('1') }, { side: 'buy' }, { type: 'stop_limit', limitPrice: d('900') }, { type: 'limit', stopPrice: null, limitPrice: d('900') }, { symbol: 'WHOL' }, { status: 'cancelled' }] as const;
  for (const change of other) {
    const b = await holding(), open = b.broker.openOrders.bind(b.broker), what = JSON.stringify(change, (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v));
    await wait(b, 1);
    b.broker.openOrders = async () => (await open()).map(o => ({ ...o, ...change }));
    await wait(b, 1);
    expect((await readGateState(b.desk, b.account)).withoutStop, what).toEqual(['NOVA']);
    if (what.includes('cancelled')) continue; // said to be open and closed at once: nothing to put right
    await wait(b, 3);
    // Ours, so it was put right twice; then it is for the Owner.
    expect([(await stops(b)).length, (await titles(b)).filter(t => t === 'Check NOVA\'s stop-loss').length, (await resting(b)).length], what).toEqual([3, 1, 1]);
    await wait(b, 11);
    expect(await isStopped(b), what).toEqual({ state: 'on', cause: 'no_stop' });
  }
}, 30_000);

/** The broker drops whatever stop rests, at each of these minutes. */
const said = async (b: Bench): Promise<[string, string][]> => (await all<{ title: string; body: string }>("SELECT title, body FROM notifications WHERE account_id = ? AND kind <> 'order_filled' ORDER BY rowid", b.account)).map(r => [r.title, r.body]);
test('ALR-013: a share without a stop-loss a quarter of an hour after the close is told that evening, once for all names, and once more when it has one again', async () => {
  const b = await holding(), place = vi.spyOn(b.broker, 'placeOrder'), list = b.broker.openOrders.bind(b.broker);
  await wait(b, 1);
  b.clock.now = '2026-12-30T21:00:00Z';
  // Alpaca takes the next one and does not show it: nothing is wrong with the order, so nothing else tells of it.
  const open = vi.spyOn(b.broker, 'openOrders').mockImplementation(async () => (await list()).filter(o => o.type !== 'stop'));
  await tick(b.desk, b.account);
  expect(place).toHaveBeenCalledTimes(1);
  await wait(b, 14);
  expect(await said(b)).toEqual([]);
  await wait(b, 2);
  const told = ["NOVA has no stop-loss for the next session", "Alpaca does not show it as open. Pentad keeps trying until New York opens. To be safe, look in Alpaca's own app."];
  expect(await said(b)).toEqual([told]);
  await wait(b, 90);
  expect(await said(b)).toEqual([told]);
  expect(await isStopped(b)).toBeUndefined(); // the ten minutes that stop trading count only while New York is open
  open.mockRejectedValue(new BrokerError('no_answer', 'no answer'));
  await wait(b, 2);
  expect(await said(b)).toEqual([told]); // not known is not "in place again"
  open.mockRestore();
  await wait(b, 2);
  expect(await said(b)).toEqual([told, ['Stop-losses are in place again', 'Alpaca shows one for every share that needs one.']]);
  // The same night it is hidden once more: what was said last is no longer so, and that is told, once.
  const again = vi.spyOn(b.broker, 'openOrders').mockImplementation(async () => (await list()).filter(o => o.type !== 'stop'));
  await wait(b, 14);
  expect(await said(b)).toHaveLength(2);
  await wait(b, 30);
  expect((await said(b)).slice(2)).toEqual([told]);
  again.mockRestore();
  await wait(b, 2);
  expect((await said(b)).slice(3)).toEqual([['Stop-losses are in place again', 'Alpaca shows one for every share that needs one.']]);
});

test('ALR-013: on an evening like any other nothing is said, nor of a list that cannot be read', async () => {
  const b = await holding();
  await wait(b, 1);
  b.clock.now = '2026-12-30T21:00:00Z';
  await tick(b.desk, b.account);
  await wait(b, 30);
  const open = vi.spyOn(b.broker, 'openOrders').mockRejectedValue(new BrokerError('no_answer', 'no answer'));
  await wait(b, 30);
  expect(open).toHaveBeenCalled();
  expect((await said(b)).filter(([t]) => t.includes('next session') || t.includes('again'))).toEqual([]);
});

test('ALR-014: a stop-loss cancelled at Alpaca is told at once, whoever did it, once an hour at most; the next one is placed as before', async () => {
  const b = await holding(), title = "NOVA's stop-loss was cancelled at Alpaca";
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await wait(b, 1);
  const cancel = async (): Promise<void> => { for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId); await wait(b, 1); };
  await cancel();
  expect(await said(b)).toEqual([[title, 'Pentad is placing a new one.']]);
  expect(await stops(b)).toMatchObject([{ status: 'cancelled' }, { status: 'accepted', stop: '379.6' }]);
  await wait(b, 20);
  await cancel();
  expect((await said(b)).filter(([t]) => t === title)).toHaveLength(1);
  await wait(b, 45);
  await cancel();
  expect((await said(b)).filter(([t]) => t === title)).toHaveLength(2);
  expect(await isStopped(b)).toBeUndefined();
});

test('ALR-014: a stop-loss that Pentad itself cancels, for a sale or a split, and one that ends with its day are not told', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  await wait(b, 1);
  await order(b, { side: 'sell', madeAt: '2026-12-29T21:42:00Z' });
  await wait(b, 2);
  expect(await said(b)).toEqual([]);
  const c = await holding();
  await wait(c, 1);
  c.clock.now = '2026-12-30T21:00:00Z';
  await tick(c.desk, c.account);
  await wait(c, 3);
  expect(await said(c)).toEqual([]);
});

const dropping = async (b: Bench, minutes: number, drops: (minute: number) => boolean): Promise<void> => {
  for (let i = 1; i <= minutes; i++) { if (drops(i)) for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId); await wait(b, 1); }
};
test('RSK-030: a broker that drops each stop soon after it was seen: the minutes add up, the Owner is told once, and trading stops', async () => {
  for (const every of [2, 3, 5]) {
    const b = await holding();
    await dropping(b, 40, i => i % every === 0);
    expect([await alarms(b), await isStopped(b)], String(every)).toEqual([1, { state: 'on', cause: 'no_stop' }]);
  }
}, 30_000);

test('RSK-030: a gap of a minute with a good stop after it is forgotten once that stop has worked for ten minutes', async () => {
  const b = await holding();
  await dropping(b, 240, i => i % 15 === 0); // sixteen gaps
  expect(await isStopped(b)).toBeUndefined();
}, 30_000);

test('RSK-030: the next time without a stop, after one that worked for ten minutes, starts a new count and a new notice', async () => {
  const b = await holding(), open = b.broker.openOrders.bind(b.broker);
  b.desk.prices = quoted(d('412.6'), () => b.clock.now); // so that only the list is what goes missing
  for (let i = 0; i < 2; i++) {
    await wait(b, 12);
    b.broker.openOrders = () => Promise.reject(new Error('down'));
    await wait(b, 8);
    b.broker.openOrders = open;
    await wait(b, 8);
  }
  expect([(await titles(b)).filter(t => t !== 'NOVA order filled'), await isStopped(b)]).toEqual([['Stop-losses could not be checked', 'Stop-losses could not be checked'], undefined]);
}, 30_000);

test('the list of open orders cannot be read: said once for the account and only from the second round, and trading stops after ten minutes', async () => {
  const b = await holding(), open = b.broker.openOrders.bind(b.broker);
  b.desk.prices = quoted(d('412.6'), () => b.clock.now); // so that only the list is what goes missing
  await wait(b, 12);
  b.broker.openOrders = () => Promise.reject(new Error('down'));
  await wait(b, 1);
  b.broker.openOrders = open;
  await wait(b, 1);
  expect(await titles(b)).toEqual(['NOVA order filled']); // one lost round is no news
  await wait(b, 12);
  b.broker.openOrders = () => Promise.reject(new Error('down'));
  await wait(b, 8);
  expect([await titles(b), await isStopped(b)]).toEqual([['NOVA order filled', 'Stop-losses could not be checked'], undefined]);
  await wait(b, 3);
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'no_stop' });
}, 30_000);

test('a list of open orders that fails now and then: the Owner is warned before trading stops, also when it fails from the first round after the stop', async () => {
  for (const every of [2, 3, 6]) {
    const b = await holding(), open = b.broker.openOrders.bind(b.broker);
    let warned = 0, minutes = 0;
    while (!(await isStopped(b)) && minutes < 90) {
      minutes++;
      b.broker.openOrders = minutes % every === 1 % every ? () => Promise.reject(new Error('down')) : open;
      await wait(b, 1);
      if (!warned && (await titles(b)).includes('Stop-losses could not be checked')) warned = minutes;
    }
    expect([await isStopped(b), warned > 0 && warned <= every + 2, (await titles(b)).filter(t => t === 'Stop-losses could not be checked').length], `${every}: ${warned} of ${minutes}`).toEqual([{ state: 'on', cause: 'no_stop' }, true, 1]);
  }
}, 30_000);

test('the keeper gives way when the journal moved after it looked', async () => {
  const b = await holding();
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  const clock = b.broker.clock.bind(b.broker), place = vi.spyOn(b.broker, 'placeOrder');
  await watch(b.desk, b.account);
  b.broker.clock = async () => { await b.insert('owner_actions', { id: pid(), account_id: b.account, action: 'confirm', subject_kind: 'proposal', subject_id: 'x', created_at: b.clock.now }); return clock(); };
  await keepStops(b.desk, b.account);
  expect(place).not.toHaveBeenCalled();
});

test('a stop that is selling at this moment is left alone', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-30T15:01:30Z', price: d('379') }]));
  b.broker.fillAtMost((await b.broker.openOrders())[0]!.clientOrderId, d('4'));
  await wait(b, 1);
  b.clock.now = '2026-12-30T15:02:00Z';
  const cancelled = vi.spyOn(b.broker, 'cancelOrder'), place = vi.spyOn(b.broker, 'placeOrder');
  await keepStops(b.desk, b.account); // before `watch` has its fills
  expect([cancelled.mock.calls.length, place.mock.calls.length]).toEqual([0, 0]);
});

test('no new stop goes out while the old one is still being cancelled', async () => {
  const b = await holding(), place = vi.spyOn(b.broker, 'placeOrder');
  await wait(b, 1);
  b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', price: d('412.6'), amountCents: 0n, qty: d('2') });
  b.broker.misbehave('cancelOrder', 'lost_request');
  await wait(b, 1);
  expect([place.mock.calls.length, await resting(b)]).toEqual([0, [['NOVA', 'sell', 'stop', d('9.895')]]]);
  await wait(b, 1);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('7.895')]]);
});

test('RSK-021: the switch does not cancel a stop, not even for a moment', async () => {
  const b = await holding(), cancelled = vi.spyOn(b.broker, 'cancelOrder');
  await b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: b.clock.now });
  await wait(b, 2);
  expect(cancelled).not.toHaveBeenCalled();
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

test('RSK-030: a fill of the buy that the journal learns of after the stop was placed: the stop follows for all that is held', async () => {
  const b = await holding(), positions = b.broker.positions.bind(b.broker), [entry] = await all<{ id: string }>("SELECT id FROM orders WHERE account_id = ? AND purpose = 'entry'", b.account);
  b.clock.now = '2026-12-30T15:05:00Z';
  await b.insert('fills', { id: pid(), order_id: entry!.id, broker_fill_id: pid(), qty: '2', price: '412.6', amount_cents: 82_520, filled_at: b.clock.now, created_at: b.clock.now });
  await b.insert('order_events', { id: pid(), order_id: entry!.id, status: 'filled', filled_qty: '11.895', avg_fill_price: '412.6', created_at: b.clock.now });
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: d('11.895') }));
  taken(b);
  await wait(b, 1);
  expect(vi.mocked(b.broker.placeOrder).mock.calls.map(([o]) => o)).toMatchObject([{ purpose: 'stop', qty: d('11.895') }]);
  expect((await titles(b)).filter(t => t.includes('stop-loss'))).toEqual([]); // nobody changed it, and it was replaced within the minute
  expect(await all("SELECT s.note FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'stop' AND s.status = 'cancelled'", b.account)).toEqual([{ note: 'its size or price had changed' }]); // by Pentad, and not one of the two that somebody may change at Alpaca
});

test('RSK-033, RSK-032: after a split the stop follows in number and price; otherwise it never moves down', async () => {
  const b = await holding(), positions = b.broker.positions.bind(b.broker), activities = b.broker.activities.bind(b.broker);
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: p.qty * 2n, price: p.price! / 2n }));
  b.broker.activities = async from => [...await activities(from), { id: 'split', kind: 'split', at: MORNING, symbol: 'NOVA', brokerOrderId: null, side: null, qty: null, price: null, amountCents: null }];
  b.clock.now = '2026-12-31T14:31:00Z';
  b.desk.prices = quoted(d('206.3'), () => b.clock.now);
  const place = vi.spyOn(b.broker, 'placeOrder').mockImplementation(async o => ({ brokerOrderId: 'after-split', clientOrderId: o.clientOrderId, symbol: o.symbol, side: 'sell', type: 'stop', timeInForce: 'day', limitPrice: null, stopPrice: null, qty: o.qty, status: 'accepted', filledQty: 0n, avgFillPrice: null, submittedAt: MORNING, reason: null }));
  await tick(b.desk, b.account);
  expect(place).not.toHaveBeenCalled(); // the broker's row says that there was a split, and not of what size
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] }) };
  await wait(b, 1);
  expect(place.mock.calls).toMatchObject([[{ purpose: 'stop', qty: d('19.79'), stopPrice: d('189.8') }]]);

  const c = await holding();
  await c.desk.db.prepare("INSERT INTO orders (id, account_id, parent_order_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, stop_price, created_at) SELECT id || '-high', account_id, id, id || '-high', broker, mode, symbol, 'sell', 'stop', 'stop', 'day', qty, '390', '2026-12-30T15:00:30Z' FROM orders WHERE account_id = ? AND purpose = 'entry'").bind(c.account).run();
  await c.desk.db.prepare("INSERT INTO order_events (id, order_id, status, created_at) SELECT id, id, 'expired', created_at FROM orders WHERE account_id = ? AND id LIKE '%-high'").bind(c.account).run();
  await wait(c, 1);
  expect((await stops(c)).at(-1)).toMatchObject({ stop: '390', status: 'accepted' });
});

/** NOVA's shares have doubled and its price has halved, as the broker shows them. */
const splitInTwo = (b: Bench): void => {
  const positions = b.broker.positions.bind(b.broker);
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: p.qty * 2n, price: p.price! / 2n }));
  b.desk.prices = quoted(d('206.3'), () => b.clock.now);
};
/** Every order the broker is given, taken and left resting. */
const taken = (b: Bench): ReturnType<typeof vi.spyOn> => vi.spyOn(b.broker, 'placeOrder').mockImplementation(async o => ({ brokerOrderId: `t-${o.clientOrderId}`, clientOrderId: o.clientOrderId, symbol: o.symbol, side: 'sell', type: 'stop', timeInForce: 'day', limitPrice: null, stopPrice: null, qty: o.qty, status: 'accepted', filledQty: 0n, avgFillPrice: null, submittedAt: MORNING, reason: null }));

test('RSK-033: a split that nothing lists yet: the old stop goes, nothing is sold at the old price, and trading stops after ten minutes', async () => {
  const b = await holding();
  b.clock.now = '2026-12-30T21:00:00Z';
  await tick(b.desk, b.account); // Thursday's stop rests
  splitInTwo(b);
  b.clock.now = '2026-12-31T14:29:30Z';
  const place = taken(b);
  await wait(b, 1);
  expect([await resting(b), (await titles(b)).at(-1)]).toEqual([[], 'NOVA has no stop-loss']);
  expect(await all("SELECT body FROM notifications WHERE account_id = ? ORDER BY rowid DESC LIMIT 1", b.account)).toEqual([{ body: 'The number held changed and nothing explains it yet. Pentad keeps trying. After 10 minutes of trading without one, all trading stops.' }]);
  await wait(b, 10);
  expect(place).not.toHaveBeenCalled();
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'no_stop' });
  // The provider's list knows it now.
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-30', factor: 3, kind: 'forward_split' }, { exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] }) }; // the first was before the buy
  await wait(b, 1);
  expect(place.mock.calls).toMatchObject([[{ purpose: 'stop', qty: d('19.79'), stopPrice: d('189.8') }]]);
});

/** Which names' prices the minute's rounds ask for. */
const askedFor = (b: Bench): string[][] => { const asked: string[][] = [], { prices } = b.desk; b.desk.prices = { latest: names => { asked.push([...names].sort()); return prices.latest(names); } }; return asked; };
test('DAT-014: while New York is closed a round asks for no share\'s price, on a short day too; a coin\'s goes on, and a share\'s begins again five minutes before the opening', async () => {
  const b = await bench('2026-12-29T21:46:00Z', { ...flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }], [{ at: '2026-12-29T21:40:00Z', price: d('183.5') }]), sessions: [
    { open: '2026-12-29T14:30:00Z', close: '2026-12-29T21:00:00Z' }, { open: '2026-12-30T14:30:00Z', close: '2026-12-30T18:00:00Z' }, { open: '2026-12-31T14:30:00Z', close: '2026-12-31T21:00:00Z' }, { open: '2027-01-04T14:30:00Z', close: '2027-01-04T21:00:00Z' }] });
  b.desk.prices = { latest: async names => new Map(names.map(s => [s, { price: s === 'NOVA' ? d('412.6') : d('183.5'), at: b.clock.now }])) };
  await order(b); await order(b, COIN);
  b.clock.now = MORNING;
  await wait(b, 1);
  expect(await resting(b)).toHaveLength(2);
  const asked = askedFor(b), at = async (now: string): Promise<string[]> => { b.clock.now = now; asked.length = 0; await keepStops(b.desk, b.account); return asked.flat(); };
  expect(await at('2026-12-30T17:59:00Z')).toEqual(['COIN/USD', 'NOVA']);
  expect(await at('2026-12-30T18:00:00Z')).toEqual(['COIN/USD']); // the short day is over
  expect(await at('2026-12-31T14:24:00Z')).toEqual(['COIN/USD']);
  expect(await at('2026-12-31T14:25:00Z')).toEqual(['COIN/USD', 'NOVA']);
  expect(await at('2026-12-31T14:30:00Z')).toEqual(['COIN/USD', 'NOVA']);
  expect(await at('2027-01-01T15:00:00Z')).toEqual(['COIN/USD']); // New Year's Day, a Friday
  expect(await at('2027-01-04T14:25:00Z')).toEqual(['COIN/USD', 'NOVA']);
  expect(await titles(b)).not.toContain('Pentad has no fresh price for NOVA');
});

test('DAT-014: with the broker\'s clock unread a round asks for every price, as while it is open', async () => {
  const b = await holding(), asked = askedFor(b);
  b.clock.now = '2026-12-30T23:00:00Z';
  b.broker.clock = () => Promise.reject(new Error('down'));
  await keepStops(b.desk, b.account);
  expect(asked).toEqual([['NOVA']]);
});

test('RSK-030, RSK-033: overnight a missing stop comes back, and a split gets its new one, without any price of the share', async () => {
  const b = await holding(), asked = askedFor(b);
  b.clock.now = '2026-12-30T21:00:00Z';
  await wait(b, 1);
  await drop(b, 'NOVA'); // in the broker's own app, after the close
  await wait(b, 2);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] }) };
  splitInTwo(b);
  await drop(b, 'NOVA');
  const place = taken(b), after = askedFor(b);
  await wait(b, 1);
  expect(place.mock.calls).toMatchObject([[{ purpose: 'stop', qty: d('19.79'), stopPrice: d('189.8') }]]);
  expect(after).toEqual([]);
  expect(asked).toEqual([]);
});

test('RSK-030: Alpaca\'s clock and its calendar differ about New York\'s hours: the Owner is told once a day for each direction, and the calendar is asked once a day', async () => {
  const b = await holding(), says = (isOpen: boolean): void => { b.broker.clock = async () => ({ at: b.clock.now, isOpen, nextOpen: '2027-01-05T14:30:00Z', nextClose: '2027-01-05T21:00:00Z' }); };
  const on = vi.spyOn(b.desk.sessions, 'on'), told = async (): Promise<string[]> => (await titles(b)).filter(t => t.startsWith('Alpaca says'));
  const at = async (now: string): Promise<string[]> => { b.clock.now = now; await keepStops(b.desk, b.account); return told(); };
  expect(await at('2026-12-30T15:00:00Z')).toEqual([]);
  says(false);
  expect(await at('2026-12-30T14:34:00Z')).toEqual([]); // so near to the opening the two may differ
  expect(await at('2026-12-30T15:10:00Z')).toEqual(['Alpaca says New York is closed']);
  expect(await at('2026-12-30T16:10:00Z')).toHaveLength(1);
  says(true);
  expect(await at('2026-12-30T21:04:00Z')).toHaveLength(1);
  expect(await at('2026-12-30T21:06:00Z')).toEqual(['Alpaca says New York is closed', 'Alpaca says New York is open']);
  expect(await at('2026-12-30T22:06:00Z')).toHaveLength(2);
  expect(on).not.toHaveBeenCalled(); // it was asked in this day's first round
  expect((await at('2027-01-01T15:10:00Z')).slice(2)).toEqual(['Alpaca says New York is open']); // New Year's Day
  says(false);
  // A clock an hour out: the harmless direction in the morning does not use up the word about the other one.
  says(true);
  expect((await at('2027-01-04T13:45:00Z')).slice(3)).toEqual(['Alpaca says New York is open']);
  says(false);
  expect((await at('2027-01-04T20:15:00Z')).slice(4)).toEqual(['Alpaca says New York is closed']);
  expect(on.mock.calls).toEqual([['2027-01-01'], ['2027-01-04']]);
});

test('RSK-030: within five minutes of an opening and of a close, before and after, the clock and the calendar may differ; an error in comparing them holds up no stop', async () => {
  for (const [now, isOpen, told] of [
    ['14:24:00', true, 1], ['14:26:00', true, 0], ['14:34:00', false, 0], ['14:36:00', false, 1], ['20:54:00', false, 1], ['20:56:00', false, 0], ['21:04:00', true, 0], ['21:06:00', true, 1],
  ] as const) {
    const b = await holding();
    b.clock.now = `2026-12-30T${now}Z`;
    b.broker.clock = async () => ({ at: b.clock.now, isOpen, nextOpen: '2026-12-31T14:30:00Z', nextClose: '2026-12-31T21:00:00Z' });
    await keepStops(b.desk, b.account);
    expect((await titles(b)).filter(t => t.startsWith('Alpaca says')), now).toHaveLength(told);
  }
  const b = await holding();
  await db.prepare("UPDATE signals SET about = 'x' WHERE name = ?").bind(`market_day:${b.account}`).run(); // cannot be read
  expect(await keepStops(b.desk, b.account)).toEqual({ kept: 1, missing: [], unread: 0 });
});

test('RSK-030: on a holiday and after a short day nothing is said, and a calendar that cannot be read says nothing and is asked for again after a quarter of an hour', async () => {
  const b = await holding(), told = async (): Promise<string[]> => (await titles(b)).filter(t => t.startsWith('Alpaca says'));
  b.broker.clock = async () => ({ at: b.clock.now, isOpen: false, nextOpen: '2027-01-04T14:30:00Z', nextClose: '2027-01-04T21:00:00Z' });
  const at = async (now: string): Promise<string[]> => { b.clock.now = now; await keepStops(b.desk, b.account); return told(); };
  expect(await at('2027-01-01T16:00:00Z')).toEqual([]);
  b.desk.sessions = { on: async () => ({ opensAt: '2026-12-31T14:30:00Z', closesAt: '2026-12-31T18:00:00Z' }) };
  expect(await at('2026-12-31T19:00:00Z')).toEqual([]);
  const answers: { opensAt: string; closesAt: string }[] = [], on = vi.fn(async () => answers[0]);
  b.desk.sessions = { on };
  expect(await at('2027-01-04T15:00:00Z')).toEqual([]);
  answers.push({ opensAt: '2027-01-04T14:30:00Z', closesAt: '2027-01-04T21:00:00Z' });
  expect(await at('2027-01-04T15:14:00Z')).toEqual([]);
  expect(on).toHaveBeenCalledTimes(1);
  expect(await at('2027-01-04T15:15:00Z')).toEqual(['Alpaca says New York is closed']);
  expect(on).toHaveBeenCalledTimes(2);
  // Unread is not the same as a day without a session.
  b.desk.sessions = { on: () => Promise.reject(new Error('down')) };
  b.broker.clock = async () => ({ at: b.clock.now, isOpen: true, nextOpen: '2027-01-06T14:30:00Z', nextClose: '2027-01-05T21:00:00Z' });
  expect(await at('2027-01-05T15:15:00Z')).toHaveLength(1);
});

test('DAT-015: the desk\'s calendar gives the one day that was asked for: a session, none, or no answer', async () => {
  const live = { ...makeEnv({ DATA_SOURCE: 'live' }), DB: db }, asked: URL[] = [];
  let ms = Date.parse('2026-12-30T15:00:00Z');
  const on = async (answer: Response): Promise<unknown> => deskOf({ DB: db, TRADING_MODE: 'paper' }, (await bench()).broker, () => new ProviderClient(live, { transport: async (r: Request) => { asked.push(new URL(r.url)); return answer; }, clock: { now: () => ms, sleep: async wait => { ms += wait; } }, patienceMs: 1_000 }), () => ms).sessions.on('2026-12-24');
  expect(await on(Response.json([{ date: '2026-12-24', open: '09:30', close: '13:00' }]))).toEqual({ opensAt: '2026-12-24T14:30:00.000Z', closesAt: '2026-12-24T18:00:00.000Z' });
  expect([asked[0]!.pathname, asked[0]!.searchParams.get('start'), asked[0]!.searchParams.get('end')]).toEqual(['/v2/calendar', '2026-12-24', '2026-12-24']);
  expect(await on(Response.json([]))).toBeNull();
  for (const bad of [Response.json([{ date: '2026-12-28', open: '09:30', close: '16:00' }]), Response.json([{ date: '2026-12-24', open: 'x', close: '16:00' }]), new Response('', { status: 403 })]) expect(await on(bad)).toBeUndefined();
});

test('RSK-030: the first round of a session has a price: a share that opens under its stop, and has none resting, is sold in it', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-31T14:30:00Z', price: d('370') }]));
  b.clock.now = '2026-12-31T14:29:00Z';
  b.desk.prices = { latest: async () => new Map([['NOVA', { price: d('370'), at: b.clock.now }]]) };
  const place = b.broker.placeOrder.bind(b.broker);
  b.broker.placeOrder = () => Promise.reject(new BrokerError('refused', 'x'));
  await tick(b.desk, b.account);
  b.broker.placeOrder = place;
  b.clock.now = '2026-12-31T14:30:00Z';
  await wait(b, 1);
  expect((await stops(b)).at(-1)).toMatchObject({ type: 'market' });
  expect(await b.broker.positions()).toEqual([]);
});

test('RSK-033: a split listed for the next session: no stop rests at the old price, and once the shares have followed it is right', async () => {
  const b = await holding(), place = taken(b);
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] }) };
  b.clock.now = '2026-12-30T21:00:00Z';
  await tick(b.desk, b.account);
  expect([place.mock.calls, await titles(b)]).toEqual([[], ['NOVA order filled', 'NOVA splits on Thursday']]);
  splitInTwo(b);
  await wait(b, 1);
  expect(place.mock.calls).toMatchObject([[{ purpose: 'stop', qty: d('19.79'), stopPrice: d('189.8') }]]);
});

test('RSK-033: a stock dividend below 25% leaves the stop alone over its ex-date, until the broker shows the new shares; from 25% on it is a split', async () => {
  for (const [factor, stays] of [[1.05, true], [1.2499, true], [1.25, false]] as const) {
    const b = await holding();
    b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor, kind: 'stock_dividend' }] }) };
    b.clock.now = '2026-12-30T21:00:00Z';
    await tick(b.desk, b.account);
    b.clock.now = '2026-12-31T14:29:00Z';
    b.desk.prices = quoted(d('395'), () => b.clock.now);
    await wait(b, 15);
    expect([(await resting(b)).length, await alarms(b), await isStopped(b)], String(factor)).toEqual(stays ? [1, 0, undefined] : [0, 1, { state: 'on', cause: 'no_stop' }]);
    if (!stays) continue;
    const more = d(factor === 1.05 ? '0.49475' : '2.4727605');
    b.broker.outside({ kind: 'other', symbol: 'NOVA', side: null, qty: more, price: null, amountCents: null });
    await wait(b, 2);
    expect(await resting(b), String(factor)).toEqual([['NOVA', 'sell', 'stop', d('9.895') + more]]);
    expect((await stops(b)).at(-1)).toMatchObject({ stop: factor === 1.05 ? '361.5' : '303.7', status: 'accepted' });
  }
});

test('RSK-033: a split row at the broker explains no number by itself, and a price from before a split sells nothing', async () => {
  const row = { kind: 'split', symbol: 'NOVA', side: null, qty: null, price: null, amountCents: null } as const;
  const b = await holding();
  b.broker.outside({ kind: 'other', symbol: 'NOVA', side: null, qty: d('-5'), price: null, amountCents: null }, false);
  b.broker.outside(row);
  await wait(b, 12);
  expect([(await b.broker.positions())[0]?.qty, await sold(b), await isStopped(b)]).toEqual([d('4.895'), [], { state: 'on', cause: 'no_stop' }]);

  // One for five: the number has moved and our price is still the old one, first from before the opening and then after it.
  for (const at of ['2026-12-31T14:29:00Z', '2026-12-31T14:30:30Z']) {
    const c = await holding();
    c.clock.now = '2026-12-30T21:00:00Z';
    await tick(c.desk, c.account);
    c.broker.outside({ kind: 'other', symbol: 'NOVA', side: null, qty: d('-7.916'), price: null, amountCents: null }, false);
    c.desk.splits = { of: async () => ({ readAt: c.clock.now, splits: [{ exDate: '2026-12-31', factor: 0.2, kind: 'reverse_split' }] }) };
    c.desk.prices = quoted(d('412.6'), at);
    const place = vi.spyOn(c.broker, 'placeOrder');
    c.clock.now = '2026-12-31T14:31:00Z';
    await tick(c.desk, c.account);
    expect(place.mock.calls, at).toMatchObject([[{ purpose: 'stop', qty: d('1.979'), stopPrice: d('1898') }]]);
  }
});

test('what is held cannot be read: said once, and trading stops after ten minutes, as for the list of orders', async () => {
  const b = await holding(), positions = b.broker.positions.bind(b.broker);
  await wait(b, 12);
  b.broker.positions = () => Promise.reject(new Error('down'));
  await wait(b, 1);
  expect(await titles(b)).toEqual(['NOVA order filled']);
  await wait(b, 7);
  expect([await titles(b), await isStopped(b)]).toEqual([['NOVA order filled', 'Stop-losses could not be checked'], undefined]);
  await wait(b, 3);
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'no_stop' });
  b.broker.positions = positions;
  await wait(b, 1);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
});

test('a stop changed in the broker\'s app comes back as another order: put right twice in the same round, then the Owner is told', async () => {
  const b = await holding();
  await wait(b, 1);
  for (let i = 1; i <= 3; i++) {
    const [open] = await b.broker.openOrders();
    b.broker.changeInApp(open!.clientOrderId, { stopPrice: d('100') });
    await wait(b, 2);
    expect((await b.broker.openOrders()).map(o => [o.clientOrderId.startsWith('pentad-'), o.stopPrice]), String(i)).toEqual([i < 3 ? [true, d('379.6')] : [false, d('100')]]);
  }
  expect((await titles(b)).filter(t => t !== 'NOVA order filled')).toEqual(['Check NOVA\'s stop-loss']);
  // An order that took no place of ours is never touched.
  const c = await holding(), [ours] = await c.broker.openOrders(), cancelled = vi.spyOn(c.broker, 'cancelOrder');
  await c.broker.cancelOrder(ours!.brokerOrderId);
  await c.broker.placeOrder({ clientOrderId: `theirs-${pid()}`, symbol: 'NOVA', assetClass: 'us_equity', qty: d('9.895'), purpose: 'stop', stopPrice: d('100') });
  cancelled.mockClear();
  await wait(c, 3);
  expect(cancelled).not.toHaveBeenCalled();
  // Nor is one that he changed himself, when our stop was changed too: only the one that names our stop makes way.
  const e = await holding(), [stop] = await e.broker.openOrders();
  e.broker.changeInApp(stop!.clientOrderId, { stopPrice: d('100'), qty: d('8.895') });
  const theirs = await e.broker.placeOrder({ clientOrderId: `theirs-${pid()}`, symbol: 'NOVA', assetClass: 'us_equity', qty: d('1'), purpose: 'stop', stopPrice: d('90') });
  e.broker.changeInApp(theirs.clientOrderId, { stopPrice: d('95') });
  const list = e.broker.openOrders.bind(e.broker), [changed] = await list(), gone = vi.spyOn(e.broker, 'cancelOrder');
  e.broker.openOrders = async () => (await list()).reverse(); // his comes first
  await wait(e, 2);
  expect(gone.mock.calls[0]).toEqual([changed!.brokerOrderId]);
  expect((await list()).map(o => o.stopPrice)).toContain(d('95'));
});

test('a changed stop that cannot be cancelled is told as a changed one, and a list of splits that stays unreadable before the opening is said once', async () => {
  const b = await holding(), open = b.broker.openOrders.bind(b.broker);
  await wait(b, 1);
  b.broker.openOrders = async () => (await open()).map(o => ({ ...o, stopPrice: d('1') }));
  b.broker.cancelOrder = () => Promise.reject(new Error('down'));
  await wait(b, 1);
  expect((await titles(b)).at(-1)).toBe('Check NOVA\'s stop-loss');

  const c = await holding();
  c.clock.now = '2026-12-30T21:00:00Z';
  await tick(c.desk, c.account);
  c.desk.splits = { of: async () => null };
  c.clock.now = '2026-12-31T14:20:00Z';
  await wait(c, 7);
  expect(await titles(c)).toEqual(['NOVA order filled']);
  await wait(c, 5);
  expect((await titles(c)).filter(t => t === 'NOVA was not checked for a split')).toHaveLength(1);
});

test('a list of splits unreadable before the opening is no news when the evening\'s run had read it whole', async () => {
  // Another day than the other tests use: a job row belongs to no account.
  const sessions = [['2027-02-01', '2027-02-02'], ['2027-02-02', '2027-02-03']] as const;
  for (const [day, next] of sessions) {
    const whole = day === '2027-02-02', b = await bench(`${day}T14:35:00Z`, { sessions: [day, next, '2027-02-04'].map(s => ({ open: `${s}T14:30:00Z`, close: `${s}T21:00:00Z` })), prices: { NOVA: [{ at: `${day}T14:30:00Z`, price: d('412.6') }] } });
    b.desk.prices = quoted(d('412.6'), () => b.clock.now);
    await b.insert('equity_snapshots', { id: pid(), account_id: b.account, taken_at: `${day}T00:00:00Z`, session_date: day, reason: 'close', value_cents: 10_000_000, cash_cents: 10_000_000, invested_cents: 0, positions_json: '[]', created_at: `${day}T00:00:00Z` });
    await order(b, { madeAt: `${day}T14:30:00Z` });
    b.clock.now = `${day}T21:00:00Z`;
    await tick(b.desk, b.account);
    await b.insert('job_runs', { id: pid(), step: 'price changes', started_at: `${day}T21:16:00.000Z`, finished_at: `${day}T21:16:05.000Z`, ok: 1, items: 0, dropped: 0, note: whole ? null : 'the list of changes was not whole', created_at: `${day}T21:16:05.000Z` });
    b.desk.splits = { of: async () => null };
    b.clock.now = `${next}T14:20:00Z`;
    await wait(b, 9);
    expect((await titles(b)).filter(t => t.includes('not checked')), day).toHaveLength(whole ? 0 : 1);
  }
});

test('RSK-033: a list of splits that cannot be read counts for its own name only, and one the evening stored still holds the old price back', async () => {
  const WHOL: Proposed = { symbol: 'WHOL', qty: '10', limit: '10', stop: '9.2', reference: '10' };
  for (const how of ['null', 'throws', 'stored', 'slow']) {
    const b = await bench('2026-12-29T21:46:00Z', { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }], WHOL: [{ at: '2026-12-29T14:30:00Z', price: d('10') }] } });
    b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d(n === 'WHOL' ? '10' : '412.6'), at: b.clock.now }])) };
    await order(b, WHOL);
    await order(b);
    b.clock.now = MORNING;
    await tick(b.desk, b.account);
    const split = { exDate: '2026-12-31', factor: 2, kind: 'forward_split' };
    b.desk.splits = { of: symbol => {
      if (how === 'stored' || how === 'slow') return how === 'slow' ? new Promise(() => undefined) : Promise.resolve(null);
      if (symbol !== 'WHOL') return Promise.resolve({ readAt: b.clock.now, splits: [split] });
      return how === 'null' ? Promise.resolve(null) : Promise.reject(new Error('down'));
    } };
    if (how === 'stored') await b.insert('listed_splits', { id: pid(), symbol: 'NOVA', kind: 'forward_split', ex_date: '2026-12-31', new_rate: '2', old_rate: '1', fetched_at: '2026-12-29T21:20:00.000Z' });
    b.clock.now = '2026-12-30T21:00:00Z';
    if (how === 'slow') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      let done = false;
      const round = tick(b.desk, b.account).finally(() => { done = true; });
      if (how === 'slow') await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(10_000); expect(done).toBe(true); });
      await round;
    } finally { vi.useRealTimers(); }
    expect((await resting(b)).map(o => (o as unknown[])[0]), how).toEqual(['WHOL']);
    if (how !== 'stored') continue;
    // Just before the opening: "its stop-loss stays" is said of the one that has a stop, not of the one that was taken away for the split.
    b.clock.now = '2026-12-31T14:28:30Z';
    await tick(b.desk, b.account);
    expect((await titles(b)).filter(t => t.endsWith('was not checked for a split'))).toEqual(['WHOL was not checked for a split']);
  }
  // Every test reads the same table, so the split is taken off the list again. One that lies ahead, written down after the
  // opening, does not prove that there is none today.
  const c = await holding();
  const listed = (ex_date: string, rate: string | null, fetched_at: string): Promise<void> => c.insert('listed_splits', { id: pid(), symbol: 'NOVA', kind: 'forward_split', ex_date, new_rate: rate, old_rate: rate && '1', fetched_at });
  await listed('2026-12-31', null, '2026-12-29T21:30:00.000Z');
  await listed('2027-02-02', '2', '2026-12-31T14:40:00.000Z');
  c.desk.splits = { of: async () => null };
  c.desk.prices = quoted(d('206.3'), () => c.clock.now);
  c.clock.now = '2026-12-31T14:41:00Z'; // no round ran overnight, so no stop rests
  await wait(c, 2);
  expect([await sold(c), (await titles(c)).includes('NOVA has no stop-loss')]).toEqual([[], true]);
  await listed('2027-02-02', null, '2026-12-31T14:45:00.000Z');
}, 30_000);

test('RSK-033: a split is announced once, by its own date, however long the shares take to follow', async () => {
  const b = await holding();
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] }) };
  for (const evening of ['2026-12-30T21:00:00Z', '2026-12-30T21:05:00Z', '2026-12-31T21:00:00Z']) { b.clock.now = evening; await tick(b.desk, b.account); }
  expect((await titles(b)).filter(t => t.includes('splits on'))).toEqual(['NOVA splits on Thursday']);
});

test('a share that has lost more than a quarter and has no stop resting: sold only once a list read after the opening shows no split', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-31T14:30:00Z', price: d('300') }]));
  await b.desk.db.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, raw_id, fetched_at) VALUES ('NOVA', '2026-12-30', '412', '413', '411', '412.6', '1', 'sip', 'r', '2026-12-30T21:20:00Z')").run();
  b.desk.splits = { of: async () => null };
  // No round ran overnight, so Wednesday's stop has ended and Thursday has none.
  b.clock.now = '2026-12-31T14:31:00Z';
  const place = vi.spyOn(b.broker, 'placeOrder');
  await tick(b.desk, b.account);
  expect([place.mock.calls.length, (await b.broker.positions()).length, (await titles(b)).at(-1)]).toEqual([0, 1, 'NOVA has no stop-loss']);
  b.desk.splits = { of: async () => ({ readAt: '2026-12-31T14:29:00Z', splits: [] }) }; // read before the opening: says nothing yet
  await wait(b, 1);
  expect(place).not.toHaveBeenCalled();
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [] }) };
  await wait(b, 2);
  expect(await b.broker.positions()).toEqual([]);
});

test('RSK-033: a changed number that nothing explains is never sold, also when a list read after the opening is empty', async () => {
  const b = await holding();
  b.clock.now = '2026-12-31T14:31:00Z';
  splitInTwo(b);
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [] }) };
  const place = taken(b);
  await wait(b, 12);
  expect(place).not.toHaveBeenCalled();
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'no_stop' });
});

test('RSK-033: a split listed after the stop was placed: the stop goes in the last minutes before the opening', async () => {
  const b = await holding();
  b.clock.now = '2026-12-30T21:00:00Z';
  await tick(b.desk, b.account);
  const of = vi.fn(async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] }));
  b.desk.splits = { of };
  b.clock.now = '2026-12-31T14:13:00Z';
  await wait(b, 1);
  expect([of.mock.calls.length, (await resting(b)).length]).toEqual([0, 1]);
  await wait(b, 1);
  expect(await resting(b)).toEqual([]);
  await wait(b, 17); // the paper account never follows: nothing is sold
  expect((await b.broker.positions())[0]?.qty).toBe(d('9.895'));
});

test('prices are asked for once a round, and a provider that never answers keeps no buy from its stop', async () => {
  const b = await bench(NIGHT, flat([]));
  await order(b, COIN);
  const latest = vi.fn(() => new Promise<never>(() => undefined));
  b.desk.prices = { latest };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    let done = false;
    const round = tick(b.desk, b.account).finally(() => { done = true; });
    await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(10_000); expect(done).toBe(true); });
    await round;
  } finally { vi.useRealTimers(); }
  expect(await resting(b)).toEqual([['COIN/USD', 'sell', 'stop_limit', d('2')]]);
  expect(latest).toHaveBeenCalledTimes(1);
});

test('a coin that has lost more than a quarter is a real fall: it is sold', async () => {
  const b = await bench(NIGHT, flat([], [{ at: '2026-12-29T23:07:30Z', price: d('120') }]));
  await order(b, COIN);
  await wait(b, 5);
  expect(await b.broker.positions()).toEqual([]);
});

test('a stop that has sold half keeps working, and is not placed again', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-30T15:01:30Z', price: d('379') }]));
  const [stop] = await b.broker.openOrders(), cancelled = vi.spyOn(b.broker, 'cancelOrder');
  b.broker.fillAtMost(stop!.clientOrderId, d('4'));
  await wait(b, 5);
  expect([await stops(b), cancelled.mock.calls]).toMatchObject([[{ status: 'partially_filled' }], []]);
  expect(await b.broker.positions()).toMatchObject([{ qty: d('5.895') }]);
  expect(await titles(b)).not.toContain('NOVA has no stop-loss');
});

test('sold in the broker\'s own app: the whole holding takes its stop with it, and a part leaves one for the rest', async () => {
  const none = { kind: 'fill', symbol: 'NOVA', side: 'sell', price: d('412.6'), amountCents: 0n } as const;
  const b = await holding();
  b.broker.outside({ ...none, qty: d('9.895') });
  await wait(b, 1);
  expect([await stops(b), await b.broker.openOrders()]).toMatchObject([[{ status: 'cancelled' }], []]);
  const c = await holding();
  c.broker.outside({ ...none, qty: d('2') });
  await wait(c, 1);
  expect(await stops(c)).toMatchObject([{ status: 'cancelled' }, { qty: '7.895', stop: '379.6', status: 'accepted' }]);
});

/** Two coins bought at $183.50 with their stop, and a price every five minutes. `left` stays when the rest is sold in the broker's own app. */
const rest = async (left: string): Promise<Bench> => {
  const b = await bench(NIGHT, flat([], Array.from({ length: 12 }, (_, k) => ({ at: new Date(Date.parse('2026-12-29T23:05:00Z') + k * 300_000).toISOString(), price: d('183.5') }))));
  await order(b, COIN);
  await tick(b.desk, b.account);
  expect(await resting(b)).toEqual([['COIN/USD', 'sell', 'stop_limit', d('2')]]);
  b.broker.outside({ kind: 'fill', symbol: 'COIN/USD', side: 'sell', price: d('183.5'), amountCents: 0n, qty: d('2') - d(left) });
  return b;
};
test('RSK-030: a coin\'s crumb needs no stop: no alarm, no stop on trading, no old stop left behind, and the coin can be bought again', async () => {
  const b = await rest('0.0539'); // $9.90, and $9.99 at the new buy's limit
  await wait(b, 15);
  expect([await isStopped(b), await b.broker.openOrders(), (await readGateState(b.desk, b.account)).withoutStop]).toEqual([undefined, [], []]);
  expect((await titles(b)).filter(t => t.includes('stop'))).toEqual([]);
  await order(b, COIN);
  await wait(b, 1);
  expect(await resting(b)).toEqual([['COIN/USD', 'sell', 'stop_limit', d('2.0539')]]);
});

test('RSK-030: a coin holding worth the smallest order has a stop like any other, and trading stops without one', async () => {
  const b = await rest('0.0605'); // $11.10, and $10.11 at its stop's limit
  await wait(b, 1);
  expect(await resting(b)).toEqual([['COIN/USD', 'sell', 'stop_limit', d('0.0605')]]);
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  b.broker.placeOrder = async () => { throw Object.assign(new Error('x'), { name: 'BrokerError' }); };
  await wait(b, 1);
  expect((await readGateState(b.desk, b.account)).withoutStop).toEqual(['COIN/USD']);
  await wait(b, 14);
  expect(await isStopped(b)).toMatchObject({ state: 'on' });
});

test('an old stop beside a crumb still counts, until it is gone', async () => {
  const b = await rest('0.0544');
  b.broker.cancelOrder = async () => { throw Object.assign(new Error('x'), { name: 'BrokerError' }); };
  await b.broker.openOrders().then(([o]) => { b.broker.openOrders = async () => [{ ...o!, stopPrice: d('1') }]; }); // changed at the broker, so it protects nothing
  await wait(b, 1);
  expect((await readGateState(b.desk, b.account)).withoutStop).toEqual(['COIN/USD']);
});

test('RSK-030: a few minutes without a price of ours, or in which nothing can be read, do not stop trading over a crumb; ten do', async () => {
  const b = await rest('0.0539'), { prices, broker } = b.desk;
  await wait(b, 20);
  b.desk.prices = { latest: async () => { throw new Error('x'); } };
  await wait(b, 1);
  b.desk.prices = prices;
  await wait(b, 1);
  const asset = broker.asset.bind(broker);
  broker.asset = async () => { throw new Error('x'); }; // its smallest order is not known, so for this minute it is a holding
  await wait(b, 1);
  broker.asset = asset;
  await wait(b, 11);
  expect([await isStopped(b), await b.broker.openOrders()]).toEqual([undefined, []]);
  b.desk.prices = { latest: async () => { throw new Error('x'); } };
  await wait(b, 8);
  expect(await isStopped(b)).toBeUndefined();
  await wait(b, 4);
  expect(await isStopped(b)).toMatchObject({ state: 'on' });
});

test('what was paid is the price of the last buy, and not of the first, nor of a sale', async () => {
  const b = await bench(NIGHT, flat([], [{ at: NIGHT, price: d('183.5') }, { at: '2026-12-29T23:09:00Z', price: d('190') }, { at: '2026-12-29T23:14:00Z', price: d('174') }]));
  const paid = (): Promise<bigint | null> => paidFor(db, b.account, 'COIN/USD');
  await order(b, COIN);
  await wait(b, 1);
  expect(await paid()).toBe(d('183.5'));
  b.broker.outside({ kind: 'fill', symbol: 'COIN/USD', side: 'sell', price: d('183.5'), amountCents: 0n, qty: d('1.96') });
  await wait(b, 5);
  await order(b, { ...COIN, limit: '191.9', reference: '190', stop: '174.8' });
  await wait(b, 1);
  expect(await paid()).toBe(d('190'));
  await wait(b, 5); // its stop sells at 174
  expect(await b.broker.positions()).toEqual([]);
  expect(await all("SELECT avg_fill_price AS at FROM v_order_status s JOIN orders o ON o.id = s.order_id WHERE o.account_id = ? AND o.purpose = 'stop' AND s.status = 'filled'", b.account)).toEqual([{ at: '174' }]);
  expect(await paid()).toBe(d('190'));
});

test('RSK-030: time as a crumb counts as protected, and ends when it has grown, whatever the state of the stop that carries the note', () => {
  const min = 60_000, event = (k: number, note: string): StopEvent => ({ stop: 's', status: 'accepted', note, at: new Date(k * min).toISOString() });
  const notes = [event(0, 'too little is left to need a stop'), event(5, 'enough is held again to need a stop')];
  expect(minutesWithout(notes.slice(0, 1), 12 * min, 0, 0).ms).toBe(0);
  expect(minutesWithout(notes, 12 * min, 0, 0).ms).toBe(8 * min); // protected to the round before it had grown
});

test('RSK-030: minutes as a crumb are not minutes without a stop: a crumb that grows starts its own ten minutes', async () => {
  const b = await rest('0.0539');
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId); // by the Owner, in the broker's own app
  await wait(b, 30);
  expect(await isStopped(b)).toBeUndefined();
  const { latest } = b.desk.prices, positions = b.broker.positions.bind(b.broker); // from here on it is worth $10.78
  b.desk.prices = { latest: async names => new Map([...await latest(names)].map(([s]) => [s, { price: d('200'), at: b.clock.now }])) };
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, price: d('200') }));
  b.broker.placeOrder = async () => { throw Object.assign(new Error('x'), { name: 'BrokerError' }); };
  await wait(b, 8);
  expect(await isStopped(b)).toBeUndefined();
  await wait(b, 4);
  expect(await isStopped(b)).toMatchObject({ state: 'on' });
});

test('a coin is not bought beside a crumb while its old stop is open: before the next round, nor when the broker does not cancel it', async () => {
  const b = await rest('0.0539');
  expect((await readGateState(b.desk, b.account)).stopSymbols).toEqual(new Set(['COIN/USD']));
  await expect(order(b, COIN)).rejects.toThrow('open_order');
  const cancel = b.broker.cancelOrder.bind(b.broker);
  b.broker.cancelOrder = async () => { throw Object.assign(new Error('x'), { name: 'BrokerError' }); };
  await wait(b, 2);
  await expect(order(b, COIN)).rejects.toThrow('open_order');
  b.broker.cancelOrder = cancel;
  await wait(b, 2);
  await order(b, COIN);
  await wait(b, 1);
  expect(await resting(b)).toEqual([['COIN/USD', 'sell', 'stop_limit', d('2.0539')]]);
});

test('a crumb takes three figures: the broker\'s price, ours, and what was paid', () => {
  const now = '2026-12-29T23:05:00Z', p = { symbol: 'COIN/USD', assetClass: 'crypto', qty: d('0.05'), price: d('183.5'), valueCents: 0n } as const;
  const by = { quote: { price: d('183.5'), at: now }, now, asset: { minQty: d('0.0001') }, paid: d('183.5') };
  const quote = (price: string, at = now): typeof by => ({ ...by, quote: { price: d(price), at } });
  const cases: [string, Parameters<typeof needsStop>[0], Parameters<typeof needsStop>[1], boolean][] = [
    ['all say so', p, by, false], ['ours is too high for it', p, quote('200.01'), true], ['the broker is', { ...p, price: d('200.01') }, by, true],
    ['the broker a thousand times too low', { ...p, qty: d('5'), price: d('0.1835') }, by, true], ['ours a thousand times too low', { ...p, qty: d('5') }, quote('0.1835'), true],
    ['both a thousand times too low: what was paid tells', { ...p, qty: d('5'), price: d('0.1835') }, quote('0.1835'), true],
    ['bought for $10.80 and fallen under $10', { ...p, qty: d('0.054'), price: d('180') }, { ...quote('180'), paid: d('200') }, true],
    ['paid is not known', p, { ...by, paid: null }, true], ['more than a quarter apart', p, quote('100'), true],
    ['no quote of ours, whatever the broker and what was paid say', p, { ...by, quote: null }, true], ['one of 59 minutes', p, quote('183.5', '2026-12-29T22:06:00Z'), false], ['one of an hour', p, quote('183.5', '2026-12-29T22:05:00Z'), false], ['one of 61 minutes', p, quote('183.5', '2026-12-29T22:04:00Z'), true], ['one from the future', p, quote('183.5', '2026-12-29T23:05:01Z'), true],
    ['no quote, and the broker a thousand times too low', { ...p, qty: d('5'), price: d('0.1835') }, { ...by, quote: null }, true],
    ['no quote, and the broker says more', { ...p, price: d('200.01') }, { ...by, quote: null }, true], ['no quote, no price at the broker', { ...p, price: null }, { ...by, quote: null }, true], ['no price at the broker', { ...p, price: null }, by, true],
    ['its smallest order is not known', p, { ...by, asset: null }, true], ['its smallest order is worth more than $10', p, { ...by, asset: { minQty: d('0.1') } }, true],
    ['a share', { ...p, assetClass: 'us_equity' }, by, true], ['nothing held', { ...p, qty: 0n }, by, false],
  ];
  for (const [why, position, given, needs] of cases) expect(needsStop(position, given), why).toBe(needs);
});

const SELL: Proposed = { side: 'sell' };
test('ADR-018: a sale waits for one session. When its checks fail until the close it ends, and the Owner is told', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  b.clock.now = '2026-12-30T21:46:00Z';
  await tick(b.desk, b.account);
  const sale = await order(b, { ...SELL, madeAt: '2026-12-30T21:42:00Z' }) as { orderId: string };
  b.clock.now = '2026-12-31T20:58:30Z'; // no price since yesterday, so the checks fail
  await wait(b, 1);
  const last = async (): Promise<unknown> => (await all('SELECT status, note FROM order_events WHERE order_id = ? ORDER BY rowid DESC LIMIT 1', sale.orderId))[0];
  expect(await last()).toMatchObject({ status: 'waiting' });
  await wait(b, 1);
  expect(await last()).toEqual({ status: 'cancelled', note: 'it could not be sent before the market closed' });
  expect(await titles(b)).toContain('NOVA sale was not sent');
  b.clock.now = '2027-01-04T15:00:00Z'; // the next session, with a price: too late
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await wait(b, 2);
  expect([(await b.broker.positions()).length, await resting(b)]).toEqual([1, [['NOVA', 'sell', 'stop', d('9.895')]]]);
});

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
  // RSK-010: each of the three says what the pre-checks found, the one at the opening too.
  expect(await all("SELECT json_array_length(r.portfolio_json, '$.prechecks_result') AS n FROM risk_reviews r JOIN proposals p ON p.id = r.proposal_id WHERE p.account_id = ? AND p.side = 'sell'", b.account)).toEqual([{ n: 13 }, { n: 13 }, { n: 13 }]);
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

test('a sale does not go out when the holding is no longer the size that was confirmed', async () => {
  const b = await holding(), cancel = b.broker.cancelOrder.bind(b.broker);
  b.broker.cancelOrder = async id => { await cancel(id); b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', price: d('412.6'), amountCents: 0n, qty: d('2') }); b.broker.cancelOrder = cancel; };
  const place = vi.spyOn(b.broker, 'placeOrder');
  expect(await order(b, SELL)).toMatchObject({ outcome: 'cancelled' });
  expect(place).not.toHaveBeenCalled();
  await wait(b, 1);
  expect(await resting(b)).toEqual([['NOVA', 'sell', 'stop', d('7.895')]]);
});

test('ADR-018: a Worker that dies between taking up a waiting sale and sending it: the sale is not sent, and the Owner is told once', async () => {
  const b = await holding(flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  b.clock.now = '2026-12-30T21:46:00Z';
  await tick(b.desk, b.account);
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  const sale = await order(b, { ...SELL, madeAt: '2026-12-30T21:42:00Z' }) as { orderId: string };
  b.clock.now = '2026-12-31T14:31:00Z';
  await b.insert('order_events', { id: pid(), order_id: sale.orderId, status: 'created', created_at: b.clock.now });
  await wait(b, 30);
  expect((await titles(b)).filter(t => t === 'NOVA sale was not sent')).toHaveLength(1);
  expect([await sold(b), await resting(b)]).toEqual([[], [['NOVA', 'sell', 'stop', d('9.895')]]]);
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

test('a stop changed in the app, and an open list that cannot be read: nothing is placed until it can, and nothing is turned down', async () => {
  const b = await holding(), place = vi.spyOn(b.broker, 'placeOrder');
  await wait(b, 1);
  const [stop] = await b.broker.openOrders(), list = b.broker.openOrders.bind(b.broker);
  b.broker.changeInApp(stop!.clientOrderId, { stopPrice: d('100') });
  b.broker.openOrders = () => Promise.reject(new Error('down'));
  await wait(b, 3);
  expect(place).not.toHaveBeenCalled();
  b.broker.openOrders = list;
  await wait(b, 2);
  expect((await list()).map(o => o.stopPrice)).toEqual([d('379.6')]);
  expect(await isStopped(b)).toBeUndefined();
});

test('one lost call in the round after a buy filled is no news, a second round without a stop is', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const calls = ['account', 'positions', 'clock', 'getOrder', 'placeOrder', 'openOrders', 'activities'] as const, no = 'NOVA has no stop-loss';
  /** The n-th call of the round gets no answer. */
  const after = async (n: number): Promise<{ b: Bench; name: string | null }> => {
    const b = await bench('2026-12-29T21:46:00Z', flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
    await reconcile(b.desk, b.account);
    await order(b);
    b.clock.now = MORNING;
    let made = 0, lost: string | null = null;
    for (const name of calls) {
      const real = (b.broker[name] as (...given: unknown[]) => Promise<unknown>).bind(b.broker);
      Object.assign(b.broker, { [name]: (...given: unknown[]) => { if (made++ !== n) return real(...given); lost = name; return Promise.reject(new BrokerError('no_answer', 'no answer')); } });
    }
    await minute(b.desk, b.account);
    made = 1_000;
    return { b, name: lost };
  };
  let n = 0;
  for (; ; n++) {
    const { b, name } = await after(n);
    if (name === null) break;
    expect(await titles(b), `call ${n}, ${name}`).not.toContain(no);
    for (let i = 0; i < 2; i++) { b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); await minute(b.desk, b.account); }
    expect(await titles(b), `call ${n}, ${name}`).not.toContain(no);
    expect(await resting(b), `call ${n}, ${name}`).toEqual([['NOVA', 'sell', 'stop', d('9.895')]]);
  }
  expect(n).toBeGreaterThan(10);
  const silent = await bench('2026-12-29T21:46:00Z', flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }]));
  await reconcile(silent.desk, silent.account);
  await order(silent);
  silent.clock.now = MORNING;
  silent.broker.placeOrder = () => Promise.reject(new BrokerError('no_answer', 'no answer'));
  await minute(silent.desk, silent.account);
  expect(await titles(silent)).not.toContain(no);
  silent.clock.now = new Date(Date.parse(silent.clock.now) + 60_000).toISOString();
  await minute(silent.desk, silent.account);
  expect(await titles(silent)).toContain(no);
}, 30_000);

test('a share\'s price from before the opening sells nothing', async () => {
  const b = await bench('2026-12-29T21:46:00Z', flat([]));
  await order(b);
  b.clock.now = '2026-12-30T14:30:30Z';
  b.desk.prices = quoted(d('300'), '2026-12-30T14:29:00Z'); // far below the stop, a minute before the opening
  await tick(b.desk, b.account);
  expect(await stops(b)).toMatchObject([{ type: 'stop', stop: '379.6' }]);
  expect((await b.broker.positions()).map(p => p.qty)).toEqual([d('9.895')]);
});

test('a stop changed twice in the app before the next round, beside one of the Owner\'s changed twice too: ours is put right, his stays, and nothing is turned down', async () => {
  for (const lost of [false, true]) {
    const b = await holding(), change = async (name: (id: string) => boolean, stopPrice: bigint, qty?: bigint): Promise<void> => { b.broker.changeInApp((await b.broker.openOrders()).find(o => name(o.clientOrderId))!.clientOrderId, { stopPrice, ...(qty === undefined ? {} : { qty }) }); };
    await change(id => id.startsWith('pentad-'), d('300'), d('8.895'));
    await b.broker.placeOrder({ clientOrderId: `theirs-${pid()}`, symbol: 'NOVA', assetClass: 'us_equity', qty: d('1'), purpose: 'stop', stopPrice: d('90') });
    await change(id => id.startsWith('theirs-'), d('95'));
    const first = (await b.broker.openOrders()).find(o => o.stopPrice === d('300'))!, his = (await b.broker.openOrders()).find(o => o.stopPrice === d('95'))!;
    b.broker.changeInApp(first.clientOrderId, { stopPrice: d('390') });
    b.broker.changeInApp(his.clientOrderId, { stopPrice: d('96') });
    const place = vi.spyOn(b.broker, 'placeOrder');
    if (lost) { vi.spyOn(console, 'error').mockImplementation(() => {}); b.broker.misbehave('getOrderById', 'lost_answer'); await wait(b, 1); expect(place).not.toHaveBeenCalled(); }
    await wait(b, 1);
    const open = await b.broker.openOrders();
    expect([open.some(o => o.stopPrice === d('390')), open.some(o => o.stopPrice === d('96'))]).toEqual([false, true]);
  }
  // Without another order in the way the right one is back in the same round.
  const b = await holding();
  for (const price of ['300', '390']) b.broker.changeInApp((await b.broker.openOrders())[0]!.clientOrderId, { stopPrice: d(price) });
  await wait(b, 3);
  expect((await b.broker.openOrders()).map(o => o.stopPrice)).toEqual([d('379.6')]);
  expect([await isStopped(b), (await titles(b)).filter(t => t.includes('stop-loss'))]).toEqual([undefined, []]);
});

/** How many orders the broker turned down. */
const refusals = async (b: Bench): Promise<unknown> => (await all("SELECT COUNT(DISTINCT o.id) AS n FROM orders o JOIN order_events e ON e.order_id = o.id WHERE o.account_id = ? AND e.status = 'rejected'", b.account))[0]!.n;
const NO_PRICE: Bench['desk']['prices'] = { latest: () => Promise.reject(new Error('x')) };
const details = async (b: Bench): Promise<unknown> => (await all('SELECT cause, detail FROM switch_events WHERE account_id = ?', b.account))[0];

test('RSK-022, RSK-030: without a price of ours a crumb\'s stop is not sent: two minutes do no harm, eleven stop trading, and the way out is said', async () => {
  for (const minutes of [2, 11]) {
    const b = await rest('0.0539'), { prices } = b.desk, place = vi.spyOn(b.broker, 'placeOrder');
    await wait(b, 15);
    b.desk.prices = NO_PRICE;
    await wait(b, minutes);
    expect([place.mock.calls.length, (await titles(b)).includes('COIN/USD has no stop-loss')], String(minutes)).toEqual([0, true]);
    expect(await details(b)).toEqual(minutes === 2 ? undefined : { cause: 'no_stop', detail: "COIN/USD had no working stop-loss for 10 minutes. It is too small for Alpaca to take one. Sell it in Alpaca's own app, then press Resume." });
    b.desk.prices = prices;
    if (minutes === 2) { await wait(b, 11); expect([place.mock.calls.length, await isStopped(b)]).toEqual([0, undefined]); }
  }
});

test('RSK-022: crumbs of two coins and a minute without a price of ours: no order goes out, and trading goes on', async () => {
  const at = (price: string) => Array.from({ length: 12 }, (_, k) => ({ at: new Date(Date.parse('2026-12-29T23:00:00Z') + k * 300_000).toISOString(), price: d(price) }));
  const coin = (symbol: string) => ({ symbol, assetClass: 'crypto' as const, tradable: true, fractionable: true, qtyStep: d('0.0001'), priceStep: d('0.01'), minQty: d('0.0001') });
  const b = await bench(NIGHT, { assets: [coin('COIN/USD'), coin('DUST/USD')], prices: { 'COIN/USD': at('183.5'), 'DUST/USD': at('183.5') } });
  for (const symbol of ['COIN/USD', 'DUST/USD']) { await order(b, { ...COIN, symbol }); await tick(b.desk, b.account); }
  for (const symbol of ['COIN/USD', 'DUST/USD']) b.broker.outside({ kind: 'fill', symbol, side: 'sell', price: d('183.5'), amountCents: 0n, qty: d('1.9461') });
  await wait(b, 5);
  expect(await b.broker.openOrders()).toEqual([]);
  const place = vi.spyOn(b.broker, 'placeOrder'), { prices } = b.desk;
  b.desk.prices = NO_PRICE;
  await wait(b, 1);
  b.desk.prices = prices;
  await wait(b, 5);
  expect([place.mock.calls.length, await isStopped(b)]).toEqual([0, undefined]);
});

test('RSK-022, RSK-030: a coin worth $10 to $11 whose stop is turned down: sent once, then ten minutes; at the stop\'s price the sale goes out all the same', async () => {
  const b = await rest('0.0575'); // $10.55, and $9.60 at its stop's limit
  await wait(b, 12);
  expect([await refusals(b), await details(b)]).toEqual([1, { cause: 'no_stop', detail: expect.stringContaining("Sell it in Alpaca's own app") }]);

  const c = await rest('0.0575');
  await wait(c, 2);
  const sent = vi.spyOn(c.broker, 'placeOrder');
  c.desk.prices = quoted(d('168'), () => c.clock.now);
  await wait(c, 1);
  expect(sent).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'COIN/USD', purpose: 'exit' }));
  expect(sent.mock.calls[0]![0]).not.toHaveProperty('stopPrice');

  // Below $10 by then, that sale is turned down as well: two in a row, and the notice says the way out.
  const f = await rest('0.0575');
  await wait(f, 2);
  f.desk.prices = quoted(d('168'), () => f.clock.now);
  f.broker.misbehave('placeOrder', 'refused');
  await wait(f, 1);
  expect(await details(f)).toEqual({ cause: 'broker', detail: "Alpaca turned down the stop-loss of COIN/USD twice. Sell it in Alpaca's own app, then press Resume." });

  // Another refused order after its own is two in a row, as ever.
  const e = await rest('0.0575');
  await wait(e, 1);
  expect([await refusals(e), await isStopped(e)]).toEqual([1, undefined]);
  await e.insert('orders', { id: pid(), account_id: e.account, client_order_id: pid(), broker: 'fake', mode: 'paper', symbol: 'WHOL', side: 'sell', purpose: 'stop', order_type: 'stop', time_in_force: 'day', qty: '1', created_at: e.clock.now });
  await e.desk.db.prepare("INSERT INTO order_events (id, order_id, status, created_at) SELECT 'e-' || id, id, 'rejected', created_at FROM orders WHERE account_id = ? AND symbol = 'WHOL'").bind(e.account).run();
  await wait(e, 1);
  expect(await isStopped(e)).toEqual({ state: 'on', cause: 'broker' });
});

test('RSK-022: a real holding whose stop is turned down twice stops trading at once; a wrong price from the broker does not keep its stop away', async () => {
  const b = await bench(NIGHT, flat([]));
  await order(b, COIN);
  b.broker.placeOrder = () => Promise.reject(new BrokerError('refused', 'no'));
  await tick(b.desk, b.account);
  expect(await isStopped(b)).toBeUndefined();
  await wait(b, 2);
  expect(await isStopped(b)).toEqual({ state: 'on', cause: 'broker' });

  // A thousand times too low, with no price of ours beside it.
  const low = await bench(NIGHT, flat([])), positions = low.broker.positions.bind(low.broker);
  await order(low, COIN);
  low.broker.positions = async () => (await positions()).map(p => ({ ...p, price: d('0.1835') }));
  low.desk.prices = NO_PRICE;
  await wait(low, 1);
  expect(await resting(low)).toEqual([['COIN/USD', 'sell', 'stop_limit', d('2')]]);
});

/** NOVA held on the evening before a listed split, its last close known, in an account that will go on holding the old number. */
const uncarried = async (factor: number, partSold = false): Promise<{ b: Bench; at: (price: string | null) => void; shown: () => Promise<unknown[]> }> => {
  await db.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT 'NOVA', '2026-12-30', '412.6', '412.6', '412.6', '412.6', '1', 'sip', '2026-12-30T21:16:00.000Z' WHERE NOT EXISTS (SELECT 1 FROM bars_daily WHERE symbol = 'NOVA' AND session_date = '2026-12-30')").run();
  const b = await holding({ ...flat([{ at: '2026-12-30T14:59:00Z', price: d('412.6') }, ...(partSold ? [{ at: '2026-12-30T15:01:30Z', price: d('379') }] : [])]), sessions: ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05', '2027-01-06'].map(s => ({ open: `${s}T14:30:00Z`, close: `${s}T21:00:00Z` })) });
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor, kind: factor < 1 ? 'reverse_split' : 'forward_split' }] }) };
  if (partSold) { b.broker.fillAtMost((await b.broker.openOrders())[0]!.clientOrderId, d('4')); await wait(b, 3); }
  taken(b);
  const at = (price: string | null): void => { b.desk.prices = price === null ? { latest: () => Promise.reject(new Error('x')) } : quoted(d(price), () => b.clock.now); };
  at(null);
  b.clock.now = '2026-12-30T21:00:00Z';
  await tick(b.desk, b.account);
  b.clock.now = '2026-12-31T14:30:30Z';
  return { b, at, shown: async () => vi.mocked(b.broker.placeOrder).mock.calls.map(([o]) => [o.purpose, o.qty, 'stopPrice' in o ? o.stopPrice : null]) };
};
const last = async (b: Bench): Promise<string | undefined> => (await titles(b)).filter(t => t !== 'NOVA has no stop-loss').at(-1);

test('RSK-033: a split that happened in the market and not in the account: the stop goes to the new price for the old number, at once, and nothing stops', async () => {
  for (const [factor, price, stop] of [[2, '206.3', '189.8'], [10, '41.4', '37.96'], [0.1, '4100', '3795.9'], [1.5, '275', '253.1']] as const) {
    const { b, at, shown } = await uncarried(factor);
    await wait(b, 2);
    expect(await shown(), `${factor}: no price yet`).toEqual([]);
    at(price);
    await wait(b, 1);
    expect([await shown(), await last(b)], String(factor)).toEqual([[['stop', d('9.895'), d(stop)]], 'NOVA has split, but not in your account']);
    expect(await isStopped(b), String(factor)).toBeUndefined();
  }
});

test('RSK-033: the shares come after all, days later: the stop follows in number and keeps its price; any other number is not explained', async () => {
  for (const [times, right] of [[2n, true], [3n, false]] as const) {
    const { b, at, shown } = await uncarried(2);
    vi.mocked(b.broker.placeOrder).mockRestore(); // the first one really rests at the broker
    const positions = b.broker.positions.bind(b.broker);
    at('206.3');
    await wait(b, 1);
    expect((await b.broker.openOrders()).map(o => [o.qty, o.stopPrice])).toEqual([[d('9.895'), d('189.8')]]);
    b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: p.qty * times }));
    taken(b);
    await wait(b, 1);
    expect(await shown(), String(times)).toEqual(right ? [['stop', d('19.79'), d('189.8')]] : []);
  }
});

test('RSK-033: the shares come later for a holding that was partly sold before the split: the stop follows for twice what was left, not for twice what was bought', async () => {
  const { b, at, shown } = await uncarried(2, true);
  vi.mocked(b.broker.placeOrder).mockRestore();
  at('206.3');
  await wait(b, 1);
  expect((await b.broker.openOrders()).map(o => [o.qty, o.stopPrice])).toEqual([[d('5.895'), d('189.8')]]);
  const positions = b.broker.positions.bind(b.broker);
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: p.qty * 2n }));
  taken(b);
  await wait(b, 1);
  expect(await shown()).toEqual([['stop', d('11.79'), d('189.8')]]);
});

test('RSK-033: on the split\'s day the price decides only while the number is the old one: another number, that the list does not give, gets no stop', async () => {
  const { b, at, shown } = await uncarried(2), positions = b.broker.positions.bind(b.broker);
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: p.qty * 3n }));
  at('206.3');
  await wait(b, 2);
  expect([await shown(), await last(b)]).toEqual([[], 'NOVA splits on Thursday']);
});

test('RSK-033: what was settled once stays so on the days after, whatever the price says then', async () => {
  for (const [first, later, title, stop] of [['300', '405', 'NOVA: was there a split?', '189.8'], ['405', '300', 'NOVA has not split after all', '379.6']] as const) {
    const { b, at, shown } = await uncarried(2);
    vi.mocked(b.broker.placeOrder).mockRestore();
    at(first);
    await wait(b, 1);
    b.clock.now = '2027-01-04T14:30:30Z';
    await wait(b, 1);
    expect((await b.broker.openOrders()).map(o => o.stopPrice), first).toEqual([d(stop)]);
    at(null);
    taken(b);
    b.clock.now = '2027-01-04T21:00:30Z'; // the day's stop has ended, and the next day's goes out in the evening
    await wait(b, 1);
    at(later);
    b.clock.now = '2027-01-05T14:30:30Z';
    await wait(b, 1);
    expect(await shown(), first).toEqual([['stop', d('9.895'), d(stop)]]);
    expect((await titles(b)).filter(t => t.includes('split')).slice(-1)).toEqual([title]); // told once, and nothing else after it
  }
});

test('RSK-033: the journal moves between settling an unclear split and placing its stop: the next round places the lower stop all the same', async () => {
  const { b, at, shown } = await uncarried(2);
  at('300');
  await wait(b, 1);
  await db.prepare("CREATE TRIGGER moves AFTER INSERT ON notifications WHEN NEW.title = 'NOVA: was there a split?' BEGIN INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES ('moves', 'none', 'skipped', 'x'); END").run();
  try {
    b.clock.now = '2027-01-04T14:30:30Z';
    await wait(b, 1);
  } finally { await db.prepare('DROP TRIGGER moves').run(); }
  expect([await shown(), await last(b)]).toEqual([[], 'NOVA: was there a split?']);
  await wait(b, 1);
  expect(await shown()).toEqual([['stop', d('9.895'), d('189.8')]]);
});

test('RSK-033: the price has not moved on the listed day: no stop for that session, then the old one is back and stays, whatever the price does later', async () => {
  const { b, at, shown } = await uncarried(2);
  at('405');
  await wait(b, 5);
  expect([await shown(), await last(b)]).toEqual([[], 'NOVA splits on Thursday']);
  b.clock.now = '2027-01-04T14:29:30Z';
  at(null);
  await wait(b, 2);
  expect(await shown()).toEqual([]); // a price from after the opening, never the last one kept
  at('405');
  await wait(b, 1);
  expect([await shown(), await last(b)]).toEqual([[['stop', d('9.895'), d('379.6')]], 'NOVA has not split after all']);
});

test('RSK-033: a listed split that never happened does not count when a real one comes later, whether or not the shares follow; if its own shares come after all, it does', async () => {
  for (const [carried, listed, stop] of [[1n, true, '189.8'], [2n, true, '189.8'], [2n, false, '189.8']] as const) {
    const { b, at, shown } = await uncarried(2);
    vi.mocked(b.broker.placeOrder).mockRestore(); // what is placed really rests at the broker
    at('405');
    await wait(b, 1);
    b.clock.now = '2027-01-04T14:30:30Z';
    await wait(b, 1);
    expect([(await b.broker.openOrders()).map(o => [o.qty, o.stopPrice]), await last(b)]).toEqual([[[d('9.895'), d('379.6')]], 'NOVA has not split after all']);
    await db.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT 'NOVA', '2027-01-04', '405', '405', '405', '405', '1', 'sip', '2027-01-04T21:16:00.000Z' WHERE NOT EXISTS (SELECT 1 FROM bars_daily WHERE symbol = 'NOVA' AND session_date = '2027-01-04')").run();
    b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: ['2026-12-31', ...(listed ? ['2027-01-05'] : [])].map(exDate => ({ exDate, factor: 2, kind: 'forward_split' })) }) };
    b.clock.now = '2027-01-04T21:00:30Z'; // the day's stop ends with the day
    await wait(b, 1);
    const positions = b.broker.positions.bind(b.broker);
    b.broker.positions = async () => (await positions()).map(p => ({ ...p, qty: p.qty * carried }));
    b.clock.now = '2027-01-05T14:30:30Z';
    at('202.5');
    taken(b);
    await wait(b, 1);
    expect((await shown()).at(-1), `${carried} ${listed}`).toEqual(['stop', d('9.895') * carried, d(stop)]);
  }
});

test('RSK-033: a price that does not tell: nothing for that session, then the lower of the two stops; an old price that was kept says nothing', async () => {
  // 5-for-4 and a price between the two; 2-for-1 and a price in the middle; a reverse split that the price does not show clearly.
  for (const [factor, price, stop] of [[1.25, '360', '303.7'], [2, '300', '189.8'], [0.8, '460', '379.6']] as const) {
    const { b, at, shown } = await uncarried(factor);
    at(price);
    await wait(b, 3);
    expect(await shown(), String(factor)).toEqual([]);
    b.clock.now = '2027-01-04T14:30:30Z';
    // Turned down once: the same one again a minute later, not the old one.
    vi.mocked(b.broker.placeOrder).mockRejectedValueOnce(new BrokerError('refused', 'no'));
    await wait(b, 2);
    expect([await shown(), await last(b)], String(factor)).toEqual([Array(2).fill(['stop', d('9.895'), d(stop)]), 'NOVA: was there a split?']);
  }
  const { b, shown } = await uncarried(2);
  b.desk.prices = quoted(d('206.3'), '2026-12-31T14:29:59Z'); // a second before the opening
  await wait(b, 1);
  expect(await shown()).toEqual([]);
});
