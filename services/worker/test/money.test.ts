// Allocation and Profit and loss from the broker and the journal (APP-225, APP-226). Names and figures are invented.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { rightPct } from '@pentad/core/right-pct';
import { Allocation, Performance, Portfolio, PortfolioHistory, Position, ProfitLoss, Scorecard, type Today } from '@pentad/shared/schemas';
import { approve } from '../src/broker/decide.ts';
import type { Desk } from '../src/broker/state.ts';
import { takeSnapshot } from '../src/broker/value.ts';
import { tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { checkMoney, compareMoney, screens, type MoneyNote } from '../src/ops/money-agrees.ts';
import { scoreOf } from '../src/pipeline/score.ts';
import { allocation, performance, portfolioHistory, profitLoss } from '../src/routes/money.ts';
import { portfolio } from '../src/routes/portfolio.ts';
import { position } from '../src/routes/position.ts';
import { MORNING, bench, confirm, db, pid, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); vi.useRealTimers(); serveKeys(); await db.prepare('DELETE FROM accounts').run(); });

const get = async (desk: Desk | null, path: string): Promise<unknown> => {
  const app = new Hono<App>().get('/api/allocation', allocation(() => desk)).get('/api/profit-loss', profitLoss).get('/api/portfolio-history', portfolioHistory).get('/api/performance', performance).get('/api/portfolio', portfolio(() => desk)).get('/api/positions/:symbol', position(() => desk));
  return (await ask(path, { app, env: makeEnv({ DATA_SOURCE: 'live' }) })).json();
};
const profit = async (range = 'all'): Promise<ProfitLoss> => ProfitLoss.parse(await get(null, `/api/profit-loss?range=${range}`));
const begin = async (over: Parameters<typeof bench>[1] = {}): Promise<Bench> => {
  const b = await bench(undefined, over);
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-12-01T00:00:00Z' });
  return b;
};
/** NOVA bought in the evening and filled at the next opening: 9.895 at $413.00, which is $4,086.64. It closes at $400.00. */
const PRICES = { NOVA: [['2026-12-29T14:30:00Z', '412.6'], ['2026-12-29T16:00:00Z', '420'], ['2026-12-30T14:30:00Z', '413'], ['2026-12-30T17:00:00Z', '400']].map(([at, price]) => ({ at: at!, price: d(price!) })) };
const held = async (): Promise<Bench> => {
  const b = await begin({ prices: PRICES }), id = pid(), shown = await b.propose(id);
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  b.clock.now = MORNING;
  for (let i = 0; i < 3; i++) await tick(b.desk, b.account);
  return b;
};
const position0 = (symbol: string, qty: string, cents: number): object => ({ symbol, qty, price: null, value_cents: cents });
/** A close as the evening stores it. The clock of the reads stands after the last one. */
const close = async (b: Bench, day: string, cash: number, ...held: object[]): Promise<void> => {
  const value = cash + (held as { value_cents: number }[]).reduce((sum, h) => sum + h.value_cents, 0);
  await b.insert('equity_snapshots', { id: `${day}-${b.account}`, account_id: b.account, taken_at: `${day}T21:00:00Z`, session_date: day, reason: 'close', value_cents: value, cash_cents: cash, invested_cents: value - cash, positions_json: JSON.stringify(held), created_at: `${day}T21:05:00Z` });
};
const outside = (b: Bench, kind: string, day: string, cents: number | null, more: { symbol?: string; change?: string } = {}): Promise<void> =>
  b.insert('external_events', { id: pid(), account_id: b.account, kind, symbol: more.symbol ?? null, amount_cents: cents, detail_json: JSON.stringify({ day, change: more.change ?? null }), broker_time: null, created_at: `${day}T22:00:00Z` });

test('Allocation: the weights of one read, the same as on Position, with cash, class, sector and the limit', async () => {
  const b = await held();
  b.clock.now = '2026-12-30T17:30:00Z';
  const a = Allocation.parse(await get(b.desk, '/api/allocation'));
  expect(a).toMatchObject({
    valued_at: b.clock.now, total_cents: 9_987_136, not_valued: [], cash: { value_cents: 9_591_336, weight_bps: 9_604 }, max_position_bps: 1000,
    names: [{ symbol: 'NOVA', class: 'share', sector: null, value_cents: 395_800, weight_bps: 396, over_limit: false }], classes: [{ label: 'Shares', value_cents: 395_800, weight_bps: 396 }], sectors: [{ label: 'No sector known', weight_bps: 396 }],
  });
  const p = Portfolio.parse(await get(b.desk, '/api/portfolio')), one = Position.parse(await get(b.desk, '/api/positions/NOVA'));
  expect([a.total_cents, a.cash!.value_cents, a.names[0]!.weight_bps]).toEqual([p.value_cents, p.cash_cents, one.weight_bps]);
});

test('Allocation: a holding without a price is named, and the limit is worked out from cents and not from the weight shown', async () => {
  const b = await begin();
  const of = (symbol: string, valueCents: bigint | null) => ({ symbol, assetClass: symbol.includes('/') ? 'crypto' as const : 'us_equity' as const, qty: 10n ** 9n, price: valueCents, valueCents });
  const cash = (await b.broker.account()).cashCents; // $100,000.00
  // Together with the cash the whole is $200,000: one cent over a tenth of it shows as 10% too.
  b.broker.positions = async () => [of('EDGE', 2_000_000n), of('OVER', 2_000_001n), of('BIG', 5_499_999n), of('COIN/USD', 500_000n), of('WHOL', null)];
  const a = Allocation.parse(await get(b.desk, '/api/allocation'));
  expect(a.total_cents).toBe(Number(cash) + 10_000_000);
  expect(a.names.map(n => [n.symbol, n.weight_bps, n.over_limit])).toEqual([['BIG', 2750, true], ['OVER', 1000, true], ['EDGE', 1000, false], ['COIN/USD', 250, false], ['WHOL', null, null]]);
  expect(a.not_valued).toEqual(['WHOL']);
  expect(a.classes.map(x => [x.label, x.value_cents])).toEqual([['Shares', 9_500_000], ['Coins', 500_000]]);
  expect(a.sectors.map(x => x.label)).toEqual(['No sector known', 'Coins']);
  // Names, kinds and sectors are the same cents each time: with the cash they make the whole.
  for (const parts of [a.names, a.classes, a.sectors]) {
    expect(parts.reduce((sum, x) => sum + (x.value_cents ?? 0), a.cash!.value_cents)).toBe(a.total_cents);
    expect(Math.abs(parts.reduce((sum, x) => sum + (x.weight_bps ?? 0), a.cash!.weight_bps) - 10_000)).toBeLessThanOrEqual(parts.length + 1); // each is rounded by itself
  }
});

test('nothing known is null and empty, never zero', async () => {
  expect(await get(null, '/api/allocation')).toMatchObject({ sample: false, valued_at: null, total_cents: null, cash: null, names: [] });
  expect(await profit()).toMatchObject({ sample: false, period: null, parts: null, names: [] });
  const b = await begin(); // one close, so there is no change yet
  expect(await profit()).toMatchObject({ period: null, parts: null });
  expect(Allocation.parse(await get(b.desk, '/api/allocation'))).toMatchObject({ total_cents: 10_000_000, cash: { weight_bps: 10_000 }, names: [], classes: [] });
});

test('Profit and loss after a real buy and its close: an open loss, to the cent what the holding says', async () => {
  const b = await held();
  b.clock.now = '2026-12-30T21:02:00Z';
  await takeSnapshot(b.desk, b.account, `c-${b.account}`, 'close', '2026-12-30T21:00:00Z', '2026-12-30');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T22:00:00Z') });
  expect(await profit()).toMatchObject({
    period: { from: '2026-12-28', to: '2026-12-30', from_cents: 10_000_000, to_cents: 9_987_136 }, cost_not_known: [], not_explained: { names: [], cash_cents: 0 },
    parts: { change_cents: -12_864, made_cents: 0, open_cents: -12_864, gain_cents: -12_864, income_cents: 0, fees_cents: 0, paid_cents: 0, not_explained_cents: 0 }, names: [{ symbol: 'NOVA', open_cents: -12_864 }],
  });
  expect(Position.parse(await get(b.desk, '/api/positions/NOVA')).return_cents).toBe(-12_864);
});

test('Profit and loss: a dividend, a fee, money paid in, a split, a trade made elsewhere and what nobody explains each in its own place', async () => {
  const b = await held();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-08T22:00:00Z') });
  await outside(b, 'dividend', '2027-01-04', 700, { symbol: 'NOVA' }); await outside(b, 'fee', '2027-01-04', -30); await outside(b, 'transfer', '2027-01-05', 50_000);
  await outside(b, 'other', '2027-01-05', 11);
  await b.insert('external_events', { id: pid(), account_id: b.account, kind: 'trade', symbol: 'ELSE', amount_cents: -10_000, detail_json: JSON.stringify({ change: '2000000000', price: '50000000000' }), broker_time: '2027-01-05T15:00:00Z', created_at: '2027-01-05T15:01:00Z' });
  await close(b, '2027-01-06', 9_591_336 + 700 - 30 + 50_000 + 11 - 10_000, position0('NOVA', '9.895', 420_000), position0('ELSE', '2', 10_500), position0('ODD', '1', 900));
  const p = await profit();
  expect(p.parts).toEqual({ change_cents: p.period!.to_cents - 10_000_000, made_cents: null, open_cents: null, gain_cents: 420_000 - 408_664 + 500, income_cents: 700, fees_cents: -30, paid_cents: 50_000, not_explained_cents: 911 });
  expect([p.cost_not_known, p.not_explained]).toEqual([['ELSE'], { names: ['ODD'], cash_cents: 11 }]);
  expect(p.names.map(n => [n.symbol, n.gain_cents, n.open_cents])).toEqual([['NOVA', 11_336, 11_336], ['ELSE', 500, null], ['ODD', null, null]]);
  // The split and nothing else happened: no gain and nothing strange.
  await outside(b, 'split', '2027-01-07', null, { symbol: 'NOVA', change: '9895000000' });
  await close(b, '2027-01-07', 9_632_017, position0('NOVA', '19.79', 420_000), position0('ELSE', '2', 10_500), position0('ODD', '1', 900));
  expect((await profit()).parts).toEqual(p.parts);
});

test('the range is the Scorecard\'s: from the first close inside it, and a close read on another day is none', async () => {
  const b = await begin();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-10T22:00:00Z') });
  await close(b, '2027-01-08', 10_100_000); await close(b, '2027-01-11', 10_200_000); await close(b, '2027-02-08', 10_500_000);
  await b.insert('equity_snapshots', { id: `late-${b.account}`, account_id: b.account, taken_at: '2027-02-09T21:00:00Z', session_date: '2027-02-09', reason: 'close', value_cents: 1, cash_cents: 1, invested_cents: 0, positions_json: '[]', created_at: '2027-02-10T09:00:00Z' });
  expect((await profit('30')).period).toEqual({ from: '2027-01-11', to: '2027-02-08', from_cents: 10_200_000, to_cents: 10_500_000 }); // 30 days before 8 February is 9 January
  expect((await profit('90')).period!.from).toBe('2026-12-28');
  expect((await ask('/api/profit-loss?range=7', { env: makeEnv({ DATA_SOURCE: 'live' }) })).status).toBe(400);
});

test('Portfolio history: a past close as it was stored, a gap where nothing was, and what happened since the close before it', async () => {
  const b = await held();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-08T22:00:00Z') });
  await b.insert('runs', { id: `daily-${b.account}-2027-01-04`, account_id: b.account, london_date: '2027-01-04', us_session_date: '2027-01-04', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: '2027-01-04T21:15:00Z' });
  await close(b, '2026-12-30', 9_591_336, position0('NOVA', '9.895', 395_800));
  await outside(b, 'dividend', '2027-01-05', 700, { symbol: 'NOVA' }); await outside(b, 'transfer', '2027-01-05', -50_000);
  await close(b, '2027-01-05', 9_542_036, position0('NOVA', '9.895', 420_000));
  const read = async (day = ''): Promise<PortfolioHistory> => PortfolioHistory.parse(await get(null, `/api/portfolio-history${day && `?day=${day}`}`));
  const newest = await read();
  // The run of 29 December worked on a session too; its close and the one of 4 January were never stored.
  expect(newest.days).toEqual([
    { date: '2027-01-05', value_cents: 9_962_036, change_cents: 9_962_036 - 9_987_136 }, { date: '2027-01-04', value_cents: null, change_cents: null }, { date: '2026-12-30', value_cents: 9_987_136, change_cents: -12_864 },
    { date: '2026-12-29', value_cents: null, change_cents: null }, { date: '2026-12-28', value_cents: 10_000_000, change_cents: null },
  ]);
  expect(newest.day).toMatchObject({
    date: '2027-01-05', since: '2026-12-30', value_cents: 9_962_036, cash_cents: 9_542_036, holdings: [{ symbol: 'NOVA', qty: '9.895', value_cents: 420_000, weight_bps: 422 }],
    events: [{ kind: 'dividend', day_only: true, symbol: 'NOVA', cents: 700, ours: true }, { kind: 'money', cents: -50_000, ours: false }],
  });
  const old = await read('2026-12-30');
  expect(old.day).toMatchObject({ date: '2026-12-30', since: '2026-12-28', holdings: [{ symbol: 'NOVA', value_cents: 395_800 }], events: [{ kind: 'buy', day_only: false, symbol: 'NOVA', qty: '9.895', cents: -408_664, ours: true }] });
  expect((await read('2026-12-28')).day).toMatchObject({ since: null, holdings: [], events: [], cash_cents: 10_000_000 });
  for (const gap of ['2027-01-04', '2027-01-09', '2020-01-01']) expect((await read(gap)).day).toBeNull();
  for (const bad of ['today', '2027-02-30', '2027-1-4']) expect((await ask(`/api/portfolio-history?day=${bad}`, { env: makeEnv({ DATA_SOURCE: 'live' }) })).status).toBe(400);
});

test('Performance: right and earned are two things, each with its count, and few cases are not ranked', async () => {
  const b = await begin();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-20T22:00:00Z') });
  const evening = (k: number): string => new Date(Date.parse('2026-12-30') + k * 86_400_000).toISOString().slice(0, 10), run = (k: number): string => `daily-${b.account}-${evening(k)}`, sector = async (symbol: string, name: string): Promise<void> => b.insert('universe_members', { id: `${symbol}-${b.account}`, universe_version: `s-${b.account}`, symbol, name: symbol, asset_class: 'us_equity', grp: 'us', sector: name, rank: 1, qty_step: '0.001', valid_from: '2026-01-01' });
  // One call a name and evening.
  for (let k = 0; k < 14; k++) await b.insert('runs', { id: run(k), account_id: b.account, london_date: evening(k), us_session_date: null, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: '2026-12-30T21:15:00Z' });
  await sector('MANY', 'Cloud'); await sector('MOST', 'Cloud'); await sector('LITTLE', 'Energy');
  const grade = async (kind: 'call' | 'check', subject: string, symbol: string, right: boolean, final = 1): Promise<void> => b.insert('grades', { id: pid(), subject_kind: kind, subject_id: subject, symbol, action: 'buy', reference_price: '1', mark_price: '1', move_bps: 0, band_bps: 200, horizon_days: 5, days_elapsed: 5, grade: right ? 'right' : 'wrong', final, created_at: 't' });
  const calls = async (symbol: string, right: number, wrong: number): Promise<void> => { for (let k = 0; k < right + wrong; k++) { const id = pid(); await b.insert('calls', { id, run_id: run(k), account_id: b.account, symbol, action: 'buy', reason: 'x', held: 0, opened: 1, created_at: '2026-12-30T21:30:00Z' }); await grade('call', id, symbol, k < right); } };
  await calls('MANY', 9, 5); await calls('MOST', 8, 2); await calls('LITTLE', 2, 0);
  const open = pid(); await b.insert('calls', { id: open, run_id: run(5), account_id: b.account, symbol: 'LITTLE', action: 'buy', reason: 'x', held: 0, opened: 1, created_at: '2026-12-30T21:30:00Z' }); await grade('call', open, 'LITTLE', false, 0); // not final yet
  for (let k = 0; k < 12; k++) { const id = pid(); await b.insert('verdicts', { id, run_id: run(0), symbol: `V${k}`, check_name: k < 10 ? 'technicals' : 'sentiment', signal: '+', label: 'x', created_at: 't' }); await grade('check', id, `V${k}`, k % 2 === 0); }
  // MANY was bought for $100 and sold by ten orders for $11 each; LITTLE lost $5 by one order, filled in ten parts.
  const trade = async (symbol: string, side: 'buy' | 'sell', qty: string, cents: number, at: string): Promise<void> => {
    const id = pid();
    await b.insert('orders', { id, account_id: b.account, client_order_id: id, broker: 'fake', mode: 'paper', symbol, side, purpose: 'external', order_type: 'market', time_in_force: 'day', qty, created_at: at });
    await b.insert('fills', { id, order_id: id, broker_fill_id: id, qty, price: '1', amount_cents: cents, filled_at: at, created_at: at });
  };
  await trade('MANY', 'buy', '10', 10_000, '2026-12-30T15:00:00Z'); for (let k = 0; k < 10; k++) await trade('MANY', 'sell', '1', 1_100, `2026-12-30T16:0${k}:00Z`);
  await trade('LITTLE', 'buy', '1', 2_000, '2026-12-30T15:00:00Z'); {
    const one = pid();
    await b.insert('orders', { id: one, account_id: b.account, client_order_id: one, broker: 'fake', mode: 'paper', symbol: 'LITTLE', side: 'sell', purpose: 'external', order_type: 'market', time_in_force: 'day', qty: '1', created_at: '2026-12-30T16:00:00Z' });
    for (let k = 0; k < 10; k++) await b.insert('fills', { id: `${one}-${k}`, order_id: one, broker_fill_id: `${one}-${k}`, qty: '0.1', price: '1', amount_cents: 150, filled_at: `2026-12-30T16:0${k}:00Z`, created_at: `2026-12-30T16:0${k}:00Z` });
  }
  await close(b, '2027-01-19', 10_000_500, position0('ODD', '1', 900));
  const p = Performance.parse(await get(null, '/api/performance'));
  const said = (all: { symbol?: string; label?: string; right: number; final: number; ranked: boolean }[]): unknown[] => all.map(x => [x.symbol ?? x.label, x.right, x.final, x.ranked]);
  expect(said(p.right.names)).toEqual([['MOST', 8, 10, true], ['MANY', 9, 14, true], ['LITTLE', 2, 2, false]]); // by the share and not the count; and two of two is not the best
  expect(said(p.right.sectors)).toEqual([['Cloud', 17, 24, true], ['Energy', 2, 2, false]]);
  expect(p.right.checks).toEqual([{ check: 'technicals', right: 5, final: 10, ranked: true }, { check: 'fundamentals', right: 0, final: 0, ranked: false }, { check: 'sentiment', right: 1, final: 2, ranked: false }]);
  expect(p.earned.names.map(n => [n.symbol, n.gain_cents, n.sales, n.ranked])).toEqual([['MANY', 1_000, 10, true], ['LITTLE', -500, 1, false]]);
  expect([p.earned.sectors, p.earned.left_out]).toEqual([[{ label: 'Cloud', gain_cents: 1_000, sales: 10, ranked: true }, { label: 'Energy', gain_cents: -500, sales: 1, ranked: false }], ['ODD']]);
  // The same money as on Profit and loss, and the same calls as on the Scorecard's own count.
  expect(p.earned.names.reduce((sum, n) => sum + n.gain_cents, 0)).toBe((await profit()).parts!.gain_cents);
  const { calls: counted } = await scoreOf(db, b.account, '2026-12-28', null);
  expect(p.right.names.reduce((sum, n) => sum + n.final, 0)).toBe(counted.final);
  // One accuracy on both screens, for the calls and for each check.
  await b.insert('trial_segments', { id: pid(), account_id: b.account, started_on: '2026-12-28', reason: 'x', baseline_json: '{}', benchmark_basket_json: '[]', starting_cash_cents: 10_000_000, created_at: 't' });
  const card = Scorecard.parse(await (await screens.request('/scorecard?range=all', {}, makeEnv({ DATA_SOURCE: 'live' }))).json());
  expect(Object.fromEntries(card.accuracy.map(a => [a.check, a.pct]))).toEqual(Object.fromEntries(p.right.checks.map(x => [x.check, rightPct(x.right, x.final)])));
  expect([card.calls.right, card.calls.total]).toEqual([17 + 2, 24 + 2]);
});

const compared = async (b: Bench, ask?: Parameters<typeof checkMoney>[2]): Promise<{ ok: number; note: MoneyNote | null } | null> => {
  await checkMoney(makeEnv({ DATA_SOURCE: 'live' }), new Date().toISOString(), ask);
  const row = await db.prepare("SELECT ok, note FROM job_runs WHERE step = 'money agrees' ORDER BY rowid DESC LIMIT 1").first<{ ok: number; note: string | null }>();
  expect(b.account).toBeTruthy();
  return row && { ok: row.ok, note: row.note === null ? null : JSON.parse(row.note) as MoneyNote };
};
/** Bought and half sold, with a dividend: two closes later the screens have all kinds of money to show. */
const lived = async (last = '2027-01-05'): Promise<Bench> => {
  const b = await held();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${last}T23:20:00Z`) });
  const id = pid();
  await b.insert('orders', { id: `${id}x`, account_id: b.account, client_order_id: `${id}x`, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'external', order_type: 'market', time_in_force: 'day', qty: '4', created_at: '2027-01-04T15:00:00Z' });
  await b.insert('fills', { id, order_id: `${id}x`, broker_fill_id: id, qty: '4', price: '420', amount_cents: 168_000, filled_at: '2027-01-04T15:00:00Z', created_at: '2027-01-04T15:01:00Z' });
  await outside(b, 'dividend', '2027-01-04', 700, { symbol: 'NOVA' });
  return b;
};
const CASH = 9_591_336 + 168_000 + 700, HELD = position0('NOVA', '5.895', 247_590);

test('APP-251: every night the screens are held against the journal and each other, and the row has no figure', async () => {
  const b = await lived();
  await close(b, '2027-01-05', CASH, HELD);
  const row = (await compared(b))!;
  expect(row).toEqual({ ok: 1, note: { compared: ['01', '02', '03', '04', '25', '26', '27', '30', '31', '43'], differs: [], whole: true } });
  expect(JSON.stringify(row)).not.toMatch(/\d{3}/); // ADR-013
});

test('APP-251: nothing to compare is no row; a stored value that does not add up, and money that a screen leaves out, are found', async () => {
  const none = await begin();
  const before = await db.prepare("SELECT COUNT(*) AS n FROM job_runs WHERE step = 'money agrees'").first('n');
  await checkMoney(makeEnv({ DATA_SOURCE: 'live' }), new Date().toISOString());
  expect([none.account !== '', await db.prepare("SELECT COUNT(*) AS n FROM job_runs WHERE step = 'money agrees'").first('n')]).toEqual([true, before]);
  await db.prepare('DELETE FROM accounts').run();

  // One cent more in the total than cash and holdings make.
  const b = await lived('2027-01-06');
  await b.insert('equity_snapshots', { id: `odd-${b.account}`, account_id: b.account, taken_at: '2027-01-05T21:00:00Z', session_date: '2027-01-05', reason: 'close', value_cents: CASH + 247_591, cash_cents: CASH, invested_cents: 247_591, positions_json: JSON.stringify([HELD]), created_at: '2027-01-05T21:05:00Z' });
  const odd = (await compared(b))!;
  expect(odd.ok).toBe(0);
  expect(odd.note!.differs).toEqual(expect.arrayContaining(['03', '25', '26', '27']));
  await db.prepare('DELETE FROM accounts').run();

  // A fill that the screens do not count, because it stands under the other mode.
  const c = await lived('2027-01-07'), id = pid();
  await c.insert('orders', { id, account_id: c.account, client_order_id: id, broker: 'fake', mode: 'live', symbol: 'NOVA', side: 'buy', purpose: 'external', order_type: 'market', time_in_force: 'day', qty: '1', created_at: '2027-01-05T15:00:00Z' });
  await c.insert('fills', { id, order_id: id, broker_fill_id: id, qty: '1', price: '1', amount_cents: 100, filled_at: '2027-01-05T15:00:00Z', created_at: '2027-01-05T15:01:00Z' });
  await close(c, '2027-01-05', CASH, HELD);
  expect(await compared(c)).toMatchObject({ ok: 0, note: { differs: ['26', '30', '43'] } });
});

test('APP-251: a look that could not be made is no agreement', async () => {
  const b = await lived('2027-01-08');
  await close(b, '2027-01-05', CASH, { symbol: 'NOVA', qty: 'five', price: null, value_cents: 1 });
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(await compared(b)).toEqual({ ok: 0, note: null });
  expect(said.mock.calls.join()).not.toMatch(/five|NOVA/);
});

/** All kinds of money: a dividend, a fee, money paid in, NOVA held and GONE bought and sold out again. */
const full = async (last: string): Promise<Bench> => {
  const b = await lived(last), cash = CASH - 30 + 50_000 - 10_000 + 11_000;
  await outside(b, 'fee', '2027-01-04', -30, { symbol: 'NOVA' }); await outside(b, 'transfer', '2027-01-04', 50_000);
  for (const [side, cents, hour] of [['buy', 10_000, 16], ['sell', 11_000, 17]] as const) {
    const id = pid();
    await b.insert('orders', { id, account_id: b.account, client_order_id: id, broker: 'fake', mode: 'paper', symbol: 'GONE', side, purpose: 'external', order_type: 'market', time_in_force: 'day', qty: '1', created_at: `2027-01-04T${hour}:00:00Z` });
    await b.insert('fills', { id, order_id: id, broker_fill_id: id, qty: '1', price: '100', amount_cents: cents, filled_at: `2027-01-04T${hour}:00:00Z`, created_at: `2027-01-04T${hour}:01:00Z` });
  }
  await close(b, '2027-01-05', cash, HELD);
  return b;
};
type Parts = NonNullable<ProfitLoss['parts']>;
/** The screens as they are, but Profit and loss comes out changed. */
const wrong = (change: (p: ProfitLoss) => ProfitLoss): Pick<typeof screens, 'request'> => ({
  request: (async (path: string, init: RequestInit, env: object) => { const res = await screens.request(path, init, env); return path.startsWith('/profit-loss') ? Response.json(change(await res.json())) : res; }) as typeof screens.request,
});
const parts = (change: (p: Parts) => Partial<Parts>) => (all: ProfitLoss): ProfitLoss => ({ ...all, parts: { ...all.parts!, ...change(all.parts!) } });

test('APP-251: money under the wrong word is found, though all of it still adds up', async () => {
  const b = await full('2027-01-09'), env = makeEnv({ DATA_SOURCE: 'live' });
  const p = ProfitLoss.parse(await (await screens.request('/profit-loss?range=all', {}, env)).json()), gone = p.names.find(n => n.symbol === 'GONE')!;
  expect([p.parts, gone.made_cents, gone.open_cents]).toEqual([expect.objectContaining({ income_cents: 700, fees_cents: -30, paid_cents: 50_000, not_explained_cents: 0 }), 1_000, 0]); // each part has something in it
  const note = async (change: (p: ProfitLoss) => ProfitLoss): Promise<string[]> => { return (await compareMoney(env, b.account, new Date().toISOString(), wrong(change)))!.differs; };
  expect(await note(x => x)).toEqual([]);
  expect(await note(parts(x => ({ income_cents: x.income_cents + x.paid_cents, paid_cents: 0 })))).toEqual(['26']);
  expect(await note(parts(x => ({ income_cents: x.fees_cents, fees_cents: x.income_cents })))).toEqual(['26']);
  expect(await note(parts(x => ({ made_cents: x.open_cents, open_cents: x.made_cents })))).toEqual(['26']);
  // The name that was sold out, and the totals with it.
  const moved = gone.made_cents!;
  expect(await note(all => ({ ...parts(x => ({ made_cents: x.made_cents! - moved, open_cents: x.open_cents! + moved }))(all), names: all.names.map(n => (n.symbol === 'GONE' ? { ...n, made_cents: 0, open_cents: moved } : n)) }))).toEqual(['26', '31']);
  expect(await compared(b)).toMatchObject({ ok: 1, note: { differs: [], whole: true } });
});

test('APP-251: a fill that Trade ledger leaves out, a fee with the wrong sign and an outcome that is a cent off are found', async () => {
  const b = await full('2027-01-16'), env = makeEnv({ DATA_SOURCE: 'live' });
  const note = async (at: string, change: (items: Record<string, unknown>[]) => Record<string, unknown>[]): Promise<string[]> => (await compareMoney(env, b.account, new Date().toISOString(), {
    request: (async (path: string, init: RequestInit, e: object) => { const res = await screens.request(path, init, e); if (!path.startsWith(at)) return res; const all = await res.json<{ items: Record<string, unknown>[] }>(); return Response.json({ ...all, items: change(all.items) }); }) as typeof screens.request,
  }))!.differs;
  expect([await note('/trades', x => x), await note('/closed-positions', x => x)]).toEqual([[], []]);
  expect(await note('/trades', x => x.slice(1))).toEqual(['30']);
  expect(await note('/trades', x => x.map(r => (r.kind === 'fee' ? { ...r, returned: true } : r)))).toEqual(['30']);
  expect(await note('/closed-positions', x => x.map(r => ({ ...r, gain_cents: Number(r.gain_cents) + 1 })))).toEqual(['26', '31']);
  expect(await note('/closed-positions', x => x.map(r => ({ ...r, bought_cents: Number(r.bought_cents) + 1 })))).toEqual(['31']);
  expect(await note('/closed-positions', () => [])).toEqual(['26', '31']);
});

test('APP-263: another last day on Today than on Portfolio is found', async () => {
  const b = await full('2027-01-16'), env = makeEnv({ DATA_SOURCE: 'live' }), now = new Date().toISOString();
  await close(b, '2027-01-04', CASH, HELD); // the trading day before: over a gap the change is not known
  const today = await (await screens.request('/today', {}, env)).json<Today>(), folio = await (await screens.request('/portfolio', {}, env)).json<Portfolio>();
  expect(today.portfolio.last_day).toMatchObject({ to: '2027-01-05', change_cents: expect.any(Number) as number });
  expect(folio.last_day).toEqual(today.portfolio.last_day);
  expect((await (await screens.request('/positions/NOVA', {}, env)).json<Position>()).last_day).toMatchObject({ from: today.portfolio.last_day!.from, to: '2027-01-05', change_cents: expect.any(Number) as number });
  const ask: Pick<typeof screens, 'request'> = { request: (async (path: string, init: RequestInit, of: object) => (path === '/today' ? Response.json({ ...today, portfolio: { ...today.portfolio, last_day: { ...today.portfolio.last_day, change_cents: 1 } } }) : screens.request(path, init, of))) as typeof screens.request };
  expect((await compareMoney(env, b.account, now, ask))!.differs).toEqual(['01', '03']);
});

test('APP-251: a name whose records add up is not called "not explained", and one whose records do not is', async () => {
  const b = await full('2027-01-13'), env = makeEnv({ DATA_SOURCE: 'live' }), now = new Date().toISOString();
  const strange = (symbol: string) => (all: ProfitLoss): ProfitLoss => ({ ...all, not_explained: { ...all.not_explained, names: [symbol] }, names: all.names.map(n => (n.symbol === symbol ? { ...n, made_cents: null, open_cents: null, gain_cents: null } : n)) });
  for (const symbol of ['GONE', 'NOVA']) expect((await compareMoney(env, b.account, now, wrong(strange(symbol))))!.differs, symbol).toEqual(expect.arrayContaining(['26', '43']));
  // One more held than any record says: the screens say so, and that is right.
  await close(b, '2027-01-06', CASH - 30 + 50_000 + 1_000, position0('NOVA', '6.895', 289_590));
  expect((await profit()).not_explained.names).toEqual(['NOVA']);
  expect(await compared(b)).toMatchObject({ ok: 1, note: { differs: [] } });
  expect((await compareMoney(env, b.account, now, wrong(all => ({ ...all, not_explained: { ...all.not_explained, names: [] } }))))!.differs).toEqual(expect.arrayContaining(['26', '43']));
});

test('APP-251: a trade of the broker\'s own app that came without an amount is not explained on the screens, and that is no difference', async () => {
  const b = await full('2027-01-15');
  await outside(b, 'trade', '2027-01-06', null, { symbol: 'NOVA', change: '1000000000' });
  await close(b, '2027-01-06', CASH - 30 + 50_000 + 1_000 - 42_000, position0('NOVA', '6.895', 289_590));
  expect((await profit()).not_explained.names).toEqual(['NOVA']);
  expect(await compared(b)).toMatchObject({ ok: 1, note: { differs: [] } });
});

test('APP-251: sold after the last close: what is open now is no longer what was open then, and that is no difference', async () => {
  const b = await full('2027-01-14'), id = pid();
  await b.insert('orders', { id, account_id: b.account, client_order_id: id, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'buy', purpose: 'external', order_type: 'market', time_in_force: 'day', qty: '1', created_at: '2027-01-05T23:00:00Z' });
  await b.insert('fills', { id, order_id: id, broker_fill_id: id, qty: '1', price: '900', amount_cents: 90_000, filled_at: '2027-01-05T23:00:00Z', created_at: '2027-01-05T23:01:00Z' });
  expect(await compared(b)).toMatchObject({ ok: 1, note: { differs: [], whole: false } });
});

test('APP-251: a split that leaves the cost of a name unknown keeps no night from being whole', async () => {
  const b = await full('2027-01-12');
  await outside(b, 'split', '2027-01-06', null, { symbol: 'NOVA', change: '5895000000' });
  await close(b, '2027-01-06', CASH - 30 + 50_000 + 1_000, position0('NOVA', '11.79', 247_590));
  const p = await profit();
  expect([p.parts!.made_cents, p.cost_not_known]).toEqual([null, ['NOVA']]);
  // Without the totals each name is still held: what it made and what is open are its gain.
  const off = await compareMoney(makeEnv({ DATA_SOURCE: 'live' }), b.account, new Date().toISOString(), wrong(all => ({ ...all, names: all.names.map(n => (n.symbol === 'GONE' ? { ...n, made_cents: 0 } : n)) })));
  expect(off!.differs).toEqual(['26', '31']);
  expect(await compared(b)).toMatchObject({ ok: 1, note: { differs: [], whole: true } });
});

test('APP-251: an account that moves during the look is looked at again; one that never holds still leaves no row', async () => {
  const b = await full('2027-01-10');
  let asked = 0, moves = 1, k = 0;
  /** A coin's fill, stored between two screens. */
  const moving: Pick<typeof screens, 'request'> = { request: (async (path: string, init: RequestInit, env: object) => {
    if (path === '/menu' && asked++ < moves) await b.insert('equity_snapshots', { id: `m${++k}-${b.account}`, account_id: b.account, taken_at: `2027-01-06T0${k}:00:00Z`, session_date: null, reason: 'fill', value_cents: 5, cash_cents: 5, invested_cents: 0, positions_json: '[]', created_at: `2027-01-06T0${k}:00:00Z` });
    return screens.request(path, init, env);
  }) as typeof screens.request };
  expect(await compared(b, moving)).toMatchObject({ ok: 1, note: { differs: [], whole: false } }); // the newest moment is no close now
  expect(asked).toBe(2);
  const rows = async (): Promise<number | null> => db.prepare("SELECT COUNT(*) AS n FROM job_runs WHERE step = 'money agrees'").first<number>('n'), before = await rows();
  vi.setSystemTime(new Date('2027-01-11T23:20:00Z')); asked = 0; moves = 99;
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await checkMoney(makeEnv({ DATA_SOURCE: 'live' }), new Date().toISOString(), moving);
  expect([asked, await rows()]).toEqual([3, before]);
  expect(said.mock.calls.join()).toContain('the account moved during every look');
});
