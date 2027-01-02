// `GET /api/risk` (APP-237): what is used of each limit and what stops buying. Unknown is never "all is well".
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Risk } from '@pentad/shared/schemas';
import { approve } from '../src/broker/decide.ts';
import { turnOn } from '../src/broker/switch.ts';
import { tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { largestOf, risk } from '../src/routes/risk.ts';
import { MORNING, bench, confirm, db, pid, type Bench, type Proposed } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); await db.prepare('DELETE FROM accounts').run(); });

const start = async (): Promise<Bench> => {
  const b = await bench('2026-12-29T21:46:00Z', { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }] } });
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  return b;
};
const read = async (b: Bench | null): Promise<Risk> => Risk.parse(await (await new Hono<App>().get('/risk', risk(() => b?.desk ?? null)).request('/risk', {}, makeEnv({ DATA_SOURCE: 'live' }))).json());
const why = async (b: Bench | null): Promise<string[]> => (await read(b)).buying.reasons.map(r => r.why);
const send = async (b: Bench, over: Proposed = {}): Promise<void> => { const id = pid(), shown = await b.propose(id, over); await approve(b.desk, id); await confirm(b.desk, id, shown); };
/** Holding NOVA on Wednesday morning, with its stop. */
const holding = async (): Promise<Bench> => { const b = await start(); await send(b); b.clock.now = MORNING; await tick(b.desk, b.account); await tick(b.desk, b.account); return b; };

test('APP-237: nothing held and nothing wrong: buying is open, and an order that waits uses a trade and holds back its cash', async () => {
  const b = await start();
  expect(await read(b)).toEqual({
    as_of: b.clock.now, mode: 'paper', sample: false, read_at: b.clock.now, buying: { state: 'open', reasons: [] }, switch_on: false, incidents: [], position: { limit_bps: 1000, largest: { name: null, weight_bps: 0 } },
    daily_loss: { limit_bps: 200, used: '0.0%', stopped: false }, new_trades: { limit: 3, used: 0 }, stop_loss_bps: 800, cash: { cents: 10_000_000, reserved_cents: 0 },
  });
  await send(b);
  expect(await read(b)).toMatchObject({ buying: { state: 'open' }, new_trades: { used: 1 }, cash: { cents: 10_000_000, reserved_cents: 409_653 } });
});

test('APP-237: the largest holding against the limit, and each thing that stops buying, by its name', async () => {
  const b = await holding();
  expect(await read(b)).toMatchObject({ buying: { state: 'open', reasons: [] }, position: { largest: { name: { symbol: 'NOVA' }, weight_bps: 408 } } });
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  expect((await read(b)).buying).toEqual({ state: 'stopped', reasons: [{ why: 'no_stop', names: ['NOVA'] }] });
  await tick(b.desk, b.account);
  expect(await why(b)).toEqual([]);
  await b.insert('external_events', { id: pid(), account_id: b.account, kind: 'transfer', symbol: null, amount_cents: 1, detail_json: '{}', broker_time: null, created_at: b.clock.now });
  expect(await why(b)).toEqual(['unanswered']);
  await b.lossDay('2026-12-30');
  await turnOn(db, b.account, 'owner', 'x', b.clock.now);
  expect(await read(b)).toMatchObject({ buying: { state: 'stopped', reasons: [{ why: 'switch_on' }, { why: 'loss_day' }, { why: 'unanswered' }] }, switch_on: true, daily_loss: { stopped: true } });
});

test('APP-237: an account that is blocked, or may borrow, and three trades in a day', async () => {
  const like = async (over: object): Promise<Bench> => { const b = await start(), account = await b.broker.account(); b.broker.account = async () => ({ ...account, ...over }); return b; };
  expect(await why(await like({ canTrade: false }))).toEqual(['account_blocked']);
  await db.prepare('DELETE FROM accounts').run();
  expect(await why(await like({ marginMultiplier: d('2') }))).toEqual(['account_not_safe']);
  await db.prepare('DELETE FROM accounts').run();
  const b = await start();
  for (let i = 0; i < 3; i++) { const id = pid(); await b.propose(id); await b.insert('proposal_events', { id: pid(), proposal_id: id, status: 'approved', note: null, created_at: b.clock.now }); }
  expect(await read(b)).toMatchObject({ buying: { reasons: [{ why: 'trades_used' }] }, new_trades: { used: 3, limit: 3 } });
});

test('APP-237: whatever cannot be read is unknown and stops buying; it is never "open", zero or "nothing held"', async () => {
  for (const call of ['account', 'positions', 'openOrders', 'clock', 'activities'] as const) {
    await db.prepare('DELETE FROM accounts').run();
    const b = await holding();
    Object.assign(b.broker, { [call]: () => Promise.reject(new Error('down')) });
    const got = await read(b);
    expect([call, got.buying.state, got.buying.reasons.some(r => r.why === 'unread')]).toEqual([call, 'stopped', true]);
    if (call === 'positions') expect(got).toMatchObject({ read_at: null, position: { largest: null }, daily_loss: { used: null } });
    if (call === 'account') expect(got).toMatchObject({ read_at: null, cash: null });
    if (call === 'openOrders') expect(got.cash).toBeNull();
  }
  await db.prepare('DELETE FROM accounts').run();
  const b = await holding();
  b.desk.prices = { latest: async () => new Map() };
  expect(await read(b)).toMatchObject({ buying: { state: 'stopped', reasons: [{ why: 'unread' }] }, position: { largest: null }, daily_loss: { used: null } });
});

test('APP-237: a holding whose value the broker does not give: another could be the largest, so none is named', async () => {
  const b = await holding(), positions = b.broker.positions.bind(b.broker);
  b.broker.positions = async () => { const [nova] = await positions(); return [nova!, { ...nova!, symbol: 'WHOL', valueCents: null }]; };
  b.desk.prices = { latest: async () => new Map(['NOVA', 'WHOL'].map(s => [s, { price: d('412.6'), at: b.clock.now }])) };
  const account = await b.broker.account(); // the broker's own figure counts both, so the portfolio's value is known
  b.broker.account = async () => ({ ...account, equityCents: account.equityCents + 408_268n });
  expect((await read(b)).position.largest).toBeNull();
  expect((await read(b)).daily_loss.used).not.toBeNull();
});

test('APP-237: a weight is rounded to the nearest, as Position shows it, and an account worth nothing has none', async () => {
  const [nova] = await (await holding()).broker.positions(), positions = [{ ...nova!, valueCents: 784_080n }];
  expect(largestOf({ positions, portfolioValueCents: 10_242_000n })).toEqual({ symbol: 'NOVA', weightBps: 766 }); // 765.55
  for (const portfolioValueCents of [0n, null]) expect(largestOf({ positions, portfolioValueCents })).toBeNull();
});

test('APP-237: without a broker our own records still speak, the rest is unknown, and buying is not called open', async () => {
  expect(await read(null)).toMatchObject({ read_at: null, buying: { state: 'stopped', reasons: [{ why: 'not_connected' }] }, switch_on: false, position: { largest: null }, daily_loss: { used: null, stopped: false }, new_trades: { used: 0 }, cash: null });
  const b = await start();
  await turnOn(db, b.account, 'owner', 'x', b.clock.now);
  expect(await why(null)).toEqual(['switch_on', 'not_connected']);
});

/** The screen beside the gate itself, for a plain buy of a name that is not held. */
const beside = async (b: Bench): Promise<{ open: boolean; why: string[]; passes: boolean }> => {
  const id = pid(), { buying } = await read(b); // read first: an approval uses a trade
  await b.propose(id, { symbol: 'WHOL', qty: '10', limit: '10', stop: '9.2', reference: '10' });
  const answer = await approve(b.desk, id);
  return { open: buying.state === 'open', why: buying.reasons.map(r => r.why), passes: !('refused' in answer) && answer.checked.ok };
};
const STATES: [name: string, why: string[], change: (b: Bench) => Promise<void> | void][] = [
  ['nothing wrong', [], () => undefined],
  ['the loss at its limit before a round has written it down', ['loss_day'], b => { b.desk.prices = { latest: async names => new Map(names.map(n => [n, { price: d(n === 'NOVA' ? '150' : '10'), at: b.clock.now }])) }; const positions = b.broker.positions.bind(b.broker); b.broker.positions = async () => (await positions()).map(p => (p.symbol === 'NOVA' ? { ...p, price: d('150'), valueCents: 148_425n } : p)); const account = b.broker.account.bind(b.broker); b.broker.account = async () => { const a = await account(); return { ...a, equityCents: a.cashCents + 148_425n }; }; }],
  ['an account of the other kind', ['other_account'], b => { const account = b.broker.account.bind(b.broker); b.broker.account = async () => ({ ...await account(), mode: 'live' }); }],
  ['all trading stopped', ['switch_on'], async b => { await turnOn(db, b.account, 'owner', 'x', b.clock.now); }],
  ['a holding without a stop-loss', ['no_stop'], async b => { for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId); }],
  ['something done outside', ['unanswered'], b => b.insert('external_events', { id: pid(), account_id: b.account, kind: 'transfer', symbol: null, amount_cents: 1, detail_json: '{}', broker_time: null, created_at: b.clock.now })],
];
test.each(STATES)('APP-237: %s: the screen says "open" exactly when the gate lets a plain buy pass', async (_, why, change) => {
  const b = await holding(), prices = b.desk.prices;
  b.desk.prices = { latest: async names => { const got = new Map(await prices.latest(names)); if (names.includes('WHOL')) got.set('WHOL', { price: d('10'), at: b.clock.now }); return got; } };
  await change(b);
  expect(await beside(b)).toEqual({ open: why.length === 0, why, passes: why.length === 0 });
});

test('APP-237: nothing free to spend stops buying, down to the smallest order', async () => {
  const b = await start(), account = await b.broker.account();
  // So little money is a day of loss as well, which has its own test above.
  for (const [cashCents, stops] of [[99n, true], [100n, false]] as const) { b.broker.account = async () => ({ ...account, cashCents, equityCents: cashCents }); expect([cashCents, (await why(b)).includes('no_cash')]).toEqual([cashCents, stops]); }
});
