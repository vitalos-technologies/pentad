// Allocation and Profit and loss from the broker and the journal (APP-225, APP-226). Names and figures are invented.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Allocation, Portfolio, Position, ProfitLoss } from '@pentad/shared/schemas';
import { approve } from '../src/broker/decide.ts';
import type { Desk } from '../src/broker/state.ts';
import { takeSnapshot } from '../src/broker/value.ts';
import { tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { allocation, profitLoss } from '../src/routes/money.ts';
import { portfolio } from '../src/routes/portfolio.ts';
import { position } from '../src/routes/position.ts';
import { MORNING, bench, confirm, db, pid, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); vi.useRealTimers(); serveKeys(); await db.prepare('DELETE FROM accounts').run(); });

const get = async (desk: Desk | null, path: string): Promise<unknown> => {
  const app = new Hono<App>().get('/api/allocation', allocation(() => desk)).get('/api/profit-loss', profitLoss).get('/api/portfolio', portfolio(() => desk)).get('/api/positions/:symbol', position(() => desk));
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
