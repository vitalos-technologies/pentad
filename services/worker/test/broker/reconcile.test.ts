// BRK-030 to BRK-033, RSK-020 to RSK-025: the account against the journal, and the switch.
import { Hono } from 'hono';
import { expect, test, vi } from 'vitest';
import { ErrorBody, OutsideAnswered, Switched } from '@pentad/shared/schemas';
import { approve } from '../../src/broker/decide.ts';
import { answerOutside, openQuestions, reconcile, reconcileWhenDue } from '../../src/broker/reconcile.ts';
import { switchState, turnOff, turnOn } from '../../src/broker/switch.ts';
import { tick } from '../../src/broker/watch.ts';
import type { App } from '../../src/env.ts';
import { safety } from '../../src/routes/safety.ts';
import { all, bench, pid, quoted, type Bench, type Proposed, confirm } from './bench.ts';
import { sinceLastClose } from '../../src/broker/state.ts';
import { willing } from '../passkeys.ts';
import { d, market } from './market.ts';

const flat = { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }], WHOL: [{ at: '2026-12-29T14:30:00Z', price: d('10') }], 'COIN/USD': [{ at: '2026-12-29T21:40:00Z', price: d('183.5') }] } };
const at = (b: Bench, iso: string): void => { b.clock.now = iso; };
const round = async (b: Bench): Promise<string[] | null> => { await tick(b.desk, b.account); return reconcile(b.desk, b.account); };
const minutes = async (b: Bench, n: number): Promise<void> => { for (let i = 0; i < n; i++) { at(b, new Date(Date.parse(b.clock.now) + 60_000).toISOString()); await tick(b.desk, b.account); await reconcileWhenDue(b.desk, b.account); } };
const buy = async (b: Bench, over: Proposed = {}): Promise<Awaited<ReturnType<typeof confirm>>> => { const id = pid(), shown = await b.propose(id, over); await approve(b.desk, id); const done = await confirm(b.desk, id, shown); if ('refused' in done) throw new Error(done.refused); return done; };
const state = async (b: Bench): Promise<unknown> => (await all('SELECT state, cause FROM v_switch_state WHERE account_id = ?', b.account))[0];
/** "Off" with the Owner's passkey, for ending the stop `ends`. */
const off = async (b: Bench, ends: string): Promise<boolean> => {
  const proof = await willing(b.desk.db)(b.account, { purpose: 'resume', subject: ends }, b.clock.now);
  if ('refused' in proof) throw new Error(proof.refused);
  return turnOff(b.desk.db, b.account, ends, proof.use(b.clock.now), b.clock.now);
};
const resume = async (b: Bench): Promise<void> => {
  expect(await off(b, (await switchState(b.desk.db, b.account)).event!)).toBe(true);
};
const titles = async (b: Bench): Promise<string[]> => (await all<{ title: string }>('SELECT title FROM notifications WHERE account_id = ? ORDER BY rowid', b.account)).map(r => r.title);
const events = (b: Bench): Promise<unknown[]> => all('SELECT kind, symbol, amount_cents AS cents FROM external_events WHERE account_id = ? ORDER BY rowid', b.account);
const none = { symbol: null, side: null, qty: null, price: null };
/** A desk that looked at its empty account on Tuesday evening. */
const started = async (over = {}): Promise<Bench> => { const b = await bench('2026-12-29T21:46:00Z', { ...flat, ...over }); await reconcile(b.desk, b.account); return b; };

test('a buy, its stop, the next day and a sale: to the cent and the share at every round', async () => {
  const b = await started();
  await buy(b);
  for (const time of ['2026-12-30T14:30:00Z', '2026-12-30T14:45:00Z', '2026-12-30T21:00:00Z', '2026-12-31T14:30:00Z']) { at(b, time); expect(await round(b), time).toEqual([]); }
  b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await buy(b, { side: 'sell', madeAt: '2026-12-30T21:42:00Z' });
  at(b, '2026-12-31T14:45:00Z');
  expect(await round(b)).toEqual([]);
  expect(await b.broker.positions()).toEqual([]);
  expect(await state(b)).toBeUndefined();
});

test('a deposit, a dividend, a coin\'s fee and a split are written down and explain themselves; only the deposit asks', async () => {
  const b = await started();
  await buy(b, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' });
  await tick(b.desk, b.account); // the coin has its stop before the next buy
  await buy(b);
  at(b, '2026-12-30T14:31:00Z');
  await round(b);
  at(b, '2026-12-31T14:29:00Z');
  // The stop asks the provider's list what the split was: the broker's row alone gives no price.
  b.desk.splits = { of: async () => ({ readAt: b.clock.now, splits: [{ exDate: '2026-12-31', factor: 2, kind: 'forward_split' }] }) };
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 50_000n });
  b.broker.outside({ ...none, kind: 'dividend', symbol: 'NOVA', amountCents: 247n });
  b.broker.outside({ ...none, kind: 'fee', symbol: 'COIN/USD', qty: d('-0.005'), amountCents: null });
  b.broker.outside({ ...none, kind: 'split', symbol: 'NOVA', qty: d('9.895'), amountCents: null });
  at(b, '2026-12-31T14:31:00Z');
  expect(await round(b)).toEqual([]);
  expect(await round(b)).toEqual([]);
  expect(await events(b)).toEqual([{ kind: 'transfer', symbol: null, cents: 50_000 }, { kind: 'dividend', symbol: 'NOVA', cents: 247 }, { kind: 'fee', symbol: 'COIN/USD', cents: null }, { kind: 'split', symbol: 'NOVA', cents: null }]);
  expect((await titles(b)).filter(t => t === 'Was this you?')).toHaveLength(1);
  expect(await state(b)).toBeUndefined();
});

test('a trade in Alpaca\'s own app, listed as Alpaca does without what it moved in cash: asked about, and the account agrees, a coin\'s fee to come included', async () => {
  for (const side of ['buy', 'sell'] as const) {
    const b = await started(), sign = side === 'buy' ? -1n : 1n;
    at(b, '2026-12-29T21:46:30Z');
    if (side === 'sell') b.broker.outside({ kind: 'fill', symbol: 'WHOL', side: 'buy', qty: d('5'), price: d('10'), amountCents: -5_000n });
    b.broker.outside({ kind: 'fill', symbol: 'WHOL', side, qty: d('3'), price: d('10.005'), amountCents: sign * 3_002n });
    if (side === 'buy') b.broker.outside({ kind: 'fill', symbol: 'COIN/USD', side, qty: d('2'), price: d('183.5'), amountCents: -36_700n });
    const list = b.broker.activities.bind(b.broker), positions = b.broker.positions.bind(b.broker);
    b.broker.activities = async from => (await list(from)).map(a => ({ ...a, amountCents: null }));
    b.broker.positions = async () => (await positions()).map(p => (p.symbol === 'COIN/USD' ? { ...p, qty: p.qty - d('0.005') } : p)); // the fee is taken at once and listed at the end of the day
    expect([await round(b), await round(b), await round(b)], side).toEqual([[], [], []]);
    expect(await state(b)).toBeUndefined();
    expect((await openQuestions(b.desk.db, b.account)).map(q => [q.symbol, q.amount_cents]).sort()).toEqual(side === 'buy' ? [['COIN/USD', -36_700], ['WHOL', -3_002]] : [['WHOL', -5_000], ['WHOL', 3_002]]);
  }
});

test('a trade and an order made elsewhere: asked about once, buying waits, and the answer decides', async () => {
  for (const mine of [true, false]) {
    const b = await started();
    at(b, '2026-12-29T21:46:30Z');
    b.broker.outside({ kind: 'fill', symbol: 'WHOL', side: 'buy', qty: d('3'), price: d('10'), amountCents: -3_000n });
    await b.broker.placeOrder({ clientOrderId: 'their-own', symbol: 'WHOL', assetClass: 'us_equity', qty: d('1'), purpose: 'entry', limitPrice: d('9'), maxCostCents: 100_000n });
    at(b, '2026-12-29T21:47:00Z');
    expect([await round(b), await round(b)]).toEqual([[], []]);
    expect((await titles(b)).filter(t => t === 'Was this you?')).toHaveLength(2);
    const id = pid();
    await b.propose(id);
    expect(await approve(b.desk, id)).toMatchObject({ checked: { ok: false, reasons: [expect.stringContaining('outside Pentad')] } });
    const asked = await openQuestions(b.desk.db, b.account);
    expect(asked.map(q => [q.kind, q.symbol, q.amount_cents, q.text]).sort()).toEqual([['order', 'WHOL', null, 'An order in WHOL was made outside Pentad.'], ['trade', 'WHOL', -3_000, 'A trade in WHOL was made outside Pentad.']]);
    expect(asked.map(q => q.at)).toEqual(asked.map(q => q.at).sort().reverse());
    for (const e of asked) expect(await answerOutside(b.desk.db, b.account, e.id, mine, b.clock.now)).toEqual({ mine });
    // JRN-005: with each answer, the question as he read it.
    expect((await all<{ action: string; shown: string }>("SELECT action, shown_json AS shown FROM owner_actions WHERE account_id = ? AND subject_kind = 'external_event' ORDER BY rowid", b.account)).map(r => [r.action, JSON.parse(r.shown)]))
      .toEqual(asked.map(q => [mine ? 'outside_mine' : 'outside_not_mine', { text: q.text, amountCents: q.amount_cents, at: q.at }]));
    // A "Yes" after a "No" changes nothing.
    if (!mine) expect([await answerOutside(b.desk.db, b.account, asked[0]!.id, true, b.clock.now), await state(b)]).toEqual([{ mine: false }, { state: 'on', cause: 'reconciliation' }]);
    expect(await answerOutside(b.desk.db, 'someone-else', asked[0]!.id, true, b.clock.now)).toBeNull();
    expect((await all<{ action: string }>('SELECT action FROM owner_actions WHERE subject_id IN (?, ?) ORDER BY rowid', asked[0]!.id, asked[1]!.id)).map(r => r.action)).toEqual(mine ? ['outside_mine', 'outside_mine'] : ['outside_not_mine', 'outside_not_mine', 'outside_mine']);
    expect(await openQuestions(b.desk.db, b.account)).toEqual([]);
    if (mine) expect(await approve(b.desk, id)).toMatchObject({ checked: { ok: true } });
    expect(await state(b)).toEqual(mine ? undefined : { state: 'on', cause: 'reconciliation' });
  }
});

test('BRK-031: what nothing explains is looked at again a minute later, and then trading stops; a passing difference does nothing', async () => {
  const b = await started();
  await buy(b);
  at(b, '2026-12-30T14:31:00Z');
  await minutes(b, 1);
  b.broker.outside({ ...none, kind: 'other', amountCents: -500n }, false);
  await minutes(b, 14);
  expect(await state(b)).toBeUndefined(); // not due yet
  await minutes(b, 1);
  expect(await state(b)).toBeUndefined();
  await minutes(b, 1);
  expect(await state(b)).toEqual({ state: 'on', cause: 'reconciliation' });
  expect(await all('SELECT detail FROM switch_events WHERE account_id = ?', b.account)).toEqual([{ detail: 'The account does not match Pentad\'s records: cash.' }]);

  // A share that is gone has its stop placed again at once, and a change to an order brings the comparison forward.
  const gone = await started();
  await buy(gone);
  at(gone, '2026-12-30T14:31:00Z');
  await minutes(gone, 1);
  gone.broker.outside({ ...none, kind: 'other', symbol: 'NOVA', qty: d('-1'), amountCents: null }, false);
  await minutes(gone, 1);
  expect(await state(gone)).toBeUndefined();
  await minutes(gone, 1);
  expect(await all('SELECT detail FROM switch_events WHERE account_id = ?', gone.account)).toEqual([{ detail: 'The account does not match Pentad\'s records: NOVA.' }]);

  const c = await started();
  const account = c.broker.account.bind(c.broker);
  c.broker.account = async () => ({ ...(await account()), cashCents: 9_999_999n });
  expect(await reconcile(c.desk, c.account)).toEqual(['cash:-1']); // one cent
  c.broker.account = account;
  expect(await reconcile(c.desk, c.account)).toEqual([]);
  expect(await state(c)).toBeUndefined();
});

test('no answer is no result: the round is marked failed, tried again, and nothing is concluded', async () => {
  const b = await started();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const call of ['account', 'positions', 'activities', 'openOrders', 'clock'] as const) {
    b.broker.misbehave(call, 'lost_answer');
    expect(await reconcile(b.desk, b.account), call).toBeNull();
  }
  expect(await all("SELECT COUNT(*) AS n FROM job_runs WHERE agent = ? AND step = 'reconcile' AND ok = 0", b.account)).toEqual([{ n: 5 }]);
  const spy = vi.spyOn(b.broker, 'account');
  await minutes(b, 1);
  expect(spy).toHaveBeenCalled();
  expect(await state(b)).toBeUndefined();
});

test('the broker is asked only when a round is due: every 15 minutes in market hours, every hour for a coin, else at the open and close', async () => {
  const rounds = async (b: Bench): Promise<number> => (await all("SELECT 1 FROM job_runs WHERE agent = ? AND step = 'reconcile'", b.account)).length;
  const count = async (b: Bench, n: number): Promise<number> => { const before = await rounds(b); for (let i = 0; i < n; i++) { at(b, new Date(Date.parse(b.clock.now) + 60_000).toISOString()); await reconcileWhenDue(b.desk, b.account); } return await rounds(b) - before; };
  const night = await started();
  expect(await count(night, 120)).toBe(0);
  at(night, '2026-12-30T14:29:00Z');
  expect(await count(night, 61)).toBe(5); // 14:30, 14:45, 15:00, 15:15, 15:30
  const coin = await started();
  await buy(coin, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' });
  await tick(coin.desk, coin.account);
  await reconcile(coin.desk, coin.account);
  coin.desk.prices = { latest: async () => new Map() };
  expect(await count(coin, 121)).toBe(2);
});

test('the value at the US close is written once, in the first round after it, at the time of the close', async () => {
  const b = await started();
  at(b, '2026-12-30T20:50:00Z');
  await minutes(b, 25);
  expect(await all("SELECT taken_at, session_date FROM equity_snapshots WHERE account_id = ? AND reason = 'close' AND taken_at > '2026-12-29'", b.account)).toEqual([{ taken_at: '2026-12-30T21:00:00Z', session_date: '2026-12-30' }]);
});

test('the round looks for the day\'s loss as well', async () => {
  const b = await started();
  b.broker.outside({ ...none, kind: 'fee', amountCents: -200_000n });
  await reconcile(b.desk, b.account);
  expect(await all('SELECT london_date FROM loss_days WHERE account_id = ?', b.account)).toEqual([{ london_date: '2026-12-29' }]);
  expect(await state(b)).toBeUndefined();
});

test('RSK-022: two orders in a row turned down, and a buy that cost too much, each stop trading; after "off" they start from nothing', async () => {
  const b = await started();
  const refuse = async (symbol: string): Promise<void> => { b.broker.misbehave('placeOrder', 'refused'); await buy(b, symbol === 'WHOL' ? { symbol, qty: '1', limit: '10', stop: '9.2', reference: '10' } : {}); await tick(b.desk, b.account); };
  await refuse('NOVA');
  expect(await state(b)).toBeUndefined();
  await refuse('WHOL');
  expect(await state(b)).toEqual({ state: 'on', cause: 'broker' });
  at(b, '2026-12-29T21:50:00Z');
  await resume(b);
  await tick(b.desk, b.account);
  expect(await state(b)).toEqual({ state: 'off', cause: 'owner' });

  const c = await started();
  const result = await buy(c) as { orderId: string };
  await c.insert('fills', { id: pid(), order_id: result.orderId, broker_fill_id: pid(), qty: '9.895', price: '414.1', amount_cents: 409_654, filled_at: c.clock.now, created_at: c.clock.now });
  await tick(c.desk, c.account);
  expect(await state(c)).toEqual({ state: 'on', cause: 'overspend' });
});

test('RSK-020, RSK-021: the switch cancels every open order but the stops, expires what waits, and blocks', async () => {
  const b = await started();
  await buy(b);
  at(b, '2026-12-30T14:31:00Z');
  await tick(b.desk, b.account);
  b.desk.prices = { latest: async symbols => new Map(symbols.map(s => [s, { price: s === 'WHOL' ? d('10') : d('412.6'), at: b.clock.now }])) };
  b.broker.fillAtMost('x', 0n);
  const low = pid(), shown = await b.propose(low, { symbol: 'WHOL', qty: '1', limit: '9.9', stop: '9.11', reference: '9.9' });
  await approve(b.desk, low);
  await confirm(b.desk, low, shown);
  const waiting = pid(), its = await b.propose(waiting, { side: 'sell' });
  await approve(b.desk, waiting);
  expect((await b.broker.openOrders()).map(o => [o.symbol, o.type])).toEqual([['NOVA', 'stop'], ['WHOL', 'limit']]);

  await turnOn(b.desk.db, b.account, 'owner', 'You stopped trading.', b.clock.now);
  await turnOn(b.desk.db, b.account, 'owner', 'You stopped trading.', b.clock.now);
  expect(await turnOn(b.desk.db, b.account, 'broker', 'x', b.clock.now)).toBe(false); // it is on already
  await tick(b.desk, b.account);
  expect((await b.broker.openOrders()).map(o => [o.symbol, o.type])).toEqual([['NOVA', 'stop']]);
  expect(await confirm(b.desk, waiting, its)).toEqual({ refused: 'not_waiting' });
  expect(await all('SELECT status FROM v_proposal_status WHERE proposal_id = ?', waiting)).toEqual([{ status: 'expired' }]);
  expect(await all("SELECT COUNT(*) AS n FROM switch_events WHERE account_id = ?", b.account)).toEqual([{ n: 2 }]); // each stop is an event of its own
  const next = pid();
  await b.propose(next, { side: 'sell', madeAt: '2026-12-30T14:31:01Z' }); // after the stop, so it does not expire with it
  expect(await approve(b.desk, next)).toMatchObject({ checked: { ok: false } });
  await resume(b);
  expect(await approve(b.desk, next)).toMatchObject({ checked: { ok: true } });
});

test('the Owner\'s stop is written before anything else, and stands when everything after it fails', async () => {
  const b = await started(), db = b.desk.db, asked: string[] = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const failing = new Proxy(db, { get: (target, key) => {
    if (key === 'prepare') return (sql: string) => { asked.push(sql); if (asked.length > 1) throw new Error('the database is gone'); return target.prepare(sql); };
    const value: unknown = Reflect.get(target, key);
    return typeof value === 'function' ? (value.bind(target) as unknown) : value;
  } });
  expect(await turnOn(failing, b.account, 'owner', 'You stopped trading.', b.clock.now)).toBe(true);
  expect(asked[0]).toMatch(/^INSERT INTO switch_events/);
  expect(await switchState(db, b.account)).toMatchObject({ on: true });
});

test('the switch route: "on" needs neither a broker nor any read of it; "off" and a wrong word', async () => {
  const b = await bench();
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-01-01T00:00:00Z' });
  const app = new Hono<App>().route('/api', safety(() => null));
  const post = async (path: string, body: unknown): Promise<Response> => app.request(`/api${path}`, { method: 'POST', body: JSON.stringify(body) }, { DB: b.desk.db, DATA_SOURCE: 'live', TRADING_MODE: 'paper' });
  const send = async (body: object): Promise<Switched> => Switched.parse(await (await post('/switch', body)).json());
  const first = await send({ state: 'on' }), second = await send({ state: 'on', ends: 'x', more: { from: 'an older app' } }); // never a toggle
  expect([first, second]).toMatchObject([{ done: true, switch: { on: true, cause: 'owner' } }, { done: true, switch: { on: true, cause: 'owner' } }]);
  // A Resume for the first stop that was slow on its way: the second stop stands.
  expect(await send({ state: 'off', ends: first.switch.event })).toMatchObject({ done: false, switch: { on: true, event: second.switch.event } });
  // Without the passkey nothing resumes.
  const now = await post('/switch', { state: 'off', ends: second.switch.event });
  expect([now.status, ErrorBody.parse(await now.json()).error.code, (await switchState(b.desk.db, b.account)).on]).toEqual([409, 'proof_needed', true]);
  expect((await post('/switch', { state: 'off' })).status).toBe(400);
  expect((await post('/switch', { state: 'maybe' })).status).toBe(400);
  expect((await post('/switch', { state: 'off', ends: 'x', more: 1 })).status).toBe(400); // "off" is exact
  expect(await all("SELECT action FROM owner_actions WHERE account_id = ? ORDER BY rowid", b.account)).toEqual(['on', 'on'].map(a => ({ action: `switch_${a}` })));
  expect((await post('/outside/none/answer', { mine: false })).status).toBe(404);
  await b.insert('external_events', { id: `x-${b.account}`, account_id: b.account, kind: 'trade', symbol: 'NOVA', detail_json: '{"change":null}', created_at: b.clock.now });
  expect(OutsideAnswered.parse(await (await post(`/outside/x-${b.account}/answer`, { mine: false })).json())).toMatchObject({ mine: false, switch: { on: true } });
});

test('something held or on order under a name that was never in the universe: no buy until it is gone, and a sale passes (BRK-032)', async () => {
  const b = await started(), id = pid(), sale = pid();
  await b.propose(id);
  expect(await approve(b.desk, id)).toMatchObject({ checked: { ok: true } });
  const open = b.broker.openOrders.bind(b.broker);
  b.broker.openOrders = async () => [...await open(), { brokerOrderId: 'x', clientOrderId: 'x', symbol: 'NOVA.OLD', side: 'buy', type: 'limit', timeInForce: 'day', limitPrice: d('1'), stopPrice: null, qty: d('1'), status: 'accepted', filledQty: 0n, avgFillPrice: null, submittedAt: b.clock.now, reason: null }];
  const why = 'NOVA.OLD is held or on order and Pentad does not know it, so buying waits.';
  expect(await approve(b.desk, id)).toMatchObject({ checked: { ok: false, reasons: [why] } });
  await b.propose(sale, { side: 'sell' });
  const answer = await approve(b.desk, sale);
  expect('refused' in answer ? answer.refused : answer.checked.reasons).not.toContain(why);
});

const strange = (b: Bench, cents: bigint): void => b.broker.outside({ ...none, kind: 'other', amountCents: cents }, false);
const detail = async (b: Bench): Promise<unknown> => (await all('SELECT detail FROM switch_events WHERE account_id = ? ORDER BY rowid DESC LIMIT 1', b.account))[0];

test('BRK-031: another amount every minute is the same difference, a silent broker does not make it forgotten, and three rounds of anything stop trading', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const drains = await started();
  for (const stops of [false, true]) { strange(drains, -50_000n); await reconcile(drains.desk, drains.account); expect((await state(drains)) !== undefined).toBe(stops); }

  const silent = await started();
  strange(silent, -50_000n);
  await reconcile(silent.desk, silent.account);
  for (let i = 0; i < 2; i++) { silent.broker.misbehave('account', 'lost_answer'); expect(await reconcile(silent.desk, silent.account)).toBeNull(); }
  expect(await state(silent)).toBeUndefined(); // a round that did not finish says nothing
  strange(silent, -50_000n);
  await reconcile(silent.desk, silent.account);
  expect(await state(silent)).toEqual({ state: 'on', cause: 'reconciliation' });

  const moves = await started(), account = moves.broker.account.bind(moves.broker), positions = moves.broker.positions.bind(moves.broker);
  const cash = (off: bigint): void => { moves.broker.account = async () => { const a = await account(); return { ...a, cashCents: a.cashCents + off }; }; };
  const shares = (off: boolean): void => { moves.broker.positions = async () => [...await positions(), ...(off ? [{ symbol: 'WHOL', assetClass: 'us_equity' as const, qty: d('1'), price: d('10'), valueCents: 1_000n, averageCost: d('10') }] : [])]; };
  cash(-1n); await reconcile(moves.desk, moves.account);
  cash(0n); shares(true); await reconcile(moves.desk, moves.account);
  expect(await state(moves)).toBeUndefined();
  cash(-1n); shares(false); await reconcile(moves.desk, moves.account);
  expect(await detail(moves)).toEqual({ detail: 'The account does not match Pentad\'s records: cash.' });
});

test('a coin\'s fee that is not listed yet is waited for until the next day is over; one unit more than the highest fee is a difference', async () => {
  const bought = async (fee: string): Promise<Bench> => {
    const b = await started();
    await buy(b, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' });
    await tick(b.desk, b.account);
    b.broker.outside({ ...none, kind: 'other', symbol: 'COIN/USD', qty: d(fee), amountCents: null }, false);
    return b;
  };
  const b = await bought('-0.005'); // 0.25% of 2
  expect(await reconcile(b.desk, b.account)).toEqual([]);
  at(b, '2026-12-30T23:59:00Z');
  expect(await reconcile(b.desk, b.account)).toEqual([]);
  at(b, '2026-12-31T00:01:00Z');
  expect(await reconcile(b.desk, b.account)).toEqual(['COIN/USD:-0.005']);

  const more = await bought('-0.005000001');
  expect(await reconcile(more.desk, more.account)).toEqual(['COIN/USD:-0.005000001']);
  const gained = await bought('0.001');
  expect(await reconcile(gained.desk, gained.account)).toEqual(['COIN/USD:0.001']);
  // Once the fee is listed nothing more is owed: the next bit that goes missing is a difference.
  const listed = await started();
  await buy(listed, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' });
  await tick(listed.desk, listed.account);
  listed.broker.outside({ ...none, kind: 'fee', symbol: 'COIN/USD', qty: d('-0.005'), amountCents: 0n }, true, '2026-12-29');
  expect(await reconcile(listed.desk, listed.account)).toEqual([]);
  listed.broker.outside({ ...none, kind: 'other', symbol: 'COIN/USD', qty: d('-0.001'), amountCents: null }, false);
  expect(await reconcile(listed.desk, listed.account)).toEqual(['COIN/USD:-0.001']);
});

test('a coin that is sold pays its fee in dollars, waited for in the same way', async () => {
  const b = await started();
  await buy(b, { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' });
  await tick(b.desk, b.account);
  b.desk.prices = quoted(d('183.5'), () => b.clock.now);
  await buy(b, { symbol: 'COIN/USD', side: 'sell', qty: '2' });
  await tick(b.desk, b.account);
  expect(await b.broker.positions()).toEqual([]);
  strange(b, -92n); // 0.25% of $367.00, rounded up
  expect(await reconcile(b.desk, b.account)).toEqual([]);
  strange(b, -1n);
  expect(await reconcile(b.desk, b.account)).toEqual(['cash:-93']);
});

test('BRK-033: a row with a day and no time: what was listed at the start is part of it, what comes later that day counts', async () => {
  const b = await bench('2026-12-29T21:46:00Z', flat);
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 70_000n }, true, '2026-12-29');
  b.broker.outside({ ...none, kind: 'dividend', symbol: 'WHOL', amountCents: 300n }, true, '2026-12-28');
  expect(await reconcile(b.desk, b.account)).toEqual([]);
  expect(await events(b)).toEqual([]);
  at(b, '2026-12-29T22:00:00Z');
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 50_000n }, true, '2026-12-29');
  b.broker.outside({ ...none, kind: 'dividend', symbol: 'NOVA', amountCents: 247n }, true, '2026-12-28'); // a day late as well
  expect([await round(b), await round(b)]).toEqual([[], []]);
  expect(await events(b)).toEqual([{ kind: 'transfer', symbol: null, cents: 50_000 }, { kind: 'dividend', symbol: 'NOVA', cents: 247 }]);
  // It is asked about at the time Pentad saw it, not at a midnight nobody knows anything about.
  expect((await openQuestions(b.desk.db, b.account)).map(q => q.at)).toEqual(['2026-12-29T22:00:00Z']);

  // Listed while the account was first looked at: nobody can say which side it is on, so that look does not count.
  const c = await bench('2026-12-29T21:46:00Z', flat), list = c.broker.activities.bind(c.broker);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  c.broker.activities = async from => { const was = await list(from); c.broker.activities = list; c.broker.outside({ ...none, kind: 'deposit', amountCents: 1n }, true, '2026-12-29'); return was; };
  expect(await reconcile(c.desk, c.account)).toBeNull();
  expect(await reconcile(c.desk, c.account)).toEqual([]);
});

test('RSK-025: a deposit with a day and no time is money paid in since the close, unless Pentad had seen it when the close was valued', async () => {
  const b = await started();
  const flows = async (): Promise<bigint> => (await sinceLastClose(b.desk, b.account, b.clock.now)).netFlowsCents;
  at(b, '2026-12-30T20:55:00Z');
  await minutes(b, 1);
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 50_000n }, true, '2026-12-30');
  await minutes(b, 10); // the close is valued with it
  at(b, '2026-12-31T15:00:00Z');
  expect(await flows()).toBe(0n);
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 7_000n }, true, '2026-12-30'); // dated the day of the close, listed after it
  expect(await flows()).toBe(7_000n);
  await reconcile(b.desk, b.account);
  expect(await flows()).toBe(7_000n);
});

test('JRN-005: Stop and Resume are written down with what the switch showed: running, or stopped, why and since when', async () => {
  const b = await started(), at_ = (time: string): string => { b.clock.now = time; return time; };
  await turnOn(b.desk.db, b.account, 'owner', 'You stopped trading.', at_('2026-12-29T22:00:00.000Z'));
  const first = (await switchState(b.desk.db, b.account)).event!;
  at_('2026-12-29T22:05:00.000Z');
  await resume(b);
  await turnOn(b.desk.db, b.account, 'reconciliation', 'x', at_('2026-12-29T22:10:00.000Z')); // not his: no action of the Owner's
  await turnOn(b.desk.db, b.account, 'owner', 'You stopped trading.', at_('2026-12-29T22:15:00.000Z'));
  const last = (await switchState(b.desk.db, b.account)).event!;
  const wrote = await all<{ action: string; about: string; shown: string }>("SELECT action, subject_id AS about, shown_json AS shown FROM owner_actions WHERE account_id = ? AND subject_kind = 'switch' ORDER BY rowid", b.account);
  expect(wrote.map(w => [w.action, w.about, JSON.parse(w.shown)])).toEqual([
    ['switch_on', first, { stopped: false }], ['switch_off', first, { stopped: true, cause: 'owner', since: '2026-12-29T22:00:00.000Z' }],
    ['switch_on', last, { stopped: true, cause: 'reconciliation', since: '2026-12-29T22:10:00.000Z' }],
  ]);
});

test('ALR-009: what is found while trading is stopped already is told once, a new name in it again, and after a Resume it stops trading anew', async () => {
  const b = await started(), db = b.desk.db, stop = (names: string[], cause: 'reconciliation' | 'no_stop' = 'reconciliation'): Promise<boolean> => turnOn(db, b.account, cause, `About ${names.join(', ')}.`, b.clock.now, { about: names });
  const told = async (): Promise<string[]> => (await all<{ t: string }>("SELECT title || ': ' || body AS t FROM notifications WHERE account_id = ? AND kind = 'safety' ORDER BY rowid", b.account)).map(r => r.t);
  await turnOn(db, b.account, 'owner', 'You stopped trading.', b.clock.now);
  expect([await stop(['cash']), await stop(['cash'])]).toEqual([false, false]);
  await stop(['NOVA', 'cash']); await stop(['cash', 'NOVA']); await stop(['NOVA']);
  await stop(['NOVA'], 'no_stop'); await stop(['NOVA'], 'no_stop');
  await turnOn(db, b.account, 'owner', 'You stopped trading.', b.clock.now); await stop(['NOVA']); // his second Stop makes it no news
  const also = 'There is something else to look at: About', end = 'Trading was stopped already.';
  expect(await told()).toEqual([`${also} cash. ${end}`, `${also} NOVA, cash. ${end}`, `${also} NOVA. ${end}`]);
  await resume(b);
  expect([await stop(['cash']), await stop(['cash'])]).toEqual([true, false]);
  await stop(['cash', 'KITE']);
  expect((await told()).slice(3)).toEqual(['Trading stopped: About cash.', `${also} cash, KITE. ${end}`]);
});

test('RSK-020: what could not expire at the stop expires before trading is on again; while it cannot, trading stays stopped; a Resume for an older stop expires nothing', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const b = await started(), db = b.desk.db, waiting = pid(), newer = pid();
  await b.propose(waiting);
  await db.prepare("CREATE TRIGGER no_rows BEFORE INSERT ON proposal_events BEGIN SELECT RAISE(ABORT, 'stopped'); END").run();
  try {
    await turnOn(db, b.account, 'owner', 'x', b.clock.now);
    const { event } = await switchState(db, b.account);
    await expect(off(b, event!)).rejects.toThrow('stopped');
    expect(await switchState(db, b.account)).toMatchObject({ on: true, event });
  } finally { await db.prepare('DROP TRIGGER no_rows').run(); }
  const old = (await switchState(db, b.account)).event!;
  await resume(b);
  expect(await approve(b.desk, waiting)).toMatchObject({ refused: 'not_waiting' });
  await b.propose(newer);
  expect(await off(b, old)).toBe(false); // the same Resume, late: trading is on, and what waits now is not touched
  expect(await approve(b.desk, newer)).toMatchObject({ proposal: { status: 'approved' } });
});

test.each(['notifications', 'owner_actions'])('RSK-020: a stop expires what waits for the Owner, whoever stopped and although nothing can be written to %s', async table => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const cause of ['no_stop', 'owner'] as const) {
    const b = await started(), db = b.desk.db, waiting = pid(), approved = pid();
    await b.propose(waiting); await b.propose(approved); await approve(b.desk, approved);
    await db.prepare(`CREATE TRIGGER no_rows BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'stopped'); END`).run();
    try { expect(await turnOn(db, b.account, cause, 'x', b.clock.now)).toBe(true); } finally { await db.prepare('DROP TRIGGER no_rows').run(); }
    await resume(b);
    for (const id of [waiting, approved]) expect(await approve(b.desk, id), `${cause} ${id}`).toMatchObject({ refused: 'not_waiting' });
  }
});

test('ALR-009: a difference between Alpaca and the records that comes while trading is stopped reaches the Owner, once', async () => {
  const b = await started();
  await turnOn(b.desk.db, b.account, 'owner', 'You stopped trading.', b.clock.now);
  b.broker.outside({ ...none, kind: 'other', symbol: 'WHOL', qty: d('1'), amountCents: null }, false);
  for (let i = 0; i < 4; i++) { at(b, new Date(Date.parse(b.clock.now) + 60_000).toISOString()); await reconcile(b.desk, b.account); }
  expect(await all("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'safety'", b.account)).toEqual([{ title: 'There is something else to look at', body: "The account does not match Pentad's records: WHOL. Trading was stopped already." }]);
  // A second one is news. When the first is explained later, the one that is left is not.
  b.broker.outside({ ...none, kind: 'other', amountCents: -1n }, false);
  const go = async (): Promise<number> => { for (let i = 0; i < 3; i++) { at(b, new Date(Date.parse(b.clock.now) + 60_000).toISOString()); await reconcile(b.desk, b.account); } return (await all("SELECT 1 FROM notifications WHERE account_id = ? AND kind = 'safety'", b.account)).length; };
  expect(await go()).toBe(2);
  b.broker.outside({ ...none, kind: 'other', symbol: 'WHOL', qty: d('-1'), amountCents: null }, false);
  expect(await go()).toBe(2);
});

test('ALR-009: Stop and Resume are told to every device, once each, a second press within the minute tells nothing new, and a notice that fails undoes neither', async () => {
  const b = await started(), db = b.desk.db, press = (time: string): Promise<boolean> => { b.clock.now = time; return turnOn(db, b.account, 'owner', 'You stopped trading.', time); };
  const told = (): Promise<unknown[]> => all("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'device' AND link = '/notifications' ORDER BY rowid", b.account);
  const stop = { title: 'Trading stopped', body: 'You pressed Stop all trading. Not you? Look at the devices at the end of Notifications.' };
  const go = { title: 'Trading is on again', body: 'You pressed Resume with your passkey. Not you? Press Stop all trading, then look at the devices at the end of Notifications.' };
  await Promise.all([press('2026-12-29T22:00:00.000Z'), press('2026-12-29T22:00:00.000Z')]);
  await press('2026-12-29T22:00:59.999Z');
  expect(await told()).toEqual([stop]);
  await press('2026-12-29T22:01:59.999Z');
  expect(await told()).toEqual([stop, stop]);
  await resume(b);
  await press('2026-12-29T22:02:10.000Z'); // after a Resume it is news again, however soon
  expect(await told()).toEqual([stop, stop, go, stop]);
  await resume(b);
  await turnOn(db, b.account, 'reconciliation', 'x', '2026-12-29T22:02:20.000Z'); // Pentad's own has its safety notice, and that one repeats
  await press('2026-12-29T22:02:30.000Z');
  expect(await told()).toEqual([stop, stop, go, stop, go, stop]);

  vi.spyOn(console, 'error').mockImplementation(() => {});
  await db.prepare("CREATE TRIGGER no_notices BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT, 'stopped'); END").run();
  try {
    await resume(b);
    expect((await switchState(db, b.account)).on).toBe(false);
    const waiting = pid();
    await b.propose(waiting);
    expect(await press('2026-12-29T22:05:00.000Z')).toBe(true);
    expect((await switchState(db, b.account)).on).toBe(true);
    expect(await all('SELECT status FROM proposal_events WHERE proposal_id = ?', waiting)).toEqual([{ status: 'expired' }]);
  } finally {
    await db.prepare('DROP TRIGGER no_notices').run();
  }
  expect(await told()).toHaveLength(6);
});

test('a "No" stops trading first and by a stop of its own: it holds when the answer cannot be written, and a Resume for an older stop ends nothing', async () => {
  const b = await started();
  at(b, '2026-12-29T21:47:00Z');
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 50_000n });
  await round(b);
  const [asked] = await openQuestions(b.desk.db, b.account), db = b.desk.db;
  const failing = new Proxy(db, { get: (target, key) => {
    if (key === 'prepare') return (sql: string) => { if (sql.includes('INTO owner_actions')) throw new Error('the database is gone'); return target.prepare(sql); };
    const value: unknown = Reflect.get(target, key);
    return typeof value === 'function' ? (value.bind(target) as unknown) : value;
  } });
  await expect(answerOutside(failing, b.account, asked!.id, false, b.clock.now)).rejects.toThrow('the database is gone');
  expect([await state(b), (await openQuestions(db, b.account)).length]).toEqual([{ state: 'on', cause: 'reconciliation' }, 1]);

  const older = (await switchState(db, b.account)).event!;
  await answerOutside(db, b.account, asked!.id, false, b.clock.now);
  expect((await switchState(db, b.account)).event).not.toBe(older);
  expect(await off(b, older)).toBe(false);
  expect(await state(b)).toEqual({ state: 'on', cause: 'reconciliation' });
});

test('RSK-021: Stop with half of its cancels lost: the rest go in the next round, until nothing but the stops is open', async () => {
  for (const fault of ['lost_request', 'lost_answer', 'late', 'refused'] as const) {
    const b = await bench('2026-12-29T21:46:00Z', { ...flat, assets: [...market().assets, ...['AAA', 'BBB', 'CCC'].map(symbol => ({ symbol, assetClass: 'us_equity' as const, tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null }))], prices: { ...flat.prices, ...Object.fromEntries(['AAA', 'BBB', 'CCC'].map(s => [s, flat.prices.NOVA])) } });
    await reconcile(b.desk, b.account);
    for (const symbol of ['NOVA', 'AAA', 'BBB', 'CCC']) { if (symbol === 'BBB') at(b, '2026-12-30T00:01:00Z'); await buy(b, { symbol, qty: '1' }); } // two a day
    expect(await b.broker.openOrders()).toHaveLength(4);
    await turnOn(b.desk.db, b.account, 'owner', 'You stopped trading.', b.clock.now);
    b.broker.misbehave('cancelOrder', fault); b.broker.misbehave('cancelOrder', fault);
    await tick(b.desk, b.account);
    if (fault === 'lost_request' || fault === 'refused') expect(await b.broker.openOrders(), fault).toHaveLength(2);
    await minutes(b, 2);
    expect(await b.broker.openOrders(), fault).toEqual([]);
    expect(await all("SELECT DISTINCT s.status FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ?", b.account), fault).toEqual([{ status: 'cancelled' }]);
    expect(await state(b), fault).toEqual({ state: 'on', cause: 'owner' });
  }
});

test('BRK-031: fills that the broker lists late are counted from the order itself, however late, and nothing hides behind them', async () => {
  const coin = { symbol: 'COIN/USD', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' };
  for (const over of [{}, coin]) for (const missing of [0n, -500n]) {
    const b = await started(), list = b.broker.activities.bind(b.broker);
    b.broker.activities = async from => (await list(from)).filter(a => a.kind !== 'fill');
    await buy(b, over);
    at(b, '2026-12-30T14:31:00Z');
    b.desk.prices = quoted(d('symbol' in over ? '183.5' : '412.6'), () => b.clock.now);
    await minutes(b, 1);
    if (missing) strange(b, missing);
    await minutes(b, 20);
    expect(await state(b)).toEqual(missing ? { state: 'on', cause: 'reconciliation' } : undefined);
    if (missing) { expect(await detail(b)).toEqual({ detail: 'The account does not match Pentad\'s records: cash.' }); continue; }
    b.broker.activities = list;
    await minutes(b, 2);
    expect(await reconcile(b.desk, b.account)).toEqual([]);
    expect(await all('SELECT COUNT(*) AS n FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?', b.account)).toEqual([{ n: 1 }]);
  }
}, 30_000);

test('BRK-031: beside a late fill of a very cheap coin only a thousandth of its value may be missing, whatever the number of coins', async () => {
  for (const [price, qty, limit, stop] of [['0.00001', '40000000', '0.0000101', '0.0000092'], ['0.000012', '30000000', '0.00001212', '0.00001104']] as const) for (const gone of [36n, 5_000n]) {
    const asset = { symbol: 'COIN/USD', assetClass: 'crypto' as const, tradable: true, fractionable: true, qtyStep: d('1'), priceStep: d('0.00000001'), minQty: d('1') };
    const b = await started({ assets: [asset], prices: { 'COIN/USD': [{ at: '2026-12-29T21:40:00Z', price: d(price) }] } }), list = b.broker.activities.bind(b.broker);
    b.broker.activities = async from => (await list(from)).filter(a => a.kind !== 'fill');
    b.desk.prices = quoted(d(price), () => b.clock.now);
    await buy(b, { symbol: 'COIN/USD', qty, limit, stop, reference: price });
    strange(b, -gone);
    await reconcile(b.desk, b.account);
    await reconcile(b.desk, b.account);
    // The coin's own fee allowance is for what is sold, and nothing was.
    expect(await state(b), `${price} ${gone}`).toEqual(gone === 36n ? undefined : { state: 'on', cause: 'reconciliation' });
  }
});
