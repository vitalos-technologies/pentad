// BRK-034: the Owner takes Alpaca's figures over, with his passkey and for exactly what he saw.
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Activity, Differences, ErrorBody, OrderChallenge, type Difference, type MissingOrder } from '@pentad/shared/schemas';
import { aboutFigures, acceptFigures, differencesNow } from '../../src/broker/accept.ts';
import { approve, confirm as confirmWith } from '../../src/broker/decide.ts';
import { CLOSED_THERE, TAKEN_OFF } from '../../src/broker/ledger.ts';
import { BrokerError } from '../../src/broker/broker.ts';
import { askOwner, prover, type Prover } from '../../src/broker/passkeys.ts';
import { reconcile } from '../../src/broker/reconcile.ts';
import { lookIn, minute } from '../../src/broker/round.ts';
import { switchState, turnOff } from '../../src/broker/switch.ts';
import { tick } from '../../src/broker/watch.ts';
import type { App } from '../../src/env.ts';
import { differences } from '../../src/routes/differences.ts';
import { ask, makeEnv, serveKeys } from '../helpers.ts';
import { ownPhone, type Phone } from '../passkeys.ts';
import { all, bench, confirm, db, pid, quoted, type Bench } from './bench.ts';
import { d } from './market.ts';

const ORIGIN = 'https://pentad-preview.example.workers.dev', START = '2026-12-29T21:46:00.000Z';
beforeEach(async () => { serveKeys(); vi.useFakeTimers({ toFake: ['Date'], now: new Date(START) }); await db.prepare('DELETE FROM accounts').run(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const app = new Hono<App>().route('/api/differences', differences);
const send = async (path: string, body?: object): Promise<[number, unknown]> => {
  const res = await ask(`/api/differences${path}`, { app, method: body ? 'POST' : 'GET', ...(body ? { body: JSON.stringify(body) } : {}), env: makeEnv({ DATA_SOURCE: 'live' }) });
  return [res.status, await res.json()];
};
const code = ([status, body]: [number, unknown]): [number, string] => [status, ErrorBody.parse(body).error.code];
const seen = async (): Promise<Differences> => Differences.parse((await send(''))[1]);
const later = (b: Bench, seconds: number): void => { b.clock.now = new Date(Date.parse(b.clock.now) + seconds * 1_000).toISOString(); vi.setSystemTime(new Date(b.clock.now)); };
const round = async (b: Bench): Promise<string[] | null> => { later(b, 60); await tick(b.desk, b.account); return reconcile(b.desk, b.account); };
/** What Activity says of orders and of taking the figures over (APP-125), oldest first. */
const told = async (): Promise<string[]> => Activity.parse(await (await ask('/api/activity', { env: makeEnv({ DATA_SOURCE: 'live' }) })).json()).items.map(i => i.text).filter(t => /figures|^\d|order|outside|Another/.test(t)).reverse();
const none = { side: null, price: null, qty: null, symbol: null };

/** An account in which a cent and a share are off, and which two rounds have compared. */
const off = async (): Promise<{ b: Bench; own: Phone; touch: (differences: Difference[]) => ReturnType<Phone['sign']> }> => {
  const b = await bench(START), own = await ownPhone(db, makeEnv().RAW, b.account, ORIGIN);
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  await reconcile(b.desk, b.account);
  b.broker.outside({ ...none, kind: 'other', amountCents: -1n }, false);
  b.broker.outside({ ...none, kind: 'other', symbol: 'WHOL', qty: d('1'), amountCents: null }, false);
  expect(await round(b)).toHaveLength(2);
  return { b, own, touch: async differences => own.sign(OrderChallenge.parse((await send('/challenge', { differences }))[1]).challenge) };
};

test('two rounds found it: the figures are shown, taken over with the passkey, and the account matches from then on', async () => {
  const { b, touch } = await off();
  expect((await seen()).can_accept).toBe(false); // once may be a passing thing
  await round(b);
  expect((await switchState(db, b.account)).on).toBe(true);
  const { differences, can_accept } = await seen();
  expect([can_accept, differences]).toEqual([true, [{ kind: 'cash', alpaca_cents: 9_999_999, pentad_cents: 10_000_000 }, { kind: 'holding', symbol: 'WHOL', alpaca_qty: '1', pentad_qty: '0' }]]);
  expect(code(await send('/accept', { differences }))).toEqual([409, 'proof_needed']);
  const proof = await touch(differences), [status, after] = await send('/accept', { differences, proof });
  expect([status, Differences.parse(after)]).toMatchObject([200, { differences: [], can_accept: false }]);
  expect(await seen()).toMatchObject({ differences: [], can_accept: false }); // at once, not only after the next round
  // The same tap again, because its answer was lost: accepted, and nothing is taken over twice. Not for other figures, nor with another proof.
  const again = async (): Promise<unknown> => send('/accept', { differences, proof });
  expect(await again()).toMatchObject([200, { compared_at: Differences.parse(after).compared_at, differences: [], can_accept: false }]);
  expect(code(await send('/accept', { differences: differences.slice(0, 1), proof }))).toEqual([409, 'figures_moved']);
  expect(code(await send('/accept', { differences }))).toEqual([409, 'figures_moved']);
  expect(await all("SELECT symbol, amount_cents AS cents, detail_json ->> 'change' AS change FROM external_events WHERE account_id = ? AND kind = 'accepted' ORDER BY rowid", b.account)).toEqual([{ symbol: null, cents: -1, change: null }, { symbol: 'WHOL', cents: null, change: '1000000000' }]);
  const [wrote] = await all<{ shown: string }>("SELECT shown_json AS shown FROM owner_actions WHERE account_id = ? AND action = 'accept_account'", b.account);
  expect(JSON.parse(wrote!.shown)).toMatchObject({ differences });
  expect((await switchState(db, b.account)).on).toBe(true); // Resume is a tap of its own
  expect((await seen()).settled).toBe(false); // nothing has compared them since
  expect([await round(b), await round(b)]).toEqual([[], []]);
  expect(await seen()).toMatchObject({ differences: [], settled: true, can_accept: false });
  expect(await told()).toEqual(["You accepted Alpaca's figures."]);
  expect(await again()).toMatchObject([200, { compared_at: Differences.parse(after).compared_at }]); // the comparison it accepted, not the newest
});

test('other figures, old ones, a failed round, an explanation that came meanwhile, or another proof: nothing is taken over', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { b, own, touch } = await off();
  await round(b);
  const { differences } = await seen(), proof = await touch(differences), cash = differences.slice(0, 1);
  const refused = async (what: string, body: object, why: [number, string]): Promise<void> => {
    expect(code(await send('/accept', body)), what).toEqual(why);
    expect(await all("SELECT 1 FROM external_events WHERE account_id = ? AND kind = 'accepted'", b.account), what).toEqual([]);
  };
  await refused('only a part', { differences: cash, proof }, [409, 'figures_moved']);
  await refused('not the challenge', { differences, proof: await own.sign('A'.repeat(43)) }, [401, 'proof_wrong']);
  await refused('nothing', { differences: [], proof }, [400, 'bad_request']);
  later(b, 119);
  expect((await seen()).can_accept).toBe(true);
  later(b, 1);
  expect((await seen()).can_accept).toBe(false);
  await refused('two minutes old', { differences, proof }, [409, 'not_now']);
  await round(b);
  b.broker.misbehave('account', 'lost_answer');
  expect(await round(b)).toBeNull();
  await refused('the last round failed', { differences, proof }, [409, 'not_now']);
  expect(code(await send('/challenge', { differences }))).toEqual([409, 'not_now']);
  await round(b);
  const before = await differencesNow(db, b.account, b.clock.now), unused = await touch(differences);
  await b.insert('external_events', { id: `late-${b.account}`, account_id: b.account, kind: 'fee', amount_cents: -1, detail_json: '{"change":null}', created_at: b.clock.now });
  expect(await seen()).toMatchObject({ differences, can_accept: false });
  await refused('one of them was explained since', { differences, proof: unused }, [409, 'not_now']);
  // The same when it comes between the last look at the figures and the write.
  expect(before.canAccept).toBe(true);
  const use = await prover(db, makeEnv().RAW, { origin: ORIGIN, host: new URL(ORIGIN).hostname, mode: 'paper' }, unused)(b.account, await aboutFigures({ differences, orders: [] }), b.clock.now);
  if ('refused' in use) throw new Error(use.refused);
  expect(await acceptFigures(db, b.account, before, use.use(b.clock.now), b.clock.now)).toBe(false);
  await round(b);
  expect((await seen()).differences).toEqual(differences.slice(1));
});

test('before the first comparison, and on the sample, there is nothing to accept', async () => {
  expect(await seen()).toMatchObject({ compared_at: null, differences: [], can_accept: false });
  const res = await ask('/api/differences', { app, env: makeEnv() });
  expect(Differences.parse(await res.json())).toMatchObject({ sample: true, differences: [], can_accept: false });
});

test('each difference has to be found twice: one that is new holds back the others too', async () => {
  const { b } = await off();
  await round(b);
  expect((await seen()).can_accept).toBe(true);
  b.broker.outside({ ...none, kind: 'other', symbol: 'NOVA', qty: d('7'), amountCents: null }, false);
  await round(b);
  expect(await seen()).toMatchObject({ differences: { length: 3 }, can_accept: false });
  await round(b);
  expect((await seen()).can_accept).toBe(true);
});

/** What two rounds and a cent that is off leave to accept, in an account where a buy went as `how` says. */
const beside = async (how: (b: Bench) => void): Promise<{ b: Bench; offered: () => Promise<boolean> }> => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const b = await bench(START);
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  await reconcile(b.desk, b.account);
  b.broker.outside({ ...none, kind: 'other', amountCents: -1n }, false);
  const id = pid(), shown = await b.propose(id);
  await approve(b.desk, id);
  how(b);
  await confirm(b.desk, id, shown);
  return { b, offered: async () => { await round(b); await round(b); const now = await seen(); expect(now.differences.length).toBeGreaterThan(0); return now.can_accept; } };
};
const silent = (b: Bench): (() => void) => { const real = b.broker.getOrder.bind(b.broker); b.broker.getOrder = () => Promise.reject(new BrokerError('no_answer', 'x')); return () => { b.broker.getOrder = real; }; };

test('a buy whose answer was lost and that filled unseen is no part of what is offered, and counts once when it is heard of', async () => {
  let heard = (): void => {};
  const { b, offered } = await beside(b => { b.broker.misbehave('placeOrder', 'lost_answer'); heard = silent(b); });
  const list = b.broker.activities.bind(b.broker);
  b.broker.activities = async from => (await list(from)).filter(a => a.kind !== 'fill');
  b.clock.now = '2026-12-30T14:31:00.000Z'; // it fills at the opening
  expect(await offered()).toBe(false);
  expect((await seen()).differences).toHaveLength(2);
  heard(); b.broker.activities = list;
  await offered();
  expect((await seen()).differences).toEqual([{ kind: 'cash', alpaca_cents: expect.any(Number), pentad_cents: expect.any(Number) }]);
  const [cash] = (await seen()).differences;
  expect(cash!.kind === 'cash' && cash!.alpaca_cents - cash!.pentad_cents).toBe(-1);
});

test('an open order that cannot be read: nothing is offered until it can', async () => {
  const unread = await beside(() => {});
  expect(await unread.offered()).toBe(true); // an open order that is read well is in nobody's way
  const heard = silent(unread.b);
  expect(await unread.offered()).toBe(false);
  heard();
  expect(await unread.offered()).toBe(true);
});

test('an open order that the broker no longer lists: nothing is offered while it is so', async () => {
  const gone = await beside(() => {}), open = gone.b.broker.openOrders.bind(gone.b.broker);
  gone.b.broker.openOrders = async () => [];
  expect(await gone.offered()).toBe(false);
  gone.b.broker.openOrders = open;
  expect(await gone.offered()).toBe(true);
});

test('fills still to be listed: nothing is offered until they are', async () => {
  const late = await beside(() => {}), list = late.b.broker.activities.bind(late.b.broker);
  late.b.broker.outside({ ...none, kind: 'other', amountCents: -1_000n }, false); // more than a late fill's rounding
  late.b.broker.activities = async from => (await list(from)).filter(a => a.kind !== 'fill');
  late.b.clock.now = '2026-12-30T14:31:00.000Z';
  expect(await late.offered()).toBe(false);
  late.b.broker.activities = list;
  expect(await late.offered()).toBe(true);
});

test('an order that never reached the broker holds the offer back until it can no longer be sent', async () => {
  const { b, offered } = await beside(b => { b.broker.misbehave('placeOrder', 'lost_request'); });
  b.clock.now = '2026-12-29T22:30:00.000Z';
  expect(await offered()).toBe(false);
  expect(await all('SELECT s.status FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ?', b.account)).toEqual([{ status: 'not_sent' }]);
  b.clock.now = '2026-12-30T21:47:00.000Z';
  expect(await offered()).toBe(true);
});

test('the passkey signs both sides of every figure', async () => {
  const about = async (...d: (Difference | MissingOrder)[]): Promise<string> => (await aboutFigures({ differences: d.filter(x => 'kind' in x), orders: d.filter((x): x is MissingOrder => !('kind' in x)) })).termsHash;
  const o = { id: 'o1', symbol: 'NOVA', open_at: 'pentad' } as const, cash = { kind: 'cash', alpaca_cents: 1, pentad_cents: 2 } as const, share = { kind: 'holding', symbol: 'NOVA', alpaca_qty: '1', pentad_qty: '2' } as const;
  const all = await Promise.all([about(cash), about({ ...cash, alpaca_cents: 3 }), about({ ...cash, pentad_cents: 3 }), about(share), about({ ...share, alpaca_qty: '3' }), about({ ...share, pentad_qty: '3' }), about({ ...share, symbol: 'WHOL' }), about(cash, share), about(o), about({ ...o, id: 'o2' }), about({ ...o, symbol: 'WHOL' }), about({ ...o, open_at: 'alpaca' }), about(cash, o)]);
  expect(new Set(all).size).toBe(all.length);
});

/** The Owner touches this phone whenever he is asked. */
const touching = (own: Phone): Prover => async (account, about, now) => {
  const here = { mode: 'paper', origin: ORIGIN, host: new URL(ORIGIN).hostname } as const, raw = makeEnv().RAW, asked = await askOwner(db, raw, here, account, about, now);
  return 'refused' in asked ? asked : prover(db, raw, here, await own.sign(asked.challenge))(account, about, now);
};
const resume = async (b: Bench, own: Phone): Promise<void> => {
  const { event } = await switchState(db, b.account), proved = await touching(own)(b.account, { purpose: 'resume', subject: event! }, b.clock.now);
  if ('refused' in proved) throw new Error(proved.refused);
  expect(await turnOff(db, b.account, event!, proved.use(b.clock.now), b.clock.now)).toBe(true);
};
/** A buy that waits at Alpaca, or a holding's stop, and then Alpaca has never heard of it. */
const vanished = async (stop: boolean, cash = 0n, kept = false): Promise<{ b: Bench; own: Phone; order: MissingOrder; back: () => void }> => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const b = await bench(START, stop ? { prices: { NOVA: [{ at: '2026-12-29T20:59:00Z', price: d('412.6') }] } } : {}), own = await ownPhone(db, makeEnv().RAW, b.account, ORIGIN);
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  await reconcile(b.desk, b.account);
  const id = pid(), shown = await b.propose(id);
  await approve(b.desk, id);
  // Confirmed with the same phone: the account has one passkey.
  await confirmWith(b.desk, id, shown, touching(own));
  if (stop) { b.clock.now = '2026-12-30T14:31:00.000Z'; b.desk.prices = quoted(d('412.6'), () => b.clock.now); await round(b); }
  expect(await round(b)).toEqual([]);
  const [row] = await all<{ id: string; ours: string }>("SELECT id, client_order_id AS ours FROM orders WHERE account_id = ? AND purpose = ?", b.account, stop ? 'stop' : 'entry');
  const get = b.broker.getOrder.bind(b.broker), open = b.broker.openOrders.bind(b.broker);
  b.broker.getOrder = async ours => (ours === row!.ours ? null : get(ours));
  b.broker.openOrders = async () => (await open()).filter(o => o.clientOrderId !== row!.ours);
  if (stop && !kept) await b.broker.cancelOrder((await get(row!.ours))!.brokerOrderId); // really gone: it holds no shares back
  if (cash) b.broker.outside({ ...none, kind: 'other', amountCents: cash }, false);
  return { b, own, order: { id: row!.id, symbol: 'NOVA', open_at: 'pentad' }, back: () => { b.broker.getOrder = get; b.broker.openOrders = open; } };
};
const statusOf = async (id: string): Promise<unknown> => (await all('SELECT status, note FROM v_order_status WHERE order_id = ?', id))[0];

test('an order that Alpaca does not have: it is shown, not called settled, and ended with the passkey; a cash gap goes with it', async () => {
  for (const cash of [0n, -1n]) {
    await db.prepare('DELETE FROM accounts').run();
    const { b, own, order } = await vanished(false, cash), gap: Difference[] = cash ? [{ kind: 'cash', alpaca_cents: 9_999_999, pentad_cents: 10_000_000 }] : [];
    await round(b);
    expect(await seen()).toMatchObject({ differences: gap, orders: [order], settled: false, can_accept: false }); // once may be a passing thing
    await round(b);
    expect((await switchState(db, b.account)).on).toBe(true);
    expect(await seen()).toMatchObject({ differences: gap, orders: [order], settled: false, can_accept: true });
    // The order cannot be left out, nor the passkey used for the figures alone.
    if (cash) expect(code(await send('/challenge', { differences: gap }))).toEqual([409, 'figures_moved']);
    const body = { differences: gap, orders: [order] }, proof = await own.sign(OrderChallenge.parse((await send('/challenge', body))[1]).challenge);
    expect(await send('/accept', { ...body, proof })).toMatchObject([200, { differences: [], orders: [], settled: false, can_accept: false }]);
    expect(await send('/accept', { ...body, proof })).toMatchObject([200, { orders: [] }]); // sent again: the same answer, and nothing twice
    // Its proposal ends with it.
    expect(await all("SELECT e.status, e.note FROM proposal_events e JOIN orders o ON o.proposal_id = e.proposal_id WHERE o.id = ? ORDER BY e.rowid DESC LIMIT 1", order.id)).toEqual([{ status: 'closed', note: 'not filled' }]);
    expect(await statusOf(order.id)).toEqual({ status: 'cancelled', note: 'Alpaca has no such order; taken off the records by the Owner' });
    expect(await all("SELECT symbol, amount_cents AS cents, detail_json ->> 'order' AS ended FROM external_events WHERE account_id = ? AND kind = 'accepted' ORDER BY rowid", b.account)).toEqual([...(cash ? [{ symbol: null, cents: -1, ended: null }] : []), { symbol: 'NOVA', cents: null, ended: order.id }]);
    const [wrote] = await all<{ shown: string }>("SELECT shown_json AS shown FROM owner_actions WHERE account_id = ? AND action = 'accept_account'", b.account);
    expect(JSON.parse(wrote!.shown)).toMatchObject(body);
    expect([await round(b), await round(b)]).toEqual([[], []]);
    expect(await seen()).toMatchObject({ orders: [], settled: true });
    expect(await told()).toEqual(['Alpaca took the order to buy NOVA.', "You accepted Alpaca's figures."]); // one line for the whole act
  }
});

test('an order missing from the list only, or that cannot be read: shown, and never offered, because it may still fill', async () => {
  for (const answer of ['open', 'silent'] as const) {
    await db.prepare('DELETE FROM accounts').run();
    const { b, order } = await vanished(false), gone = b.broker.getOrder;
    const listed = (await b.broker.getOrderById((await all<{ id: string }>('SELECT broker_order_id AS id FROM v_order_status WHERE order_id = ?', order.id))[0]!.id))!;
    b.broker.getOrder = async () => { if (answer === 'silent') throw new BrokerError('no_answer', 'x'); return listed; };
    await round(b); await round(b); await round(b);
    expect(await seen(), answer).toMatchObject({ orders: [order], can_accept: false });
    expect(code(await send('/challenge', { differences: [], orders: [order] }))).toEqual([409, 'not_now']);
    // Not after the first round in which Alpaca says that it has none, only after the second.
    b.broker.getOrder = gone;
    await round(b);
    expect((await seen()).can_accept).toBe(false);
    await round(b);
    expect((await seen()).can_accept).toBe(true);
  }
});

test('anything heard of the order between the look and the tap: nothing is accepted', async () => {
  const { b, own, order } = await vanished(false), body = { differences: [], orders: [order] };
  await round(b); await round(b);
  const proof = await own.sign(OrderChallenge.parse((await send('/challenge', body))[1]).challenge);
  await b.insert('order_events', { id: pid(), order_id: order.id, status: 'accepted', note: 'heard of', created_at: b.clock.now });
  expect(code(await send('/accept', { ...body, proof }))).toEqual([409, 'figures_moved']);
  expect(await all("SELECT 1 FROM external_events WHERE account_id = ? AND kind = 'accepted'", b.account)).toEqual([]);
  expect(await statusOf(order.id)).toMatchObject({ status: 'accepted' });
});

test('a stop-loss that Alpaca does not have is ended the same way, and the holding gets a new one in the next round', async () => {
  const { b, own, order } = await vanished(true), body = { differences: [], orders: [order] };
  await round(b); await round(b);
  expect(await seen()).toMatchObject({ orders: [order], can_accept: true });
  expect((await send('/accept', { ...body, proof: await own.sign(OrderChallenge.parse((await send('/challenge', body))[1]).challenge) }))[0]).toBe(200);
  await round(b);
  const stops = await all('SELECT s.status, o.qty, o.stop_price FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? AND o.purpose = ? ORDER BY o.rowid', b.account, 'stop');
  expect(stops).toEqual([{ status: 'cancelled', qty: '9.895', stop_price: '379.6' }, { status: 'accepted', qty: '9.895', stop_price: '379.6' }]);
});

/** Two rounds without it, and the Owner has taken it off the records. */
const takeOff = async ({ b, own, order }: Awaited<ReturnType<typeof vanished>>): Promise<void> => {
  await round(b); await round(b);
  const body = { differences: [], orders: [order] };
  expect((await send('/accept', { ...body, proof: await own.sign(OrderChallenge.parse((await send('/challenge', body))[1]).challenge) }))[0]).toBe(200);
  expect(await round(b)).toEqual([]);
  expect((await seen()).settled).toBe(true);
};
/** A minute of the Worker's own cron: whether there is anything to do is its own to say. */
const cron = async (b: Bench): Promise<string> => { later(b, 60); return minute(b.desk, b.account); };
const titlesOf = async (b: Bench): Promise<string[]> => (await all<{ title: string }>('SELECT title FROM notifications WHERE account_id = ? ORDER BY rowid', b.account)).map(n => n.title);

test('an order that was taken off and is open at Alpaca after all: cancelled there in the next minute, trading stopped or not, and nothing is bought', async () => {
  for (const resumed of [false, true]) {
    await db.prepare('DELETE FROM accounts').run();
    const v = await vanished(false), { b, order } = v;
    await takeOff(v);
    if (resumed) await resume(b, v.own);
    expect((await switchState(db, b.account)).on).toBe(!resumed);
    await cron(b); await cron(b);
    v.back();
    const cancelled = vi.spyOn(b.broker, 'cancelOrder');
    b.broker.misbehave('cancelOrder', 'refused'); b.broker.misbehave('cancelOrder', 'lost_request'); // the first minute it does not work, neither in the round nor in its comparison
    await cron(b);
    expect([cancelled.mock.calls.length, (await b.broker.openOrders()).length], String(resumed)).toEqual([2, 1]);
    expect(await seen()).toMatchObject({ orders: [{ ...order, open_at: 'alpaca' }], settled: false, can_accept: false });
    await cron(b);
    expect(await b.broker.openOrders()).toEqual([]);
    await cron(b); await cron(b);
    expect(await seen()).toMatchObject({ orders: [], settled: true });
    expect((await titlesOf(b)).filter(t => t === 'An order for NOVA came back')).toHaveLength(1);
    b.clock.now = '2026-12-30T14:31:00.000Z';
    await cron(b);
    expect([await b.broker.positions(), (await b.broker.account()).cashCents]).toEqual([[], 10_000_000n]);
  }
});

test('it comes back days later, when nobody asks for it any more: the next comparison finds it on the list, and it is cancelled all the same', async () => {
  const v = await vanished(false), { b } = v;
  await takeOff(v);
  const ours = (await all<{ id: string }>('SELECT broker_order_id AS id FROM order_events WHERE order_id = ? AND broker_order_id IS NOT NULL LIMIT 1', v.order.id))[0]!.id, listed = (await b.broker.getOrderById(ours))!;
  await b.broker.cancelOrder(ours); // the fake one would fill meanwhile
  later(b, 8 * 86_400);
  b.broker.clock = async () => ({ at: b.clock.now, isOpen: false, nextOpen: '2027-01-07T14:30:00Z', nextClose: '2027-01-07T21:00:00Z' });
  const asked = vi.spyOn(b.broker, 'getOrder');
  await tick(b.desk, b.account);
  expect(asked).not.toHaveBeenCalled();
  b.broker.openOrders = async () => [{ ...listed, status: 'accepted' }];
  const cancelled = vi.spyOn(b.broker, 'cancelOrder').mockResolvedValue();
  expect(await reconcile(b.desk, b.account)).toEqual([`order for NOVA:${v.order.id}`]);
  expect(cancelled.mock.calls).toEqual([[listed.brokerOrderId]]);
  // The rest of a round can fail, as the value at the close does here, and the order is cancelled all the same.
  b.broker.clock = async () => ({ at: b.clock.now, isOpen: true, nextOpen: '2027-01-07T14:30:00Z', nextClose: b.clock.now });
  await reconcile(b.desk, b.account);
  later(b, 60);
  const account = b.broker.account.bind(b.broker);
  let reads = 0;
  b.broker.account = async () => { if (++reads > 1) throw new BrokerError('no_answer', 'x'); return account(); };
  await expect(reconcile(b.desk, b.account)).rejects.toMatchObject({ kind: 'no_answer' });
  expect([reads > 1, cancelled.mock.calls.length]).toEqual([true, 3]);
});

test('a returned order whose cancel gets no answer is written down as a difference all the same, and the second time trading stops', async () => {
  const v = await vanished(false), { b, order } = v;
  await takeOff(v);
  await resume(b, v.own);
  v.back();
  const get = b.broker.getOrder.bind(b.broker);
  let asked = 0;
  b.broker.getOrder = async ours => { if (++asked % 2 === 0) throw new BrokerError('no_answer', 'x'); return get(ours); }; // each cancel is followed by a question that nobody answers
  vi.spyOn(b.broker, 'cancelOrder').mockRejectedValue(new BrokerError('no_answer', 'x'));
  for (let i = 0; i < 2; i++) { later(b, 60); await reconcile(b.desk, b.account).catch(() => null); }
  expect((await seen()).orders).toEqual([{ ...order, open_at: 'alpaca' }]);
  expect(await switchState(db, b.account)).toMatchObject({ on: true, cause: 'reconciliation' });
});

test('a stop-loss that comes back is shown and told, and never cancelled: it may be the one that protects the holding', async () => {
  const v = await vanished(true, 0n, true), { b, order } = v;
  await takeOff(v);
  v.back();
  const cancelled = vi.spyOn(b.broker, 'cancelOrder'), old = (await b.broker.openOrders())[0]!;
  await cron(b); await cron(b);
  expect((await seen()).orders).toContainEqual({ ...order, open_at: 'alpaca' });
  expect(cancelled.mock.calls.flat()).not.toContain(old.brokerOrderId);
  expect((await b.broker.openOrders()).map(o => o.brokerOrderId)).toContain(old.brokerOrderId);
  expect((await titlesOf(b)).filter(t => t === "NOVA's old stop-loss is back")).toHaveLength(1);
});

test('an order that was taken off and has filled at Alpaca, in part or whole: it is in the records, the rest is cancelled, and the holding has its stop, trading stopped or not', async () => {
  for (const resumed of [false, true]) for (const qty of ['4', '9.895']) {
    await db.prepare('DELETE FROM accounts').run();
    const v = await vanished(false), { b, order } = v, what = `${resumed} ${qty}`;
    await takeOff(v);
    if (resumed) await resume(b, v.own);
    b.broker.fillAtMost((await all<{ ours: string }>('SELECT client_order_id AS ours FROM orders WHERE id = ?', order.id))[0]!.ours, d(qty));
    b.clock.now = '2026-12-30T14:31:00.000Z'; // the opening, and it fills there
    b.desk.prices = quoted(d('412.6'), () => b.clock.now);
    await b.broker.positions();
    v.back();
    await cron(b);
    expect((await b.broker.openOrders()).map(o => [o.type, o.qty]), what).toEqual([['stop', d(qty)]]);
    await cron(b); await cron(b);
    expect(await all('SELECT status, filled_qty AS qty FROM v_order_status WHERE order_id = ?', order.id)).toEqual([{ status: qty === '4' ? 'cancelled' : 'filled', qty }]);
    expect(await seen(), what).toMatchObject({ differences: [], orders: [], settled: true });
    expect((await switchState(db, b.account)).on, what).toBe(!resumed);
    expect((await titlesOf(b)).filter(t => t === 'An order for NOVA had filled')).toHaveLength(1);
    // The rest of a part fill was open there again, which is news of its own.
    expect((await told()).sort(), what).toEqual(['Alpaca took the order to buy NOVA.', ...(qty === '4' ? ['An order for NOVA that Alpaca had not listed came back.'] : []), "You accepted Alpaca's figures.", `${qty === '4' ? '4 of 9.895' : '9.895'} NOVA bought at $413.00.`].sort());
    // Alpaca has closed it, so it is not asked for any more.
    const asked = vi.spyOn(b.broker, 'getOrder');
    await cron(b);
    expect(asked.mock.calls.flat()).not.toContain((await all<{ ours: string }>('SELECT client_order_id AS ours FROM orders WHERE id = ?', order.id))[0]!.ours);
  }
});

test('a missing order is not offered beside a gap in its own share: it may be the one that filled', async () => {
  const { b, order } = await vanished(false);
  b.broker.outside({ ...none, kind: 'other', symbol: 'NOVA', qty: d('9.895'), amountCents: null }, false);
  await round(b); await round(b); await round(b);
  expect(await seen()).toMatchObject({ differences: [{ symbol: 'NOVA' }], orders: [order], can_accept: false });
});

test('how long it is asked for: a share\'s order until its day is surely over, a coin\'s, which has no day, until Alpaca has closed it', async () => {
  for (const coin of [false, true]) {
    const b = await bench(START), id = pid();
    await b.insert('orders', { id, account_id: b.account, proposal_id: null, parent_order_id: null, client_order_id: `c-${id}`, broker: 'fake', mode: 'paper', symbol: coin ? 'COIN/USD' : 'NOVA', side: 'sell', purpose: 'stop', order_type: coin ? 'stop_limit' : 'stop', time_in_force: coin ? 'gtc' : 'day', qty: '1', limit_price: coin ? '1' : null, stop_price: '1', max_cost_cents: null, created_at: START });
    await b.insert('order_events', { id: pid(), order_id: id, status: 'cancelled', note: TAKEN_OFF, created_at: START });
    const asked = vi.spyOn(b.broker, 'getOrder').mockResolvedValue(null), after = async (days: number): Promise<boolean> => { asked.mockClear(); b.clock.now = new Date(Date.parse(START) + days * 86_400_000).toISOString(); await tick(b.desk, b.account); return asked.mock.calls.length > 0; };
    expect([await after(1), await after(6.9), await after(7.1), await after(60)], String(coin)).toEqual([true, true, coin, coin]);
    await b.insert('order_events', { id: pid(), order_id: id, status: 'cancelled', note: CLOSED_THERE, created_at: START });
    expect(await after(1)).toBe(false);
  }
});

test('a comparison from before orders were looked at is read as one without any', async () => {
  const { b } = await off(), [last] = await all<{ note: string }>("SELECT note FROM job_runs WHERE step = 'reconcile' AND agent = ? ORDER BY rowid DESC LIMIT 1", b.account), note = JSON.parse(last!.note) as { account: { orders?: unknown } };
  delete note.account.orders;
  await b.insert('job_runs', { id: pid(), step: 'reconcile', agent: b.account, started_at: b.clock.now, finished_at: b.clock.now, ok: 0, note: JSON.stringify(note), created_at: b.clock.now });
  expect(await seen()).toMatchObject({ differences: { length: 2 }, orders: [] });
  await round(b);
  expect((await seen()).can_accept).toBe(true);
});

/** Alpaca neither lists this order nor knows its id, although it has it. The answer brings it back. */
const hide = async (b: Bench, ours: string): Promise<() => void> => {
  const get = b.broker.getOrder.bind(b.broker), open = b.broker.openOrders.bind(b.broker);
  b.broker.getOrder = async id => (id === ours ? null : get(id));
  b.broker.openOrders = async () => (await open()).filter(o => o.clientOrderId !== ours);
  return () => { b.broker.getOrder = get; b.broker.openOrders = open; };
};
/** The Owner takes the only order that does not match off the records. */
const takeOnlyOrder = async (b: Bench, own: Phone): Promise<void> => {
  await round(b); await round(b);
  const { orders } = await seen(), body = { differences: [], orders };
  expect(orders).toHaveLength(1);
  expect((await send('/accept', { ...body, proof: await own.sign(OrderChallenge.parse((await send('/challenge', body))[1]).challenge) }))[0]).toBe(200);
};
const rejectedStops = async (b: Bench): Promise<number> => (await all("SELECT 1 FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'stop' AND s.status = 'rejected'", b.account)).length;

test('a sale that was taken off comes back with a part sold, after Alpaca has turned the new stop down because of it: the rest gets its stop', async () => {
  const { b, own, back: whole } = await vanished(true, 0n, true), id = pid(), ours = `pentad-${id}-exit`;
  whole(); // here nothing has vanished yet
  const shown = await b.propose(id, { side: 'sell', madeAt: b.clock.now });
  await approve(b.desk, id);
  b.broker.fillAtMost(ours, 0n);
  await confirmWith(b.desk, id, shown, touching(own));
  const back = await hide(b, ours);
  await takeOnlyOrder(b, own);
  for (let i = 0; i < 6; i++) await cron(b);
  expect(await rejectedStops(b)).toBeGreaterThan(1);
  b.broker.fillAtMost(ours, d('4'));
  await b.broker.positions();
  back();
  for (let i = 0; i < 7; i++) await cron(b);
  expect(await b.broker.positions()).toMatchObject([{ qty: d('5.895') }]);
  expect((await b.broker.openOrders()).map(o => [o.type, o.qty])).toEqual([['stop', d('5.895')]]);
  expect(await seen()).toMatchObject({ differences: [], orders: [], settled: true });
});

test.each<[string, boolean, bigint]>([['no split', false, 0n], ['a split overnight', true, 0n], ['a split overnight, and a hundredth of a share that nobody can explain', true, d('0.01')]])('a buy that was filled in part, taken off, and comes back filled whole, after the stop for the part was turned down: all of it gets its stop, and a number that does not fit gets none: %s', async (_, split, extra) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const b = await bench(START), own = await ownPhone(db, makeEnv().RAW, b.account, ORIGIN), id = pid(), ours = `pentad-${id}-entry`;
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  await reconcile(b.desk, b.account);
  const shown = await b.propose(id);
  await approve(b.desk, id); await confirmWith(b.desk, id, shown, touching(own));
  b.broker.fillAtMost(ours, d('4'));
  b.clock.now = '2026-12-30T14:31:00.000Z'; b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  const lost = vi.spyOn(b.broker, 'cancelOrder').mockRejectedValue(new BrokerError('no_answer', 'x')); // the rest was to be cancelled, and that got lost
  await cron(b);
  const back = await hide(b, ours);
  lost.mockRestore();
  await takeOnlyOrder(b, own);
  for (let i = 0; i < 4; i++) await cron(b);
  expect(await rejectedStops(b)).toBeGreaterThan(0);
  b.broker.fillAtMost(ours, d('9.895'));
  await b.broker.positions();
  // While nobody has heard of it, the gap it left is shown and not offered.
  await round(b); await round(b); await round(b);
  expect(await seen()).toMatchObject({ differences: [{ kind: 'cash' }, { kind: 'holding', symbol: 'NOVA' }], can_accept: false });
  expect((await all<{ body: string }>("SELECT body FROM notifications WHERE account_id = ? AND title = 'NOVA has no stop-loss'", b.account)).some(n => n.body.includes('split'))).toBe(false);
  if (split) {
    b.clock.now = '2026-12-31T14:31:00.000Z'; vi.setSystemTime(new Date(b.clock.now)); b.desk.prices = quoted(d('206.3'), () => b.clock.now);
    b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ kind: 'forward_split', exDate: '2026-12-31', factor: 2 }] }) };
    b.broker.outside({ kind: 'split', symbol: 'NOVA', side: null, qty: d('9.895'), price: null, amountCents: 0n });
    if (extra) b.broker.outside({ ...none, kind: 'other', symbol: 'NOVA', qty: extra, amountCents: null }, false);
    for (let i = 0; i < 3; i++) await cron(b);
    expect((await b.broker.openOrders()).filter(o => o.type === 'stop')).toEqual([]);
  }
  back();
  for (let i = 0; i < 7; i++) await cron(b);
  if (extra) { expect((await b.broker.openOrders()).filter(o => o.type === 'stop')).toEqual([]); return; }
  expect((await b.broker.openOrders()).map(o => [o.type, o.qty, o.stopPrice])).toEqual([['stop', d(split ? '19.79' : '9.895'), d(split ? '190' : '380')]]);
  expect(await seen()).toMatchObject({ differences: [], orders: [], settled: true });
});

test('a gap the other way, which such an order cannot have made, is offered as ever', async () => {
  const v = await vanished(false), { b } = v; // a buy
  await takeOff(v);
  b.broker.outside({ ...none, kind: 'other', symbol: 'NOVA', qty: d('-1'), amountCents: null }, false);
  await round(b); await round(b);
  expect(await seen()).toMatchObject({ differences: [{ symbol: 'NOVA', alpaca_qty: '-1' }], can_accept: true });
});

test('an order that was taken off is watched: when no round has worked for ten minutes, the Owner is told, with nothing else open', async () => {
  const v = await vanished(false), { b } = v;
  await takeOff(v);
  await cron(b);
  expect(await lookIn(db, b.account, b.clock.now)).toBe(false);
  later(b, 11 * 60);
  expect(await lookIn(db, b.account, b.clock.now)).toBe(true);
});
