// APP-268, ADR-031, ADR-036: the Owner's own sale of a whole holding, on the fake broker. The numbers in the names are those of the
// security review's conditions.
import { Hono } from 'hono';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { ConfirmResult, OrderStatus, Orders, OwnOrderResult, ProposalDetail, Proposals, Ticket } from '@pentad/shared/schemas';
import { BrokerError } from '../../src/broker/broker.ts';
import { approve, askable, confirm as confirmWith, skip, type Shown } from '../../src/broker/decide.ts';
import { deskFor } from '../../src/broker/desk.ts';
import { remind } from '../../src/broker/ending.ts';
import { ownState, sellOwn } from '../../src/broker/own.ts';
import { readGateState } from '../../src/broker/state.ts';
import { reconcile } from '../../src/broker/reconcile.ts';
import { turnOn } from '../../src/broker/switch.ts';
import { tick } from '../../src/broker/watch.ts';
import type { App } from '../../src/env.ts';
import { idempotent } from '../../src/idempotency.ts';
import { waitingNames } from '../../src/news/beside.ts';
import { order, orders } from '../../src/routes/orders.ts';
import { ownOrders, ticket } from '../../src/routes/own-order.ts';
import { proposalChanges } from '../../src/routes/proposal-changes.ts';
import { proposal, proposals } from '../../src/routes/proposals.ts';
import { duePushes } from '../../src/storage/push.ts';
import { alpacaSays, ask, makeEnv, serveKeys } from '../helpers.ts';
import { ownPhone, tapping, willing } from '../passkeys.ts';
import { all, bench, confirm, db, pid, type Bench } from './bench.ts';
import { d } from './market.ts';

beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); alpacaSays(); await db.batch(['accounts', 'idempotency_keys'].map(t => db.prepare(`DELETE FROM ${t}`))); });

const OPEN = '2026-12-30T17:05:00Z', CLOSED = '2026-12-30T21:46:00Z', ORIGIN = 'https://pentad-preview.example.workers.dev';
const PRICES = { prices: {
  NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }, { at: '2026-12-30T17:00:00Z', price: d('412.6') }, { at: '2026-12-30T20:59:00Z', price: d('412.6') }, { at: '2026-12-31T14:30:00Z', price: d('412.6') }],
  WHOL: [{ at: '2026-12-30T17:00:00Z', price: d('10') }], 'COIN/USD': [{ at: '2026-12-30T17:00:00Z', price: d('183.5') }],
} };
/** 9.895 NOVA, bought by the agents' proposal at 412.60 on Tuesday evening, with its stop-loss resting. */
const holding = async (at = OPEN): Promise<Bench> => {
  const b = await bench(undefined, PRICES), id = pid();
  const shown = await b.propose(id);
  await approve(b.desk, id);
  await confirm(b.desk, id, shown);
  b.clock.now = '2026-12-30T15:00:00Z';
  await tick(b.desk, b.account);
  b.clock.now = at;
  await tick(b.desk, b.account);
  return b;
};
const gift = (b: Bench, symbol: string, qty: string): void => b.broker.outside({ kind: 'fill', symbol, side: 'buy', price: d('10'), amountCents: 0n, qty: d(qty) });
const make = async (b: Bench, symbol = 'NOVA'): Promise<string> => {
  const made = await sellOwn(b.desk, b.account, symbol);
  if ('refused' in made || !made.checked.ok) throw new Error(JSON.stringify('refused' in made ? made.refused : [made.checked.risk.checks.filter(c => !c.ok), made.checked.reasons]));
  return made.proposalId;
};
const ALL: Shown = { qty: d('9.895'), limitPrice: null, stopPrice: null, maxCostCents: null };
const later = (b: Bench, seconds: number): void => { b.clock.now = new Date(Date.parse(b.clock.now) + seconds * 1000).toISOString(); };
const held = async (b: Bench): Promise<unknown[]> => (await b.broker.positions()).map(p => [p.symbol, p.qty]);
const resting = async (b: Bench): Promise<unknown[]> => (await b.broker.openOrders()).map(o => [o.symbol, o.side, o.type, o.qty]);
const exits = (b: Bench): Promise<unknown[]> => all("SELECT id FROM orders WHERE account_id = ? AND purpose = 'exit'", b.account);
const events = (id: string): Promise<unknown[]> => all('SELECT status, note FROM proposal_events WHERE proposal_id = ? ORDER BY rowid', id);
const STOP = ['NOVA', 'sell', 'stop', d('9.895')];

const site = (b: Bench, { signedIn = new Date(), open = true, desk = b.desk, env = makeEnv({ DATA_SOURCE: 'live' }) }: { signedIn?: Date | null; open?: boolean; desk?: Bench['desk'] | null; env?: ReturnType<typeof makeEnv> } = {}) => {
  const its = (): typeof desk => desk;
  const app = new Hono<App>().use('*', async (c, next) => { if (signedIn) c.set('tokenIssuedAt', signedIn); await next(); }).use('/api/*', idempotent);
  app.route('/api/proposals', proposalChanges(its)).route('/api/assets', ownOrders(its, open));
  app.get('/api/assets/:symbol/ticket', ticket(its, open)).get('/api/proposals', proposals(its)).get('/api/proposals/:id', proposal(its)).get('/api/orders', orders).get('/api/orders/:id', order(its));
  const post = tapping((path, body = {}, key = pid().padEnd(16, 'x')) => ask(`/api/${path}`, { app, method: 'POST', headers: { 'idempotency-key': key, origin: ORIGIN }, body: JSON.stringify(body), env }), () => ownPhone(db, env.RAW, b.account, ORIGIN));
  return { app, env, post, get: (path: string): Promise<Response> => ask(`/api/${path}`, { app, env }) };
};
const known = (b: Bench): Promise<void> => b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-12-01T00:00:00Z' });
const code = async (res: Response): Promise<unknown[]> => [res.status, (await res.json<{ error?: { code: string } }>()).error?.code];

test('S1, APP-268: the whole way through the app: the form, one tap, Review order, the passkey, and the holding is sold by one order', async () => {
  const b = await bench(OPEN, PRICES), { post, get } = site(b);
  gift(b, 'NOVA', '9.895');
  await known(b);
  expect(Ticket.parse(await (await get('assets/NOVA/ticket')).json())).toMatchObject({ why_not: null, held_qty: '9.895', held_cents: 408_268, unit: 'shares' });
  const made = OwnOrderResult.parse(await (await post('assets/NOVA/order', { side: 'sell' })).json());
  expect(made).toMatchObject({ outcome: 'ready', risk: { passed: 5 }, reasons: [] });
  expect([await exits(b), await resting(b)]).toEqual([[], []]); // the tap sent nothing
  const shown = ProposalDetail.parse(await (await get(`proposals/${made.proposal_id}`)).json());
  expect(shown.proposal).toMatchObject({ origin: 'owner', status: 'approved', side: 'sell', qty: '9.895', order_type: 'market', run_id: null, against: null, why: { fundamentals: null, sentiment: null, technicals: null }, lapses_at: '2026-12-30T17:15:00.000Z', ends_at: '2026-12-30T17:15:00.000Z' });
  const sent = ConfirmResult.parse(await (await post(`proposals/${made.proposal_id}/confirm`, { qty: '9.895', limit_price: null, stop_price: null, max_cost_cents: null })).json());
  expect(sent).toMatchObject({ outcome: 'sent', risk: { passed: 5 } });
  await tick(b.desk, b.account);
  expect([await held(b), await resting(b), (await exits(b)).length]).toEqual([[], [], 1]);
  expect(OrderStatus.parse(await (await get(`orders/${sent.order_id!}`)).json()).order).toMatchObject({ origin: 'owner', status: 'filled' });
  expect(Orders.parse(await (await get('orders')).json()).orders.map(o => [o.side, o.origin])).toEqual([['sell', 'owner']]);
});

test.each([
  ['a quantity', { side: 'sell', qty: '1' }], ['a price', { side: 'sell', limit_price: '1' }], ['an account', { side: 'sell', account_id: 'x' }], ['no side', {}], ['another side', { side: 'short' }], ['a sale with an amount', { side: 'sell', amount_cents: 1 }], ['a list', [{ side: 'sell' }]],
])('S2: the request gives the name and the side and nothing else: %s is refused', async (_, body) => {
  const b = await holding();
  await known(b);
  expect(await code(await site(b).post('assets/NOVA/order', body))).toEqual([400, 'bad_request']);
  expect(await all("SELECT 1 FROM proposals WHERE account_id = ? AND origin = 'owner'", b.account)).toEqual([]);
});

const unmade = async (b: Bench): Promise<void> => { expect(await all("SELECT 1 FROM owner_actions WHERE account_id = ? AND action = 'sell_by_hand'", b.account)).toEqual([]); };
test('S3: without a connected account there is no own order', async () => {
  const b = await holding(), { post, get } = site(b, { desk: null });
  await known(b);
  expect(await code(await post('assets/NOVA/order', { side: 'sell' }))).toEqual([409, 'not_connected']);
  expect(Ticket.parse(await (await get('assets/NOVA/ticket')).json())).toMatchObject({ why_not: { code: 'not_connected' }, held_qty: null, value_cents: null });
  await unmade(b);
});
test('S3: in live mode there is no own order, by the setting and by the desk', async () => {
  const b = await holding();
  await known(b);
  expect(await code(await site(b, { env: makeEnv({ DATA_SOURCE: 'live', TRADING_MODE: 'live' }) }).post('assets/NOVA/order', { side: 'sell' }))).toEqual([409, 'practice']);
  expect(await code(await site(b, { desk: { ...b.desk, tradingMode: 'live' } }).post('assets/NOVA/order', { side: 'sell' }))).toEqual([409, 'practice']);
  await unmade(b);
});
test('S3: a sign-in older than a day, or of unknown age as the health check\'s is, makes no own order', async () => {
  const b = await holding();
  await known(b);
  for (const signedIn of [new Date(Date.now() - 24 * 3_600_000 - 60_000), null]) expect(await code(await site(b, { signedIn }).post('assets/NOVA/order', { side: 'sell' }))).toEqual([401, 'sign_in_again']);
  await unmade(b);
});
test('S3: without an idempotency key, or from another page, there is no own order', async () => {
  const b = await holding(), { app, env } = site(b), body = JSON.stringify({ side: 'sell' });
  await known(b);
  expect(await code(await ask('/api/assets/NOVA/order', { app, method: 'POST', headers: { origin: ORIGIN }, body, env }))).toEqual([400, 'no_idempotency_key']);
  expect(await code(await ask('/api/assets/NOVA/order', { app, method: 'POST', headers: { origin: 'https://elsewhere.example', 'idempotency-key': 'k'.repeat(16) }, body, env }))).toEqual([403, 'wrong_origin']);
  await unmade(b);
});
test('S3: as Pentad is set up now it is switched off, whatever else is connected, and the broker is not asked', async () => {
  const b = await holding(), { post, get } = site(b, { open: false }), positions = vi.spyOn(b.broker, 'positions');
  await known(b);
  expect(deskFor(makeEnv({ DATA_SOURCE: 'live', BROKER: 'alpaca', ALPACA_KEY_ID: 'x', ALPACA_SECRET_KEY: 'x' } as never))).toBeNull();
  expect(await code(await post('assets/NOVA/order', { side: 'sell' }))).toEqual([409, 'practice']);
  expect(Ticket.parse(await (await get('assets/NOVA/ticket')).json()).why_not).toEqual({ code: 'practice', proposal_id: null });
  expect(positions).not.toHaveBeenCalled();
  await unmade(b);
});
test('a buy by hand is not there yet, and what is not held cannot be sold', async () => {
  const b = await holding(), { post } = site(b);
  await known(b);
  expect(await code(await post('assets/WHOL/order', { side: 'buy', amount_cents: 10_000 }))).toEqual([409, 'practice']);
  expect(await code(await post('assets/WHOL/order', { side: 'sell' }))).toEqual([409, 'not_held']);
  await unmade(b);
});

test('S4: with New York closed the price has to be from the session that is stored with the order, and the sale waits with its stop-loss in place', async () => {
  const b = await holding(CLOSED), id = await make(b);
  expect(await all("SELECT a.subject_id AS symbol, a.shown_json ->> 'session_date' AS day, a.shown_json ->> 'held' AS held, p.reference_price AS price FROM proposals p JOIN owner_actions a ON 'owner:' || a.id = p.run_id WHERE p.id = ?", id))
    .toEqual([{ symbol: 'NOVA', day: '2026-12-30', held: '9895000000', price: '412.6' }]);
  expect(await confirm(b.desk, id, ALL)).toMatchObject({ outcome: 'waiting' });
  expect((await resting(b)).every(o => (o as unknown[])[2] === "stop")).toBe(true);
  b.clock.now = '2026-12-31T14:31:00Z';
  await tick(b.desk, b.account);
  await tick(b.desk, b.account);
  expect([await held(b), (await exits(b)).length]).toEqual([[], 1]);
});
test('S4: a price from before that session makes no own order, and without the calendar there is none either', async () => {
  const b = await holding(CLOSED);
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d('412.6'), at: '2026-12-29T20:59:00Z' }])) };
  expect(await sellOwn(b.desk, b.account, 'NOVA')).toEqual({ refused: { code: 'no_price', proposal_id: null } });
  b.desk.sessions = { on: async () => undefined };
  expect(await sellOwn(b.desk, b.account, 'NOVA')).toEqual({ refused: { code: 'not_read', proposal_id: null } });
  await unmade(b);
});

test('S5: ten minutes after it was made it is over, whatever was tapped in between, and the passkey is not asked', async () => {
  const b = await holding(), id = await make(b), { get } = site(b);
  await known(b);
  later(b, 540);
  expect('refused' in await approve(b.desk, id)).toBe(false); // approving again gives it no more time
  later(b, 61);
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d('412.6'), at: b.clock.now }])) };
  expect(await approve(b.desk, id)).toEqual({ refused: 'own_lapsed' });
  expect(await askable(b.desk, id, ALL)).toEqual({ refused: 'own_lapsed' });
  expect(await confirm(b.desk, id, ALL)).toEqual({ refused: 'own_lapsed' });
  expect(ProposalDetail.parse(await (await get(`proposals/${id}`)).json()).proposal).toMatchObject({ status: 'expired', expired_because: 'own_lapsed' });
  await tick(b.desk, b.account);
  expect((await events(id)).at(-1)).toEqual({ status: 'expired', note: 'not confirmed within ten minutes' });
  expect([await exits(b), await resting(b)]).toEqual([[], [STOP]]);
  await make(b); // and it holds up no new one
});
test('S5: an evening run that begins ends it, and one that Alpaca never got does not go again after its ten minutes', async () => {
  const b = await holding(), id = await make(b), { get } = site(b);
  await known(b);
  later(b, 30);
  await b.insert('runs', { id: `daily-${b.account}-2026-12-30`, account_id: b.account, london_date: '2026-12-30', us_session_date: '2026-12-30', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: b.clock.now });
  expect(await confirm(b.desk, id, ALL)).toEqual({ refused: 'own_lapsed' });
  expect(ProposalDetail.parse(await (await get(`proposals/${id}`)).json()).proposal).toMatchObject({ status: 'expired', expired_because: 'newer_run' });

  const c = await holding(), lost = await make(c);
  vi.spyOn(c.broker, 'cancelOrder').mockRejectedValue(new BrokerError('no_answer', 'no answer'));
  expect(await confirm(c.desk, lost, ALL)).toMatchObject({ outcome: 'not_sent' });
  vi.restoreAllMocks();
  expect(await askable(c.desk, lost, ALL)).toHaveProperty('about');
  later(c, 601);
  expect(await askable(c.desk, lost, ALL)).toEqual({ refused: 'own_lapsed' });
  expect(await confirm(c.desk, lost, ALL)).toEqual({ refused: 'own_lapsed' });
  expect(await held(c)).toEqual([['NOVA', d('9.895')]]);
  // It is over for good ten minutes after it was last tried, and holds up no new one.
  await tick(c.desk, c.account);
  c.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d('412.6'), at: c.clock.now }])) };
  expect(await confirm(c.desk, await make(c), ALL)).toMatchObject({ outcome: expect.stringMatching(/accepted|filled/) });
  expect(await exits(c)).toHaveLength(2);
});
test('S5: one that got no answer is given up ten minutes after it was last sent, not after it was made, and is looked for an hour longer', async () => {
  const b = await holding(CLOSED), id = await make(b);
  expect(await confirm(b.desk, id, ALL)).toMatchObject({ outcome: 'waiting' });
  b.clock.now = '2026-12-31T14:31:00Z';
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d('412.6'), at: b.clock.now }])) };
  const place = b.broker.placeOrder.bind(b.broker);
  const lost: Parameters<typeof place>[0][] = [];
  b.broker.placeOrder = async o => { if (o.purpose !== 'exit') return place(o); lost.push(o); throw new BrokerError('no_answer', 'no answer'); };
  const last = async (): Promise<unknown> => (await all("SELECT e.status FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.proposal_id = ? ORDER BY e.rowid DESC LIMIT 1", id))[0];
  await tick(b.desk, b.account);
  for (let k = 0; k < 9; k++) { later(b, 60); await tick(b.desk, b.account); }
  expect([lost.length, await last()]).toEqual([1, { status: 'not_sent' }]); // made the evening before, and still not given up
  expect(await all("SELECT body FROM notifications WHERE account_id = ? AND title = 'NOVA sale was not sent'", b.account)).toEqual([{ body: 'Alpaca did not get it. You can make a new one in about ten minutes.' }]);
  for (let k = 0; k < 3; k++) { later(b, 60); await tick(b.desk, b.account); }
  expect(await last()).toEqual({ status: 'cancelled' });
  // Now it arrives after all. The next round finds it by its own id, whether or not a comparison is due.
  await b.broker.cancelOrder((await b.broker.openOrders()).find(o => o.type === 'stop')!.brokerOrderId);
  later(b, 1_800);
  await place(lost[0]!);
  await tick(b.desk, b.account);
  expect(await last()).toEqual({ status: 'filled' });
  expect([await held(b), await all("SELECT COUNT(*) AS n FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.proposal_id = ?", id)]).toEqual([[], [{ n: 1 }]]);
});
test('S5: an evening run that begins in the same seconds ends it: while it is made, and while Confirm checks', async () => {
  const begins = (b: Bench): Promise<void> => b.insert('runs', { id: `daily-${b.account}-2026-12-30`, account_id: b.account, london_date: '2026-12-30', us_session_date: '2026-12-30', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: b.clock.now });
  const during = (b: Bench): void => { const clock = b.broker.clock.bind(b.broker); b.broker.clock = async () => { b.broker.clock = clock; await begins(b); later(b, 1); return clock(); }; };
  const b = await holding();
  during(b);
  expect(await confirm(b.desk, await make(b), ALL)).toEqual({ refused: 'own_lapsed' });
  const c = await holding(), id = await make(c);
  during(c);
  expect(await confirm(c.desk, id, ALL)).toEqual({ refused: 'own_lapsed' });
  expect([await exits(b), await exits(c)]).toEqual([[], []]);
});
test('S14: a name that was never on the list is not asked for at Alpaca', async () => {
  const b = await holding(), asked = (['positions', 'asset', 'account'] as const).map(call => vi.spyOn(b.broker, call)), prices = vi.spyOn(b.desk.prices, 'latest');
  expect(await sellOwn(b.desk, b.account, '../v2/orders')).toEqual({ refused: { code: 'ticker_unclear', proposal_id: null } });
  for (const call of [...asked, prices]) expect(call).not.toHaveBeenCalled();
});
test('S5: while an evening run goes on there is no new own order, and a confirmed sale is not ended by one', async () => {
  const b = await holding(CLOSED), id = await make(b), run = `daily-${b.account}-2026-12-30`;
  expect(await confirm(b.desk, id, ALL)).toMatchObject({ outcome: 'waiting' });
  later(b, 30);
  await b.insert('runs', { id: run, account_id: b.account, london_date: '2026-12-30', us_session_date: '2026-12-30', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: b.clock.now });
  await b.insert('run_events', { id: `${run}-1`, run_id: run, status: 'running', created_at: b.clock.now });
  expect((await ownState(b.desk, b.account, 'NOVA')).why).toEqual({ code: 'evening_run', proposal_id: null });
  await tick(b.desk, b.account);
  expect((await events(id)).map(e => (e as { status: string }).status)).toEqual(['approved', 'confirmed']);
  // The run reads the name as one with an order open, so it proposes no second sale of it.
  expect((await readGateState(b.desk, b.account)).busySymbols?.has('NOVA')).toBe(true);
  await b.insert('run_events', { id: `${run}-2`, run_id: run, status: 'complete', created_at: b.clock.now });
  expect((await ownState(b.desk, b.account, 'NOVA')).why).toBeNull();
});

test('S9: one own order waits at a time, whatever its name, and of two taps at the same moment one is made', async () => {
  const b = await holding();
  gift(b, 'WHOL', '3');
  const [one, two] = await Promise.all([sellOwn(b.desk, b.account, 'NOVA'), sellOwn(b.desk, b.account, 'WHOL')]);
  const made = [one, two].find(x => 'proposalId' in x) as { proposalId: string };
  expect([one, two]).toContainEqual({ refused: { code: 'own_waiting', proposal_id: made.proposalId } });
  expect(await all("SELECT id FROM proposals WHERE account_id = ? AND origin = 'owner'", b.account)).toEqual([{ id: made.proposalId }]);
  await skip(b.desk, made.proposalId);
  expect((await ownState(b.desk, b.account, 'NOVA')).why).toBeNull();
});
test('S9: an own buy that waits holds up a sale for one tap on "Don\'t send" and no longer', async () => {
  const b = await holding(), id = pid(), action = pid();
  await b.insert('owner_actions', { id: action, account_id: b.account, action: 'buy_by_hand', subject_kind: 'asset', subject_id: 'WHOL', shown_json: '{}', created_at: b.clock.now });
  await b.insert('proposals', { id, run_id: `owner:${action}`, account_id: b.account, call_id: `owner:${action}`, symbol: 'WHOL', side: 'buy', qty: '1', order_type: 'limit', limit_price: '10', stop_price: '9.2', max_cost_cents: 1_000, reference_price: '10', initial_status: 'awaiting_approval', mode: 'paper', origin: 'owner', created_at: b.clock.now });
  expect(await sellOwn(b.desk, b.account, 'NOVA')).toEqual({ refused: { code: 'own_waiting', proposal_id: id } });
  expect(await skip(b.desk, id)).toEqual({ skipped: true });
  expect(await confirm(b.desk, await make(b), ALL)).toMatchObject({ outcome: expect.stringMatching(/accepted|filled/) });
});
test('an own buy of a coin that Alpaca has stays open past its ten minutes: they are for the passkey, not for the order', async () => {
  const b = await bench(OPEN, PRICES), id = pid(), action = pid(), shown: Shown = { qty: d('2'), limitPrice: d('150'), stopPrice: d('138'), maxCostCents: 30_000n };
  await b.insert('owner_actions', { id: action, account_id: b.account, action: 'buy_by_hand', subject_kind: 'asset', subject_id: 'COIN/USD', shown_json: '{}', created_at: b.clock.now });
  await b.insert('proposals', { id, run_id: `owner:${action}`, account_id: b.account, call_id: `owner:${action}`, symbol: 'COIN/USD', side: 'buy', qty: '2', order_type: 'limit', limit_price: '150', stop_price: '138', max_cost_cents: 30_000, reference_price: '150', initial_status: 'awaiting_approval', mode: 'paper', origin: 'owner', created_at: b.clock.now });
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d('150.2'), at: b.clock.now }])) };
  const yes = await approve(b.desk, id);
  expect('refused' in yes ? yes : yes.checked.reasons).toEqual([]);
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
  later(b, 1_200);
  await tick(b.desk, b.account);
  expect((await b.broker.openOrders()).map(o => [o.symbol, o.side])).toEqual([['COIN/USD', 'buy']]);
});
test('S9: two confirmations at the same moment make one order; the agents\' own sale of the name loses against it', async () => {
  const b = await holding(), theirs = pid();
  await b.propose(theirs, { side: 'sell', madeAt: '2026-12-30T17:04:00Z' });
  await approve(b.desk, theirs);
  const id = await make(b);
  await Promise.all([confirm(b.desk, id, ALL), confirm(b.desk, id, ALL)]);
  const after = await confirm(b.desk, theirs, ALL);
  expect('refused' in after || after.outcome === 'blocked').toBe(true);
  await tick(b.desk, b.account);
  expect([(await exits(b)).length, await held(b)]).toEqual([1, []]);
});

test('S11: twenty tries a day, refused ones among them, and the next London day begins anew', async () => {
  const b = await holding(), tries = async (n: number, at: string): Promise<void> => { for (let i = 0; i < n; i++) await b.insert('idempotency_keys', { key: pid(), route: 'POST /api/assets/NOVA/order', body_hash: 'x', status: 409, created_at: at }); };
  await tries(25, '2026-12-29T23:59:00Z');
  await tries(19, '2026-12-30T00:01:00Z');
  expect((await ownState(b.desk, b.account, 'NOVA')).why).toBeNull();
  await tries(1, '2026-12-30T16:00:00Z'); // the twentieth is this one itself
  expect((await ownState(b.desk, b.account, 'NOVA')).why).toEqual({ code: 'tries_used', proposal_id: null });
  await skip(b.desk, await make(b));
  await tries(1, '2026-12-30T16:01:00Z');
  expect(await sellOwn(b.desk, b.account, 'NOVA')).toEqual({ refused: { code: 'tries_used', proposal_id: null } });
});
test('S11: the route counts what it refuses', async () => {
  const b = await holding(), { post } = site(b);
  await known(b);
  await post('assets/NOVA/order', { side: 'nothing' });
  expect(await all("SELECT route FROM idempotency_keys WHERE route LIKE 'POST /api/assets/%/order'")).toHaveLength(1);
});

test('S12: Stop ends the one that waits, and while trading is stopped there is none', async () => {
  const b = await holding(), id = await make(b);
  await turnOn(db, b.account, 'owner', 'x', b.clock.now);
  expect((await events(id)).at(-1)).toEqual({ status: 'expired', note: 'trading was stopped' });
  expect(await confirm(b.desk, id, ALL)).toEqual({ refused: 'not_waiting' });
  expect(await sellOwn(b.desk, b.account, 'NOVA')).toEqual({ refused: { code: 'stopped', proposal_id: null } });
  expect([await exits(b), await resting(b)]).toEqual([[], [STOP]]);
});

test('S13: a stop-loss that sells at the same moment leaves nothing to sell, and nothing is sold twice', async () => {
  const b = await holding(), id = await make(b), cancel = b.broker.cancelOrder.bind(b.broker);
  b.broker.cancelOrder = async order => { b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', price: d('379.6'), amountCents: 0n, qty: d('9.895') }); await cancel(order); };
  const place = vi.spyOn(b.broker, 'placeOrder');
  expect(await confirm(b.desk, id, ALL)).toMatchObject({ outcome: 'cancelled' });
  expect(place).not.toHaveBeenCalled();
});
test('S13: a stop-loss that sold a part first: the sale on the old figure does not go, and the rest keeps a stop-loss', async () => {
  const b = await holding(), id = await make(b), cancel = b.broker.cancelOrder.bind(b.broker);
  b.broker.cancelOrder = async order => { await cancel(order); b.broker.outside({ kind: 'fill', symbol: 'NOVA', side: 'sell', price: d('379.6'), amountCents: 0n, qty: d('4') }); b.broker.cancelOrder = cancel; };
  expect(await confirm(b.desk, id, ALL)).toMatchObject({ outcome: 'cancelled' });
  later(b, 60);
  await tick(b.desk, b.account);
  expect([await held(b), await resting(b)]).toEqual([[['NOVA', d('5.895')]], [['NOVA', 'sell', 'stop', d('5.895')]]]);
});
test('S13: Alpaca silent after the cancel: nothing is sent, and the next round places the stop-loss again', async () => {
  const b = await holding(), id = await make(b), cancel = b.broker.cancelOrder.bind(b.broker);
  b.broker.cancelOrder = async order => { await cancel(order); b.broker.misbehave('positions', 'lost_answer'); b.broker.cancelOrder = cancel; };
  expect(await confirm(b.desk, id, ALL)).toMatchObject({ outcome: 'not_sent' });
  b.broker.behave();
  later(b, 60);
  await tick(b.desk, b.account);
  expect([await held(b), await resting(b)]).toEqual([[['NOVA', d('9.895')]], [STOP]]);
});
test('S13: the holding changed between the tap and the passkey: Confirm says so and sends nothing', async () => {
  const b = await holding(), id = await make(b);
  gift(b, 'NOVA', '1');
  expect(await confirm(b.desk, id, ALL)).toMatchObject({ outcome: 'blocked', orderId: null });
  expect([await exits(b), await resting(b)]).toEqual([[], [STOP]]);
});

test('S14: a name that Alpaca no longer knows, or knows as something else, is not sold by a guess', async () => {
  const b = await holding(), asset = await b.broker.asset('NOVA');
  for (const answer of [null, { ...asset!, assetClass: 'other' as const }]) {
    vi.spyOn(b.broker, 'asset').mockResolvedValue(answer);
    expect(await sellOwn(b.desk, b.account, 'NOVA')).toEqual({ refused: { code: 'ticker_unclear', proposal_id: null } });
  }
  vi.spyOn(b.broker, 'asset').mockRejectedValue(new BrokerError('no_answer', 'no answer'));
  expect(await sellOwn(b.desk, b.account, 'NOVA')).toEqual({ refused: { code: 'not_read', proposal_id: null } });
  await unmade(b);
});

test('S15: a holding that Pentad never bought can be sold, is marked as the Owner\'s, and the account agrees with the records after it', async () => {
  const b = await bench(OPEN, PRICES);
  gift(b, 'WHOL', '3');
  await reconcile(b.desk, b.account);
  const id = await make(b, 'WHOL');
  expect(await confirm(b.desk, id, { ...ALL, qty: d('3') })).toMatchObject({ outcome: expect.stringMatching(/accepted|filled/) });
  await tick(b.desk, b.account);
  expect(await held(b)).toEqual([]);
  expect(await all("SELECT p.origin, o.purpose FROM orders o JOIN proposals p ON p.id = o.proposal_id WHERE o.account_id = ?", b.account)).toEqual([{ origin: 'owner', purpose: 'exit' }]);
  expect(await reconcile(b.desk, b.account)).toEqual([]);
});

test('S16: the database holds an own order to its own terms, to one order and to one use of what the Owner did', async () => {
  const b = await holding(), id = await make(b), [p] = await all<Record<string, string | number | null>>('SELECT * FROM proposals WHERE id = ?', id);
  await expect(b.insert('proposals', { ...p!, id: pid() })).rejects.toThrow('where it comes from does not hold');
  await expect(b.insert('proposals', { ...p!, id: pid(), origin: null })).rejects.toThrow('where it comes from does not hold');
  const row = (over: object): Record<string, string | number | null> => ({ id: pid(), account_id: b.account, proposal_id: id, parent_order_id: null, client_order_id: pid(), broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'exit', order_type: 'market', time_in_force: 'day', qty: '9.895', limit_price: null, stop_price: null, max_cost_cents: null, created_at: b.clock.now, ...over });
  await expect(b.insert('orders', row({}))).rejects.toThrow(); // not confirmed
  await confirm(b.desk, id, ALL);
  for (const over of [{}, { qty: '19.79' }, { symbol: 'WHOL' }, { side: 'buy', purpose: 'entry' }]) await expect(b.insert('orders', row(over))).rejects.toThrow();
  expect(await exits(b)).toHaveLength(1);
});

test('S17: it stands in no list and no count of the agents\' proposals', async () => {
  const b = await holding(), { get } = site(b);
  await known(b);
  const before = Proposals.parse(await (await get('proposals')).json()), id = await make(b), after = Proposals.parse(await (await get('proposals')).json());
  expect([after.waiting, after.blocked]).toEqual([before.waiting, before.blocked]);
  b.clock.now = '2026-12-30T19:20:00Z';
  await remind(b.desk, b.account);
  expect(await all("SELECT title FROM notifications WHERE account_id = ? AND kind = 'proposal_ending'", b.account)).toEqual([]);
  expect(await waitingNames(db, b.account, 'paper', b.clock.now)).toEqual([]);
  // Everything the agents are graded and reported by goes by a run or a call of theirs, and this row has neither.
  expect(await all('SELECT (SELECT COUNT(*) FROM runs r WHERE r.id = p.run_id) AS runs, (SELECT COUNT(*) FROM calls c WHERE c.id = p.call_id) AS calls, (SELECT COUNT(*) FROM candidates k WHERE k.run_id = p.run_id) AS names FROM proposals p WHERE p.id = ?', id)).toEqual([{ runs: 0, calls: 0, names: 0 }]);
});

test('S17: what the app says of the agents is the same before and after it, word for word', async () => {
  const b = await holding(), env = makeEnv({ DATA_SOURCE: 'live' });
  await known(b);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(b.clock.now), shouldAdvanceTime: true }); // these screens go by the clock itself
  onTestFinished(() => { vi.useRealTimers(); });
  const said = async (): Promise<Record<string, unknown>> => Object.fromEntries(await Promise.all(['scorecard?range=30', 'decisions', 'research', 'runs/latest', 'today', 'agents', 'proposals', 'assets/NOVA'].map(async path => {
    const res = await ask(`/api/${path}`, { env }), rest = { ...await res.json<Record<string, unknown>>(), as_of: null };
    return [path, [res.status, rest]] as const;
  })));
  const before = await said(), id = await make(b);
  expect(await said()).toEqual(before);
  await skip(b.desk, id);
  expect(await said()).toEqual(before);
});

test('S17: one that a check blocks says why, waits for nothing and stands in no count; the bar at the bottom counts no own order', async () => {
  const b = await holding(CLOSED), theirs = pid(), env = makeEnv({ DATA_SOURCE: 'live' }), { post, get } = site(b);
  await known(b);
  await b.propose(theirs, { side: 'sell', madeAt: '2026-12-30T21:42:00Z' });
  await approve(b.desk, theirs);
  expect(await confirm(b.desk, theirs, ALL)).toMatchObject({ outcome: 'waiting' });
  const made = OwnOrderResult.parse(await (await post('assets/NOVA/order', { side: 'sell' })).json());
  expect(made).toMatchObject({ outcome: 'blocked', message: 'A check failed. Nothing was sent.', reasons: ['An order for this name is already open.'] });
  expect(await confirm(b.desk, made.proposal_id, ALL)).toEqual({ refused: 'not_waiting' });
  expect(ProposalDetail.parse(await (await get(`proposals/${made.proposal_id}`)).json()).proposal).toMatchObject({ origin: 'owner', status: 'blocked', reasons: ['An order for this name is already open.'] });
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(b.clock.now), shouldAdvanceTime: true });
  onTestFinished(() => { vi.useRealTimers(); });
  expect(JSON.stringify(await (await ask('/api/agents', { env })).json())).not.toContain(made.proposal_id);
  gift(b, 'COIN/USD', '2');
  b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: n === 'NOVA' ? d('412.6') : d('183.5'), at: n === 'NOVA' ? '2026-12-30T20:59:00Z' : b.clock.now }])) };
  await make(b, 'COIN/USD');
  expect(await (await ask('/api/now', { env })).json()).toMatchObject({ waiting: 0 });
});

test('S18: no code of the agents, the pipeline, the news or the run reaches the code of own orders', () => {
  const files = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  const at = (from: string, to: string): string => new URL(to, `file:///${from.replaceAll('../', '')}`).pathname.slice(1), all = new Map(Object.entries(files).map(([path, text]) => [path.replaceAll('../', ''), text]));
  const reaches = new Set<string>(), walk = (file: string): void => {
    if (reaches.has(file)) return;
    reaches.add(file);
    for (const [, to] of (all.get(file) ?? '').matchAll(/^(?:import|export) (?!type )[^;]*?from '(\.[^']+)'/gm)) walk(at(file, to!));
  };
  const begin = [...all.keys()].filter(f => /^src\/(?:agents|pipeline|news|run|intel)\//.test(f));
  expect(begin.length).toBeGreaterThan(50);
  begin.forEach(walk);
  expect([...reaches].filter(f => /own(?:-order)?\.ts$/.test(f))).toEqual([]);
});

test('S19: after each one every device hears of it, without a figure, whatever its settings say', async () => {
  const b = await holding(), id = await make(b);
  await b.insert('push_subscriptions', { id: pid(), account_id: b.account, endpoint: `https://push.example/${b.account}`, p256dh: 'x', auth: 'x', proposal_alerts: 0, created_at: '2026-12-01T00:00:00Z' });
  const mine = async (): Promise<unknown[]> => all("SELECT title, body FROM notifications WHERE account_id = ? AND title LIKE 'Your own%'", b.account);
  expect(await mine()).toEqual([]); // the tap alone says nothing
  await confirm(b.desk, id, ALL);
  await confirm(b.desk, id, ALL);
  expect(await mine()).toEqual([{ title: 'Your own sale of NOVA', body: 'Confirmed with your passkey. Not you? Stop all trading.' }]);
  expect((await duePushes(db, b.clock.now)).map(n => n.title)).toContain('Your own sale of NOVA');
});

test('without the passkey nothing leaves, and a figure that differs is refused', async () => {
  const b = await holding(), id = await make(b);
  expect(await confirmWith(b.desk, id, ALL, async () => ({ refused: 'proof_needed' }))).toEqual({ refused: 'proof_needed' });
  expect(await confirmWith(b.desk, id, { ...ALL, qty: d('9.894') }, willing(db))).toEqual({ refused: 'screen_differs' });
  expect(await exits(b)).toEqual([]);
});
