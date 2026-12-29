// BRK-034: the Owner takes Alpaca's figures over, with his passkey and for exactly what he saw.
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Differences, ErrorBody, OrderChallenge, type Difference, type MissingOrder } from '@pentad/shared/schemas';
import { aboutFigures, acceptFigures, differencesNow } from '../../src/broker/accept.ts';
import { approve, confirm as confirmWith } from '../../src/broker/decide.ts';
import { BrokerError } from '../../src/broker/broker.ts';
import { askOwner, prover } from '../../src/broker/passkeys.ts';
import { reconcile } from '../../src/broker/reconcile.ts';
import { switchState } from '../../src/broker/switch.ts';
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
  const cash = { kind: 'cash', alpaca_cents: 1, pentad_cents: 2 } as const, share = { kind: 'holding', symbol: 'NOVA', alpaca_qty: '1', pentad_qty: '2' } as const;
  const all = await Promise.all([about(cash), about({ ...cash, alpaca_cents: 3 }), about({ ...cash, pentad_cents: 3 }), about(share), about({ ...share, alpaca_qty: '3' }), about({ ...share, pentad_qty: '3' }), about({ ...share, symbol: 'WHOL' }), about(cash, share), about({ id: 'o1', symbol: 'NOVA' }), about({ id: 'o2', symbol: 'NOVA' }), about({ id: 'o1', symbol: 'WHOL' }), about(cash, { id: 'o1', symbol: 'NOVA' })]);
  expect(new Set(all).size).toBe(all.length);
});

/** A buy that waits at Alpaca, or a holding's stop, and then Alpaca has never heard of it. */
const vanished = async (stop: boolean, cash = 0n): Promise<{ b: Bench; own: Phone; order: MissingOrder }> => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const b = await bench(START, stop ? { prices: { NOVA: [{ at: '2026-12-29T20:59:00Z', price: d('412.6') }] } } : {}), own = await ownPhone(db, makeEnv().RAW, b.account, ORIGIN);
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  await reconcile(b.desk, b.account);
  const id = pid(), shown = await b.propose(id);
  await approve(b.desk, id);
  // Confirmed with the same phone: the account has one passkey.
  const { hostname: host } = new URL(ORIGIN), here = { mode: 'paper', origin: ORIGIN, host } as const, raw = makeEnv().RAW;
  await confirmWith(b.desk, id, shown, async (account, about, now) => {
    const asked = await askOwner(db, raw, here, account, about, now);
    return 'refused' in asked ? asked : prover(db, raw, here, await own.sign(asked.challenge))(account, about, now);
  });
  if (stop) { b.clock.now = '2026-12-30T14:31:00.000Z'; b.desk.prices = quoted(d('412.6'), () => b.clock.now); await round(b); }
  expect(await round(b)).toEqual([]);
  const [row] = await all<{ id: string; ours: string }>("SELECT id, client_order_id AS ours FROM orders WHERE account_id = ? AND purpose = ?", b.account, stop ? 'stop' : 'entry');
  const get = b.broker.getOrder.bind(b.broker), open = b.broker.openOrders.bind(b.broker);
  b.broker.getOrder = async ours => (ours === row!.ours ? null : get(ours));
  b.broker.openOrders = async () => (await open()).filter(o => o.clientOrderId !== row!.ours);
  if (stop) await b.broker.cancelOrder((await get(row!.ours))!.brokerOrderId); // really gone: it holds no shares back
  if (cash) b.broker.outside({ ...none, kind: 'other', amountCents: cash }, false);
  return { b, own, order: { id: row!.id, symbol: 'NOVA' } };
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
    expect(await statusOf(order.id)).toEqual({ status: 'cancelled', note: 'Alpaca has no such order; taken off the records by the Owner' });
    expect(await all("SELECT symbol, amount_cents AS cents, detail_json ->> 'order' AS ended FROM external_events WHERE account_id = ? AND kind = 'accepted' ORDER BY rowid", b.account)).toEqual([...(cash ? [{ symbol: null, cents: -1, ended: null }] : []), { symbol: 'NOVA', cents: null, ended: order.id }]);
    const [wrote] = await all<{ shown: string }>("SELECT shown_json AS shown FROM owner_actions WHERE account_id = ? AND action = 'accept_account'", b.account);
    expect(JSON.parse(wrote!.shown)).toMatchObject(body);
    expect([await round(b), await round(b)]).toEqual([[], []]);
    expect(await seen()).toMatchObject({ orders: [], settled: true });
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
