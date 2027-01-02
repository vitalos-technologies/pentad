// Proposals, Risk review, Review order, Order status and Order history from the journal, with the fake broker's desk.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Agents, OrderStatus, Orders, ProposalDetail, Proposals, Run, type Check } from '@pentad/shared/schemas';
import { approve, skip } from '../src/broker/decide.ts';
import { EXPIRED, expireProposals } from '../src/broker/ledger.ts';
import { answerOutside, reconcile } from '../src/broker/reconcile.ts';
import { timeline } from '../src/broker/timeline.ts';
import { turnOn } from '../src/broker/switch.ts';
import { remind } from '../src/broker/ending.ts';
import { cancel, tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { agentsWith } from '../src/routes/agents.ts';
import { exportOrders, order, orders } from '../src/routes/orders.ts';
import { run } from '../src/routes/run.ts';
import { proposal, proposals } from '../src/routes/proposals.ts';
import { gainOf } from '../src/routes/trade-figures.ts';
import { all, bench, confirm, db, pid, type Bench, type Proposed } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { cameFrom, makeEnv } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); await db.prepare('DELETE FROM accounts').run(); });

/** The app's reads on this bench's account. `connected` false is the state before Alpaca is set up. */
const reads = (b: Bench, connected = true) => {
  const desk = (): Bench['desk'] | null => (connected ? b.desk : null);
  const app = new Hono<App>().get('/proposals', proposals(desk)).get('/proposals/:id', proposal(desk)).get('/orders', orders).get('/orders/export.csv', exportOrders).get('/orders/:id', order(desk));
  const get = async (path: string): Promise<Response> => app.request(path, {}, makeEnv({ DATA_SOURCE: 'live' }));
  return {
    get, list: async () => Proposals.parse(await (await get('/proposals')).json()), one: async (id: string) => ProposalDetail.parse(await (await get(`/proposals/${id}`)).json()),
    history: async () => Orders.parse(await (await get('/orders')).json()), order: async (id: string) => OrderStatus.parse(await (await get(`/orders/${id}`)).json()),
  };
};
const CHECKS: Check[] = [
  { key: 'position_limit', label: 'Position limit', ok: true, value: '4% of 10%' }, { key: 'stop_loss', label: 'Stop-loss attached', ok: true, value: '−8%' }, { key: 'new_trades', label: 'New trades today', ok: true, value: '1 of 3' },
  { key: 'daily_loss', label: 'Daily loss', ok: true, value: '0% of 2%' }, { key: 'kill_switch', label: 'Kill switch', ok: true, value: 'Off' },
];
const TOO_LARGE: Check[] = [{ key: 'position_limit', label: 'Position limit', ok: false, value: '12% of 10%', title: 'Position too large', text: 'This purchase would exceed the limit by 2 percentage points.' }, ...CHECKS.slice(1)];
const start = async (...args: Parameters<typeof bench>): Promise<Bench> => {
  const b = await bench(...args);
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  await b.insert('run_events', { id: pid(), run_id: `run-${b.account}`, status: 'complete', note: null, created_at: '2026-12-29T21:42:00Z' });
  return b;
};
/** As publish writes it: the proposal and its review together. */
const propose = async (b: Bench, over: Proposed = {}, checks = CHECKS): Promise<{ id: string; shown: Awaited<ReturnType<Bench['propose']>> }> => {
  const id = pid(), shown = await b.propose(id, over);
  await b.insert('risk_reviews', { id: `${id}:proposed`, proposal_id: id, stage: 'proposed', passed: checks.filter(c => c.ok).length, checks_json: JSON.stringify(checks), limits_json: '{"maxPositionBps":"1000","stopLossBps":"800"}', portfolio_json: '{}', created_at: '2026-12-29T21:42:00Z' });
  return { id, shown };
};
const send = async (b: Bench, over: Proposed = {}): Promise<{ id: string; order: string }> => {
  const { id, shown } = await propose(b, over);
  await approve(b.desk, id);
  const result = await confirm(b.desk, id, shown);
  if ('refused' in result || result.orderId === null) throw new Error('not sent');
  return { id, order: result.orderId };
};
const event = (b: Bench, id: string, status: string): Promise<void> => b.insert('proposal_events', { id: pid(), proposal_id: id, status, note: null, created_at: b.clock.now });

test('the first day: no account, no broker, nothing to review and no orders', async () => {
  const b = await bench(), r = reads(b, false);
  expect(await r.list()).toMatchObject({ sample: false, mode: 'paper', switch_on: false, waiting: [], blocked: [] });
  expect(await r.history()).toMatchObject({ sample: false, switch_on: false, questions: [], orders: [] });
  for (const path of ['/proposals/x', '/orders/x']) expect((await r.get(path)).status).toBe(404);
  expect(await (await r.get('/orders/export.csv')).text()).toBe('date_utc,id,kind,symbol,side,type,quantity,filled_quantity,unit,status,amount_usd\r\n');
});

test('Proposals: the strongest first, each with its figures, its three reasons and its latest checks', async () => {
  const b = await start(), run = `run-${b.account}`;
  const coin = await propose(b, { symbol: 'COIN/USD', assetClass: 'crypto', qty: '2.5', limit: '184', stop: '168.82', reference: '183.5' }), nova = await propose(b), blocked = await propose(b, { symbol: 'WHOL', status: 'blocked' }, TOO_LARGE);
  for (const [symbol, score] of [['COIN/USD', 5], ['NOVA', 9]] as const) await b.insert('candidates', { id: pid(), run_id: run, symbol, agree: 2, eligible: 1, score, shortlisted: 1, created_at: 'x' });
  for (const [check_name, label, short_reason, text] of [['fundamentals', 'Strong', 'Revenue up 31%, guidance raised', 'long'], ['sentiment', 'No data', null, null], ['technicals', 'Pass', null, '12% above the 200-day average, which is not rising.']] as const) {
    await b.insert('verdicts', { id: pid(), run_id: run, symbol: 'NOVA', check_name, signal: '+', label, short_reason, text, created_at: 'x' });
  }
  const got = await reads(b).list();
  expect(got.waiting.map(p => p.id)).toEqual([nova.id, coin.id]);
  expect(got.waiting[0]).toEqual({
    id: nova.id, symbol: 'NOVA', sub: 'NOVA', name: 'NOVA', logo: null, side: 'buy', status: 'awaiting_approval', expired_because: null, created_at: '2026-12-29T21:42:00Z', unit: 'shares', qty: '9.895', weight_bps: 400, notional_cents: null,
    order_type: 'limit', limit_price: '414', time_in_force: 'day', stop_loss: '379.6', stop_below_bps: 800, max_cost_cents: 409_653, ends_at: '2026-12-30T21:15:00.000Z', loss_at_stop_cents: 34_039, loss_at_stop_bps: null,
    why: { fundamentals: 'Revenue up 31%, guidance raised', sentiment: 'No data', technicals: '12% above the 200-day average, which is not rising.' }, sold_by_you_at: null, against: null, run_id: run, origin: null, checks: CHECKS, reasons: [],
  });
  expect(got.waiting[1]).toMatchObject({ unit: 'units', time_in_force: 'gtc', sub: 'COIN/USD · Crypto', why: { fundamentals: null, sentiment: null, technicals: null } });
  expect(got.blocked).toMatchObject([{ id: blocked.id, status: 'blocked', checks: TOO_LARGE }]);
  expect(await reads(b).one(blocked.id)).toMatchObject({ position_limit_bps: 1000, proposal: { status: 'blocked' }, cash_before_cents: null, cash_after_cents: null, market: null, unsent: false });
});

test('what speaks most against a proposal: a check of another mind, else a neutral one, else the strongest figure against it (APP-266)', async () => {
  const b = await start(), run = `run-${b.account}`, nova = await propose(b);
  const against = async (...made: readonly (readonly [check: string, signal: string, label: string, text: string | null, short?: string])[]) => {
    await db.prepare('DROP TRIGGER IF EXISTS verdicts_no_delete').run();
    await db.prepare('DELETE FROM verdicts WHERE run_id = ?').bind(run).run();
    for (const [check_name, signal, label, text, short] of made) await b.insert('verdicts', { id: pid(), run_id: run, symbol: 'NOVA', check_name, signal, label, short_reason: short ?? 'short', text, created_at: 'x' });
    return (await reads(b).one(nova.id)).proposal.against;
  };
  const F = ['fundamentals', '+', 'Positive · 8/10', 'Revenue rose 31% from a year earlier in the quarter to 30 September 2026. Against that, free cash flow was \u2212$1.2 billion in the quarter to 30 June 2026.'] as const;
  expect(await against(F, ['sentiment', '=', '50% bullish', null], ['technicals', '-', 'Fail', null])).toEqual({ check: 'technicals', undecided: false, label: 'Fail', fact: null });
  expect(await against(F, ['sentiment', '=', '50% bullish', null], ['technicals', '+', 'Pass', null])).toEqual({ check: 'sentiment', undecided: true, label: '50% bullish', fact: null });
  expect(await against(F, ['sentiment', '=', 'No data', null], ['technicals', '+', 'Pass', null])).toEqual({ check: 'fundamentals', undecided: false, label: null, fact: 'free cash flow was \u2212$1.2 billion' });
  expect(await against(['fundamentals', '+', 'Positive · 8/10', 'Revenue rose 31%.'], ['technicals', '+', 'Pass', null])).toBeNull();
  expect(await against()).toBeNull();
  // The day is taken off a figure of any length of time.
  for (const of of ['in the 9 months to', 'in the year to', 'at']) expect(await against(['fundamentals', '+', 'Positive \u00b7 8/10', `Revenue rose 31%. Against that, net loss was $1.2 billion ${of} 30 September 2026.`])).toMatchObject({ fact: 'net loss was $1.2 billion' });
  // A grave event told to the SEC took the "+" away: no doubt, but against a buy, and for a sale.
  const told = [['fundamentals', '=', 'Neutral \u00b7 8/10', null, 'Told the SEC of a grave event']] as const;
  expect(await against(...told)).toMatchObject({ check: 'fundamentals', undecided: false });
  await db.prepare('DROP TRIGGER IF EXISTS proposals_no_update').run();
  await db.prepare("UPDATE proposals SET side = 'sell' WHERE id = ?").bind(nova.id).run();
  expect(await against(...told)).toBeNull();
  expect(await against(['technicals', '+', 'Pass', null])).toMatchObject({ check: 'technicals', undecided: false });
});

test('the report of an evening is offered once that evening has finished, and never when it failed (APP-266)', async () => {
  const b = await start(), nova = await propose(b), run = `run-${b.account}`, id = async () => (await reads(b).one(nova.id)).proposal.run_id;
  expect(await id()).toBe(run);
  await b.insert('run_events', { id: pid(), run_id: run, status: 'running', note: null, created_at: '2026-12-29T21:43:00Z' });
  expect(await id()).toBeNull();
  await b.insert('run_events', { id: pid(), run_id: run, status: 'failed', note: null, created_at: '2026-12-29T21:44:00Z' });
  expect(await id()).toBeNull();
});

test('a proposal leaves the list when it is skipped, sent, or past the time of the next run; a failed re-check stays', async () => {
  const b = await start(), r = reads(b), [skipped, stays, sold] = [await propose(b), await propose(b), await propose(b)];
  await skip(b.desk, skipped.id); await event(b, stays.id, 'failed_recheck'); await approve(b.desk, sold.id); await confirm(b.desk, sold.id, sold.shown);
  expect((await r.list()).waiting.map(p => [p.id, p.status])).toEqual([[stays.id, 'failed_recheck']]);
  expect((await r.one(skipped.id)).proposal.status).toBe('skipped');
  b.clock.now = '2026-12-30T21:14:00Z';
  expect((await r.list()).waiting).toHaveLength(1);
  b.clock.now = '2026-12-30T21:15:00Z';
  expect((await r.list()).waiting).toEqual([]);
  expect((await r.one(stays.id)).proposal.status).toBe('expired');
});

test('only this account and this mode are read', async () => {
  const other = await bench(), theirs = await propose(other), b = await start(), r = reads(b);
  await cameFrom(db, `live-${b.account}`, b.account);
  await db.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) SELECT 'live-' || ?1, 'live-' || ?2, ?2, 'c', symbol, side, qty, order_type, reference_price, initial_status, 'live', created_at FROM proposals WHERE id = ?1").bind(theirs.id, b.account).run();
  await b.insert('risk_reviews', { id: pid(), proposal_id: `live-${theirs.id}`, stage: 'proposed', passed: 5, checks_json: JSON.stringify(CHECKS), limits_json: '{}', portfolio_json: '{}', created_at: 'x' });
  expect((await r.list()).waiting).toEqual([]);
  for (const id of [theirs.id, `live-${theirs.id}`]) expect((await r.get(`/proposals/${id}`)).status).toBe(404);
});

test('why a proposal expired: the same words on every screen that shows it, and none where nobody knows', async () => {
  const b = await start(), db_ = b.desk.db, ids: Record<string, string> = {};
  for (const why of ['newer_run', 'stopped', 'daily_loss', 'unknown', 'waits']) ids[why] = (await propose(b)).id;
  // The same five once more in a run that Daily run shows: it knows its runs by their names.
  const daily = `daily-${b.account}-2026-12-29`, cols = 'account_id, call_id, symbol, side, weight_bps, qty, order_type, limit_price, stop_price, max_cost_cents, reference_price, initial_status, mode, created_at';
  await b.insert('run_events', { id: pid(), run_id: daily, status: 'complete', note: null, created_at: '2026-12-29T21:42:00Z' });
  await cameFrom(db_, daily, b.account);
  for (const id of Object.values(ids)) await db_.prepare(`INSERT INTO proposals (id, run_id, ${cols}) SELECT id || '-d', ?1, ${cols} FROM proposals WHERE id = ?2`).bind(daily, id).run();
  const expired = async (id: string, note: string): Promise<void> => { for (const its of [id, `${id}-d`]) await b.insert('proposal_events', { id: pid(), proposal_id: its, status: 'expired', note, created_at: b.clock.now }); };
  await expired(ids.newer_run!, EXPIRED.newer_run); await expired(ids.stopped!, EXPIRED.stopped); await expired(ids.daily_loss!, EXPIRED.daily_loss); await expired(ids.unknown!, 'x');
  const r = reads(b), runs = new Hono<App>().get('/runs/:id', run), said = async (): Promise<unknown> => {
    const shown = Run.parse(await (await runs.request(`/runs/${daily}`, {}, makeEnv({ DATA_SOURCE: 'live' }))).json()).run!.proposals, of = (id: string): unknown => shown.find(p => p.id === `${id}-d`)!.expired_because;
    return Promise.all(Object.entries(ids).map(async ([why, id]) => { const one = (await r.one(id)).proposal; expect(of(id), why).toBe(one.expired_because); return [why, one.status, one.expired_because]; }));
  };
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(b.clock.now) }); // Daily run reads the real clock
  try {
    expect(await said()).toEqual([['newer_run', 'expired', 'newer_run'], ['stopped', 'expired', 'stopped'], ['daily_loss', 'expired', 'daily_loss'], ['unknown', 'expired', null], ['waits', 'awaiting_approval', null]]);
    b.clock.now = '2026-12-30T21:15:00Z'; vi.setSystemTime(new Date(b.clock.now)); // the next run is due, and no round has written it down yet
    expect((await said() as unknown[]).at(-1)).toEqual(['waits', 'expired', 'too_old']);
    await tick(b.desk, b.account);
    expect((await said() as unknown[]).at(-1)).toEqual(['waits', 'expired', 'too_old']);
  } finally { vi.useRealTimers(); }
  // And each is written by what really happens.
  await db_.prepare('DELETE FROM accounts').run(); // the app has one account
  const c = await start(), limit = await propose(c), why = async (id: string): Promise<unknown> => (await reads(c).one(id)).proposal.expired_because;
  await event(c, limit.id, 'approved'); // its last event says why, not its first
  await db_.batch(await expireProposals(db_, c.account, c.clock.now, { side: 'buy', because: 'daily_loss' }));
  const stopped = await propose(c);
  await turnOn(db_, c.account, 'owner', 'x', c.clock.now);
  expect([await why(limit.id), await why(stopped.id)]).toEqual(['daily_loss', 'stopped']);
});

test('Review order: the cash as approve counts it, the market, and an approval that lasts ten minutes', async () => {
  const b = await start(), r = reads(b), { id } = await propose(b);
  expect((await r.one(id)).proposal.lapses_at).toBeUndefined();
  const approvedAt = Date.parse(b.clock.now);
  await approve(b.desk, id);
  // The screen reads itself again at that moment (APP-018).
  expect(Date.parse((await r.one(id)).proposal.lapses_at!) - approvedAt).toBe(10 * 60_000);
  expect(await r.one(id)).toMatchObject({ proposal: { status: 'approved' }, market: 'closed', cash_before_cents: 10_000_000, cash_after_cents: 9_590_347, unsent: false });
  expect(await reads(b, false).one(id)).toMatchObject({ market: null, cash_before_cents: null, cash_after_cents: null }); // no broker: not known, and not zero
  b.clock.now = '2026-12-29T21:56:01Z';
  const lapsed = (await r.one(id)).proposal;
  expect([lapsed.status, lapsed.lapses_at]).toEqual(['awaiting_approval', undefined]);
});

test('an order the broker never got can be sent again from both screens, until it is cancelled', async () => {
  const b = await start(), r = reads(b), { id, shown } = await propose(b);
  await approve(b.desk, id);
  b.broker.misbehave('placeOrder', 'lost_request');
  const lost = await confirm(b.desk, id, shown);
  const orderId = 'orderId' in lost ? lost.orderId! : '';
  expect(await r.order(orderId)).toMatchObject({ order: { status: 'checking' }, unsent_proposal: null });
  b.clock.now = '2026-12-29T21:48:00Z'; await tick(b.desk, b.account);
  expect(await r.order(orderId)).toMatchObject({ order: { status: 'checking', amount_cents: 409_653 }, unsent_proposal: id, can_cancel: true });
  expect(await r.one(id)).toMatchObject({ proposal: { status: 'confirmed' }, unsent: true, market: 'closed', cash_before_cents: 10_000_000 });
  await cancel(b.desk, orderId);
  expect([(await r.order(orderId)).unsent_proposal, (await r.one(id)).unsent]).toEqual([null, false]);
});

test('an order from queued to filled: its cash, its timeline, its stop, and its line in the history', async () => {
  const b = await start(), r = reads(b), { order: id } = await send(b);
  expect(await r.order(id)).toMatchObject({
    order: { id, symbol: 'NOVA', side: 'buy', order_type: 'limit', unit: 'shares', qty: '9.895', filled_qty: '0', status: 'queued', amount_cents: 409_653, held: false, outside: false }, limit_price: '414', stop_price: null,
    cash_reserved_cents: 409_653, stop_resting: null, can_cancel: true, unsent_proposal: null, reason: null,
    timeline: [{ step: 'checks_passed' }, { step: 'approved' }, { step: 'waiting_open', opens_at: '2026-12-30T14:30:00Z' }, { step: 'awaiting_fill', state: 'todo' }],
  });
  expect((await reads(b, false).order(id)).timeline).toEqual(await timeline(db, id, null));
  b.clock.now = '2026-12-30T14:31:00Z';
  for (let i = 0; i < 3; i++) await tick(b.desk, b.account);
  const filled = await r.order(id);
  expect(filled).toMatchObject({ order: { status: 'filled', amount_cents: 408_664, held: true, filled_qty: '9.895' }, cash_reserved_cents: 0, stop_resting: '380', can_cancel: false }); // 8% below what it was bought at, not below the proposal's price
  expect(filled.timeline.at(-1)).toMatchObject({ step: 'filled', state: 'done' });
  const { orders: list } = await r.history(); // its stop rests, so it is not in the list
  expect(list).toEqual([filled.order]);
  expect((await (await r.get('/orders/export.csv')).text()).split('\r\n')[1]).toBe(`${filled.order.created_at},${id},order,NOVA,buy,limit,9.895,9.895,shares,filled,4086.64`);

  b.clock.now = '2026-12-30T16:01:00Z'; // the price has fallen through the stop
  for (let i = 0; i < 3; i++) await tick(b.desk, b.account);
  const [stop, buy] = (await r.history()).orders;
  expect(stop).toMatchObject({ symbol: 'NOVA', side: 'sell', order_type: 'stop', status: 'filled', held: false });
  expect(Date.parse(stop!.created_at)).toBeGreaterThan(Date.parse('2026-12-30T16:00:00Z')); // the day it sold, not the day it was placed
  expect(buy).toMatchObject({ id, held: false });
  expect(await r.order(stop!.id)).toMatchObject({ stop_price: '380', limit_price: null, can_cancel: false, stop_resting: null });
  expect((await r.order(id)).stop_resting).toBeNull();
});

test('a cancelled order moved nothing, and a fill that is not written down yet is not known', async () => {
  const b = await start(), r = reads(b), { order: id } = await send(b);
  await cancel(b.desk, id);
  expect(await r.order(id)).toMatchObject({ order: { status: 'cancelled', amount_cents: null }, cash_reserved_cents: 0, can_cancel: false });
  await b.insert('order_events', { id: pid(), order_id: id, status: 'filled', filled_qty: '9.895', avg_fill_price: '413', created_at: b.clock.now });
  expect((await r.history()).orders).toMatchObject([{ status: 'filled', amount_cents: null }]);
});

test('trading stopped: both lists say so', async () => {
  const b = await start(), r = reads(b);
  await propose(b);
  await b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: b.clock.now });
  expect(await r.list()).toMatchObject({ switch_on: true, waiting: [{ symbol: 'NOVA' }] });
  expect((await r.history()).switch_on).toBe(true);
});

test('Agents: an open order that nobody has looked at for ten minutes is not "Connected"', async () => {
  const b = await start(), app = new Hono<App>().get('/agents', agentsWith(async () => ({ at: '2026-12-29T22:30:00.000Z', stands: 'ok' })));
  const connected = async (): Promise<boolean> => Agents.parse(await (await app.request('/agents', {}, makeEnv({ DATA_SOURCE: 'live', BROKER: 'alpaca' }))).json()).broker.connected;
  vi.useFakeTimers({ now: new Date('2026-12-29T22:30:00Z'), toFake: ['Date'] });
  try {
    await b.insert('broker_rounds', { account_id: b.account, started_at: '2026-12-29T21:47:00.000Z', ended_at: '2026-12-29T21:47:01.000Z', good_at: '2026-12-29T21:47:01.000Z' });
    expect(await connected()).toBe(true); // nothing is open
    const { order: id } = await send(b);
    expect(await connected()).toBe(false);
    await cancel(b.desk, id);
    expect(await connected()).toBe(true);
  } finally { vi.useRealTimers(); }
});

test('a buy that filled in part: what was bought is said while it is open and after the rest is cancelled', async () => {
  const b = await start(), r = reads(b), { id: pid_, order: id } = await send(b);
  b.broker.fillAtMost(`pentad-${pid_}-entry`, d('4'));
  b.clock.now = '2026-12-30T14:31:00Z';
  b.broker.misbehave('cancelOrder', 'lost_request'); // the round cancels the rest by itself, and this once Alpaca does not hear it
  await tick(b.desk, b.account);
  const moved = 165_200; // 4 at 413
  expect((await r.history()).orders).toMatchObject([{ status: 'partly_filled', qty: '9.895', filled_qty: '4', amount_cents: moved, held: true }]);
  await cancel(b.desk, id);
  for (let i = 0; i < 2; i++) await tick(b.desk, b.account);
  expect((await r.history()).orders).toMatchObject([{ status: 'cancelled', qty: '9.895', filled_qty: '4', amount_cents: moved, held: true }]);
  expect((await (await r.get('/orders/export.csv')).text()).split('\r\n')[1]).toMatch(/,order,NOVA,buy,limit,9\.895,4,shares,cancelled,1652\.00$/);
});

test('a stop that sold a part before the close says how much', async () => {
  const b = await start(), r = reads(b), { order: id } = await send(b);
  b.clock.now = '2026-12-30T14:31:00Z';
  for (let i = 0; i < 3; i++) await tick(b.desk, b.account);
  const [stop] = await all<{ client: string }>("SELECT client_order_id AS client FROM orders WHERE parent_order_id = ? AND purpose = 'stop'", id);
  b.broker.fillAtMost(stop!.client, d('4'));
  b.clock.now = '2026-12-30T21:01:00Z';
  await tick(b.desk, b.account);
  expect((await r.history()).orders.find(o => o.order_type === 'stop')).toMatchObject({ side: 'sell', status: 'expired', qty: '9.895', filled_qty: '4', amount_cents: 151_600 });
});

test('a cancel the broker did not hear: it is being cancelled, is not offered again, and is not called cancelled', async () => {
  const b = await start(), r = reads(b), { order: id } = await send(b);
  b.broker.misbehave('cancelOrder', 'lost_request');
  await cancel(b.desk, id);
  expect(await r.order(id)).toMatchObject({ order: { status: 'cancelling' }, can_cancel: false });
  // It is this order's own cancel that counts: the others keep their button.
  const { order: other } = await send(b, { symbol: 'WHOL', qty: '10', limit: '10', stop: '9.2', reference: '10' });
  const beside = await r.order(other);
  expect([beside.can_cancel, beside.order.status === 'cancelling']).toEqual([true, false]);
  expect((await r.history()).orders.filter(o => o.status === 'cancelling').map(o => o.id)).toEqual([id]);
  expect((await (await r.get('/orders/export.csv')).text()).split('\r\n').find(l => l.includes(id))).toMatch(/,9\.895,0,shares,cancelling,$/); // nothing was spent
  await tick(b.desk, b.account);
  expect(await r.order(id)).toMatchObject({ order: { status: 'cancelled', amount_cents: null }, can_cancel: false });
});

test('a proposal that failed at approval keeps its reason, in words, until it passes or is over', async () => {
  const b = await start(), r = reads(b), { id } = await propose(b);
  b.desk.prices = { latest: () => Promise.reject(new Error('no answer')) };
  await approve(b.desk, id);
  const [failed] = (await r.list()).waiting;
  expect(failed).toMatchObject({ id, status: 'failed_recheck' });
  expect(failed!.reasons).toContain('No fresh price.');
  expect((await r.one(id)).proposal.reasons).toEqual(failed!.reasons);
  await skip(b.desk, id);
  expect((await r.one(id)).proposal).toMatchObject({ status: 'skipped', reasons: [] });

  const { id: other } = await propose(b, { symbol: 'WHOL', qty: '10', limit: '10', stop: '9.2', reference: '10' });
  await approve({ ...b.desk, splits: { of: () => Promise.resolve(null) } }, other); // none of the five checks asks about splits
  expect((await r.one(other)).proposal.reasons.length).toBeGreaterThan(0);
});

test('what to look at before a sale stands on its card while it waits, and not once it is approved', async () => {
  const b = await start(), r = reads(b), { id } = await propose(b, { side: 'sell' });
  await b.insert('risk_reviews', { id: pid(), proposal_id: id, stage: 'proposed', passed: 5, checks_json: JSON.stringify(CHECKS), limits_json: '{"maxPositionBps":"1000","stopLossBps":"800"}', portfolio_json: '{"reasons":["Look here."]}', created_at: b.clock.now });
  expect((await r.list()).waiting.map(p => p.reasons)).toEqual([['Look here.']]);
  await event(b, id, 'approved');
  expect((await r.one(id)).proposal.reasons).toEqual([]);
});

test('a proposal about a coin is found by its id, as publish makes it, with a slash inside', async () => {
  const b = await start(), id = `run-${b.account}:COIN/USD:proposal`, r = reads(b);
  await b.propose(id, { symbol: 'COIN/USD', assetClass: 'crypto', qty: '2.5', limit: '184', stop: '168.82', reference: '183.5' });
  await b.insert('risk_reviews', { id: `${id}:proposed`, proposal_id: id, stage: 'proposed', passed: 5, checks_json: JSON.stringify(CHECKS), limits_json: '{"maxPositionBps":"1000","stopLossBps":"800"}', portfolio_json: '{}', created_at: '2026-12-29T21:42:00Z' });
  expect((await r.list()).waiting.map(p => p.id)).toEqual([id]);
  expect((await r.one(encodeURIComponent(id))).proposal).toMatchObject({ id, symbol: 'COIN/USD' });
});

test('what was done outside Pentad: asked about, then a trade in the history, and everything in the activity file', async () => {
  const b = await start(), r = reads(b), none = { symbol: null, side: null, qty: null, price: null, amountCents: null } as const;
  await reconcile(b.desk, b.account); // from here on Pentad knows what was there
  b.clock.now = '2026-12-29T21:46:30Z';
  b.broker.outside({ kind: 'fill', symbol: 'WHOL', side: 'buy', qty: d('3'), price: d('10'), amountCents: -3_000n });
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 50_000n });
  b.broker.outside({ ...none, kind: 'dividend', symbol: 'WHOL', amountCents: 247n });
  b.broker.outside({ ...none, kind: 'fee', symbol: 'COIN/USD', qty: d('-0.005'), amountCents: null });
  await b.broker.placeOrder({ clientOrderId: 'their-own', symbol: 'WHOL', assetClass: 'us_equity', qty: d('1'), purpose: 'entry', limitPrice: d('9'), maxCostCents: 100_000n });
  b.clock.now = '2026-12-29T21:47:00Z';
  await reconcile(b.desk, b.account);
  const { questions, orders: list } = await r.history();
  expect(questions.map(q => [q.kind, q.symbol, q.amount_cents, q.text]).sort()).toEqual([
    ['order', 'WHOL', null, 'An order in WHOL was made outside Pentad.'], ['trade', 'WHOL', -3_000, 'A trade in WHOL was made outside Pentad.'], ['transfer', null, 50_000, 'A transfer was made outside Pentad.'],
  ]);
  expect(list).toMatchObject([{ symbol: 'WHOL', side: 'buy', order_type: null, unit: 'shares', qty: '3', filled_qty: '3', status: 'filled', amount_cents: 3_000, outside: true }]);
  const lines = (await (await r.get('/orders/export.csv')).text()).trimEnd().split('\r\n').slice(1).map(l => l.split(',').slice(2).join(','));
  expect(lines.sort()).toEqual(['dividend,WHOL,in,,,,shares,,2.47', 'fee,COIN/USD,out,,0.005,0.005,units,,', 'order_outside,WHOL,buy,,1,,shares,,', 'trade_outside,WHOL,buy,,3,3,shares,filled,30.00', 'transfer,,in,,,,,,500.00']);
  for (const q of questions) await answerOutside(db, b.account, q.id, true, b.clock.now);
  expect(await r.history()).toMatchObject({ questions: [], orders: [{ outside: true }] }); // answered, and still in the history
});

test('APP-265: what a buy loses at its stop-loss, of the portfolio its latest check saw', async () => {
  const b = await start(), r = reads(b), { id } = await propose(b), one = async (): Promise<unknown[]> => { const p = (await r.one(id)).proposal; return [p.loss_at_stop_cents, p.loss_at_stop_bps]; };
  const review = (portfolio: string): Promise<void> => b.insert('risk_reviews', { id: pid(), proposal_id: id, stage: 'approved', passed: 5, checks_json: JSON.stringify(CHECKS), limits_json: '{"maxPositionBps":"1000","stopLossBps":"800"}', portfolio_json: portfolio, created_at: b.clock.now });
  // 9.895 at 414, rounded up, less 9.895 at 379.60: 4,096.53 and 3,756.14, rounded down.
  expect(await one()).toEqual([34_039, null]);
  await review('{"portfolioValueCents":"10242000"}');
  expect(await one()).toEqual([34_039, 33]);
  await review('{"risk":{"portfolioValueCents":"5000000"}}'); // as approve and confirm write it
  expect(await one()).toEqual([34_039, 68]);
  await review('{"risk":{"portfolioValueCents":null}}');
  expect(await one()).toEqual([34_039, null]);
});

test('APP-265: an approval just before the evening run is due ends with the proposal, and not ten minutes later', async () => {
  const b = await start(), r = reads(b), { id } = await propose(b);
  b.clock.now = '2026-12-30T21:10:00Z';
  await b.insert('proposal_events', { id: pid(), proposal_id: id, status: 'approved', note: null, created_at: b.clock.now });
  expect((await r.one(id)).proposal).toMatchObject({ status: 'approved', lapses_at: '2026-12-30T21:15:00.000Z', ends_at: '2026-12-30T21:15:00.000Z' });
  b.clock.now = '2026-12-30T21:16:00Z';
  expect((await r.one(id)).proposal).toMatchObject({ status: 'expired', expired_because: 'too_old' });
});

test('APP-265: a proposal says when it ends while it waits, by London time in summer too, and no longer once it is over', async () => {
  const b = await start(), r = reads(b), { id } = await propose(b), ends = async (): Promise<unknown> => (await r.one(id)).proposal.ends_at;
  expect(await ends()).toBe('2026-12-30T21:15:00.000Z');
  await approve(b.desk, id);
  expect(await ends()).toBe('2026-12-30T21:15:00.000Z');
  await skip(b.desk, id);
  expect(await ends()).toBeUndefined();
  const summer = await propose(b, { madeAt: '2026-07-01T20:40:00Z' });
  b.clock.now = '2026-07-02T10:00:00Z';
  expect((await r.one(summer.id)).proposal.ends_at).toBe('2026-07-02T20:15:00.000Z');
});

test('APP-265: a filled buy and a stop-loss that sold: average price, total, gain or loss', async () => {
  const b = await start(), r = reads(b), { order: id } = await send(b), figures = async (order: string): Promise<unknown[]> => { const o = await r.order(order); return [o.average_price, o.order.amount_cents, o.gain_cents, o.gain_bps]; };
  expect(await figures(id)).toEqual([null, 409_653, null, null]); // nothing filled: the most it can cost is no total
  b.clock.now = '2026-12-30T14:31:00Z';
  for (let i = 0; i < 3; i++) await tick(b.desk, b.account);
  expect(await figures(id)).toEqual(['413', 408_664, null, null]);
  // A sale of it, as Review order shows it: at the broker's price, against what it cost, and its stop-loss goes.
  const sale = await propose(b, { side: 'sell' }), shown = (await r.one(sale.id)).sale!;
  const held = (await b.desk.broker.positions()).find(p => p.symbol === 'NOVA')!;
  expect(shown).toMatchObject({ value_cents: Number(held.valueCents), gain_cents: Number(held.valueCents) - 408_664, stop_cancelled: true });
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(b.clock.now) }); // without a desk the route reads the real clock
  try { expect((await reads(b, false).one(sale.id)).sale).toMatchObject({ value_cents: 408_268, gain_cents: -396, gain_bps: -10 }); } finally { vi.useRealTimers(); } // 9.895 at the proposal's 412.60
  await skip(b.desk, sale.id);
  expect((await r.one(sale.id)).sale).toBeNull();

  b.clock.now = '2026-12-30T16:01:00Z';
  for (let i = 0; i < 3; i++) await tick(b.desk, b.account);
  const stop = (await r.history()).orders.find(o => o.order_type === 'stop')!, [average, total, gain, pct] = await figures(stop.id);
  expect([gain, pct]).toEqual([total as number - 408_664, Math.round(((total as number - 408_664) * 10_000) / 408_664)]);
  expect(Math.round(Number(average) * 989.5)).toBe(total);
});

test('APP-265: a gain is not known when the buys do not add up to what was sold, and a part of a sale has its part of the cost', () => {
  const buy = (qty: string, cents: bigint) => ({ side: 'buy' as const, qty: d(qty), cents, at: '2026-12-01T00:00:00Z' });
  expect(gainOf('NOVA', [buy('10', 100_000n)], d('10'), d('10'), 110_000n)).toEqual({ cents: 10_000, bps: 1_000 });
  expect(gainOf('NOVA', [buy('10', 100_000n)], d('10'), d('4'), 36_000n)).toEqual({ cents: -4_000, bps: -1_000 });
  expect(gainOf('NOVA', [buy('10', 100_000n)], d('20'), d('20'), 110_000n)).toEqual({ cents: null, bps: null }); // split 2 for 1
  expect(gainOf('NOVA', [buy('10', 100_000n)], d('5'), d('5'), 110_000n)).toEqual({ cents: null, bps: null }); // and 1 for 2
  expect(gainOf('NOVA', [], d('5'), d('5'), 110_000n)).toEqual({ cents: null, bps: null });
  expect(gainOf('COIN/USD', [buy('10', 100_000n)], d('9.975'), d('9.975'), 110_000n)).toEqual({ cents: 10_000, bps: 1_000 }); // its fee was taken in the coin
});

test('APP-265: one reminder two hours before proposals end, for those that still wait, and none under safety', async () => {
  const b = await start(), told = (): Promise<unknown[]> => all('SELECT kind, title, body, symbol, link FROM notifications WHERE account_id = ? ORDER BY rowid', b.account);
  const other = await propose(b, { symbol: 'WHOL', side: 'sell', qty: '10', reference: '10' }), skipped = await propose(b, { symbol: 'COIN/USD', assetClass: 'crypto', qty: '1' });
  await propose(b); await propose(b, { status: 'blocked' }, TOO_LARGE); await skip(b.desk, skipped.id); await event(b, other.id, 'failed_recheck');
  for (const at of ['2026-12-29T21:50:00Z', '2026-12-30T19:14:59Z']) { b.clock.now = at; await remind(b.desk, b.account); }
  expect(await told()).toEqual([]);
  for (const at of ['2026-12-30T19:15:00Z', '2026-12-30T19:16:00Z', '2026-12-30T21:14:00Z']) { b.clock.now = at; await remind(b.desk, b.account); }
  expect(await told()).toEqual([{ kind: 'proposal_ending', title: '2 proposals end at 21:15 UK', body: 'Buy NOVA, Sell WHOL', symbol: null, link: '/proposals' }]);

  const c = await start();
  await propose(c);
  c.clock.now = '2026-12-30T21:15:00Z'; await remind(c.desk, c.account); // too late
  c.clock.now = '2026-12-30T20:00:00Z'; await remind(c.desk, c.account);
  expect(await all('SELECT title, body, symbol FROM notifications WHERE account_id = ?', c.account)).toEqual([{ title: 'Proposal ends at 21:15 UK', body: 'Buy NOVA', symbol: 'NOVA' }]);
});
