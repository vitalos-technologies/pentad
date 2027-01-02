// Portfolio and Position from the broker and the journal (APP-104, APP-105). Names and figures are invented.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Asset, Portfolio, Position } from '@pentad/shared/schemas';
import { approve } from '../src/broker/decide.ts';
import type { Desk } from '../src/broker/state.ts';
import { tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { asset } from '../src/routes/assets.ts';
import { portfolio } from '../src/routes/portfolio.ts';
import { position } from '../src/routes/position.ts';
import { addBars } from '../src/storage/bars.ts';
import { MORNING, bench, confirm, db, pid, type Bench, type Proposed } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await db.batch(['accounts', 'bars_daily'].map(t => db.prepare(`DELETE FROM ${t}`))); });

const begin = async (over: Parameters<typeof bench>[1] = {}): Promise<Bench> => {
  const b = await bench(undefined, over);
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-12-01T00:00:00Z' });
  return b;
};
const reads = (desk: Desk | null) => {
  const app = new Hono<App>().get('/api/portfolio', portfolio(() => desk)).get('/api/positions/:symbol', position(() => desk)).get('/api/assets/:symbol', asset(() => desk));
  const get = (path: string): Promise<Response> => ask(path, { app, env: makeEnv({ DATA_SOURCE: 'live' }) });
  return {
    get, all: async (): Promise<Portfolio> => Portfolio.parse(await (await get('/api/portfolio')).json()),
    one: async (symbol: string, range = 'All'): Promise<Position> => Position.parse(await (await get(`/api/positions/${encodeURIComponent(symbol)}?range=${range}`)).json()),
  };
};
const buy = async (b: Bench, over: Proposed = {}): Promise<void> => { const id = pid(), shown = await b.propose(id, over); await approve(b.desk, id); await confirm(b.desk, id, shown); };
const round = async (b: Bench, times = 3): Promise<void> => { for (let i = 0; i < times; i++) await tick(b.desk, b.account); };
/** NOVA, bought in the evening and filled at the next open: 9.895 at $413.00. */
const PRICES = { NOVA: [['2026-12-29T14:30:00Z', '412.6'], ['2026-12-29T16:00:00Z', '420'], ['2026-12-30T14:30:00Z', '413'], ['2026-12-30T17:00:00Z', '400']].map(([at, price]) => ({ at: at!, price: d(price!) })) };
const held = async (): Promise<Bench> => { const b = await begin({ prices: PRICES }); await buy(b); b.clock.now = MORNING; await round(b); return b; };
const closes = (symbol: string, days: Record<string, string>): Promise<unknown> => addBars(db, Object.entries(days).map(([sessionDate, close]) => (
  { symbol, sessionDate, open: close, high: close, low: close, close, volume: '1', source: 'sip', rawId: 'r', fetchedAt: `${sessionDate}T21:20:00Z` })));

test('the first day: no account, no broker and no snapshot is not known, never zero and never "nothing held"', async () => {
  const none = { sample: false, valued_at: null, value_cents: null, since_start_bps: null, invested_cents: null, cash_cents: null, mix: [], holdings: [] };
  expect(await reads(null).all()).toMatchObject(none);
  expect((await reads(null).get('/api/positions/NOVA')).status).toBe(503);
});

test('all cash: the value is the cash, and no name is held', async () => {
  const b = await begin();
  expect(await reads(b.desk).all()).toMatchObject({ as_of: b.clock.now, valued_at: b.clock.now, value_cents: 10_000_000, invested_cents: 0, cash_cents: 10_000_000, mix: [], holdings: [] });
  expect((await reads(b.desk).get('/api/positions/NOVA')).status).toBe(404);
});

test('a holding: its value, what it cost, its weight and its stop, and both screens agree', async () => {
  const b = await held();
  await b.insert('calls', { id: pid(), run_id: 'r', account_id: b.account, symbol: 'NOVA', action: 'hold', reason: 'Hold while orders grow.', held: 1, opened: 0, created_at: '2026-12-29T21:40:00Z' });
  b.clock.now = '2026-12-30T17:30:00Z'; // it trades at $400.00 now
  const r = reads(b.desk), p = await r.all(), one = await r.one('NOVA');
  expect(p).toMatchObject({ value_cents: 9_987_136, invested_cents: 395_800, cash_cents: 9_591_336, mix: [{ symbol: 'NOVA', pct: 100 }], holdings: [{ symbol: 'NOVA', value_cents: 395_800, return_bps: -315 }] });
  expect(one).toMatchObject({
    qty: '9.895', unit: 'shares', value_cents: 395_800, return_cents: -12_864, return_bps: -315, avg_cost: '413', last_price: '400', weight_bps: 396, stop_loss: '380', manager: { call: 'hold', view: 'Hold while orders grow.' },
  });
});

test('the manager\'s words say which evening they are from, once it has a report on the name', async () => {
  const b = await held(), r = reads(b.desk), view = async () => (await r.one('NOVA')).manager;
  const evening = async (date: string): Promise<string> => {
    const id = pid();
    await b.insert('runs', { id, account_id: b.account, london_date: date, us_session_date: date, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: `${date}T21:15:00Z` });
    await b.insert('calls', { id: pid(), run_id: id, account_id: b.account, symbol: 'NOVA', action: 'hold', reason: `Of ${date}.`, held: 1, opened: 0, created_at: `${date}T21:40:00Z` });
    return id;
  };
  const status = (id: string, now: string, at: string): Promise<unknown> => b.insert('run_events', { id: pid(), run_id: id, status: now, note: null, created_at: at });
  const verdict = (id: string): Promise<unknown> => b.insert('verdicts', { id: pid(), run_id: id, symbol: 'NOVA', check_name: 'technicals', signal: '+', label: 'Pass', text: 'Reason.', created_at: '2026-12-30T21:30:00Z' });
  const first = await evening('2027-01-04'); await verdict(first); await status(first, 'running', '2027-01-04T21:15:00Z');
  expect(await view()).toEqual({ call: 'hold', view: 'Of 2027-01-04.', run_id: null }); // still going on
  await status(first, 'degraded', '2027-01-04T21:50:00Z');
  expect(await view()).toEqual({ call: 'hold', view: 'Of 2027-01-04.', run_id: first });
  const next = await evening('2027-01-05'); await status(next, 'complete', '2027-01-05T21:50:00Z'); // no check has looked at the name
  expect(await view()).toEqual({ call: 'hold', view: 'Of 2027-01-05.', run_id: null });
  const last = await evening('2027-01-06'); await verdict(last); await status(last, 'failed', '2027-01-06T21:50:00Z');
  expect(await view()).toEqual({ call: 'hold', view: 'Of 2027-01-06.', run_id: null });
});

test('the line starts on the day it was bought, and "1D" is the last close and the one before', async () => {
  const b = await held();
  await closes('NOVA', { '2026-12-28': '405', '2026-12-29': '420', '2026-12-30': '400', '2026-12-31': '390', '2027-01-04': '395' });
  b.clock.now = '2027-01-04T22:00:00Z';
  const r = reads(b.desk);
  expect((await r.one('NOVA')).series).toEqual({ range: 'All', days: ['2026-12-30', '2026-12-31', '2027-01-04'], prices: ['400', '390', '395'] });
  expect((await r.one('NOVA', '1D')).series.prices).toEqual(['390', '395']);
});

test('Asset detail says what is held as Position does, and the last day and year in figures', async () => {
  const b = await held(), r = reads(b.desk), page = async (): Promise<Asset> => Asset.parse(await (await r.get('/api/assets/NOVA')).json());
  try {
    expect((await page()).day).toBeNull();
    await closes('NOVA', { '2025-11-03': '900', '2026-03-02': '300', '2026-12-29': '420', '2026-12-30': '400' });
    b.clock.now = '2026-12-31T09:00:00Z';
    vi.useFakeTimers({ now: new Date(b.clock.now), toFake: ['Date'] });
    const one = await r.one('NOVA'), { day, holding } = await page();
    expect(holding).toEqual({ at: null, qty: one.qty, value_cents: one.value_cents, return_cents: one.return_cents, return_bps: one.return_bps });
    expect(day).toEqual({ on: '2026-12-30', open: '400', high: '400', low: '400', volume: 1, before: '420', year_high: '420', year_low: '300' });
    expect(Asset.parse(await (await reads(null).get('/api/assets/NOVA')).json()).holding).toMatchObject({ at: MORNING, qty: one.qty }); // the broker is away: the last stored figures
  } finally { vi.useRealTimers(); }
});

test('one read of the broker a page; when it does not answer, the last stored figures with their time', async () => {
  const b = await held(), r = reads(b.desk), spy = vi.spyOn(b.broker, 'positions');
  await r.all(); await r.one('NOVA');
  expect(spy).toHaveBeenCalledTimes(2);
  const stored = { valued_at: MORNING, cash_cents: 9_591_336, value_cents: 10_000_000, holdings: [{ symbol: 'NOVA', value_cents: 408_664, return_bps: 0 }] };
  b.clock.now = '2026-12-30T17:30:00Z';
  spy.mockRejectedValue(new Error('down'));
  expect(await r.all()).toMatchObject({ as_of: b.clock.now, ...stored });
  expect(await r.one('NOVA')).toMatchObject({ valued_at: MORNING, last_price: '413', stop_loss: '380' });
  expect(await reads(null).all()).toMatchObject(stored);
});

test('a split or a trade made elsewhere: the value is known, the cost and the return are not', async () => {
  const b = await held(), real = b.broker.positions.bind(b.broker);
  b.broker.positions = async () => (await real()).map(p => ({ ...p, qty: p.qty * 2n }));
  expect((await reads(b.desk).all()).holdings).toMatchObject([{ symbol: 'NOVA', return_bps: null }]);
  expect(await reads(b.desk).one('NOVA')).toMatchObject({ qty: '19.79', avg_cost: null, return_cents: null, return_bps: null, series: { prices: [] } });
});

test('a holding without a price: it is listed last, and the total, the mix and its weight are not known', async () => {
  const b = await held(), real = b.broker.positions.bind(b.broker);
  b.broker.positions = async () => [{ symbol: 'WHOL', assetClass: 'us_equity', qty: 10n ** 9n, price: null, valueCents: null }, ...await real()];
  const r = reads(b.desk);
  expect(await r.all()).toMatchObject({ value_cents: null, invested_cents: null, cash_cents: 9_591_336, mix: [], holdings: [{ symbol: 'NOVA' }, { symbol: 'WHOL', value_cents: null, return_bps: null }] });
  expect(await r.one('WHOL')).toMatchObject({ value_cents: null, last_price: null, weight_bps: null, stop_loss: null });
});

test('beyond six holdings the smallest are Other, last, and the shares add up to 100', async () => {
  const b = await begin();
  b.broker.positions = async () => Array.from({ length: 9 }, (_, k) => ({ symbol: `N${k}`, assetClass: 'us_equity' as const, qty: 10n ** 9n, price: 10n ** 9n, valueCents: BigInt(100 * (k + 1)) }));
  const { mix, holdings } = await reads(b.desk).all();
  expect(mix.map(m => m.symbol)).toEqual(['N8', 'N7', 'N6', 'N5', 'N4', 'N3', null]);
  expect(mix.reduce((sum, m) => sum + m.pct, 0)).toBe(100);
  expect(holdings).toHaveLength(9);
});

test('a stop the broker no longer shows is not working, whatever the journal last heard', async () => {
  const b = await held();
  b.broker.openOrders = async () => [];
  expect((await reads(b.desk).one('NOVA')).stop_loss).toBeNull();
});
