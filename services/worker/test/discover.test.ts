// APP-106: screen 05 from stored closes. Companies and figures are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { Discover, Movers, type Period } from '@pentad/shared/schemas';
import { ensureAccount } from '../src/storage/account.ts';
import { addBars } from '../src/storage/bars.ts';
import { discoverAsOf, moversAsOf } from '../src/storage/discover.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, NOW = '2026-12-30T09:00:00.000Z';
const SESSIONS = ['2026-11-27', '2026-11-30', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29'];
let account = '';
let n = 0;
beforeEach(async () => {
  account = `d${++n}`;
  await DB.batch(['bars_daily', 'universe_members', 'watchlist_items'].map(t => DB.prepare(`DELETE FROM ${t}`)));
});

const member = (symbol: string, rank: number, sector: string | null = 'Energy', over: { grp?: string; to?: string; version?: string } = {}): Promise<unknown> => DB.prepare(
  "INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from, valid_to) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '1', '2026-01-01', ?)",
).bind(symbol, over.version ?? 'v', symbol, `${symbol} Inc.`, symbol.includes('/') ? 'crypto' : 'us_equity', over.grp ?? (symbol.includes('/') ? 'crypto' : 'us'), sector, rank, over.to ?? null).run();
/** Closes on the last of these days, stored a day after each. */
const closes = (symbol: string, prices: string[], days = SESSIONS): Promise<unknown> => addBars(DB, prices.map((close, k) => {
  const sessionDate = days.slice(-prices.length)[k]!;
  return { symbol, sessionDate, open: close, high: close, low: close, close, volume: '1', source: symbol.includes('/') ? 'alpaca_us' as const : 'sip' as const, rawId: 'r', fetchedAt: new Date(Date.parse(sessionDate) + 86_400_000 + 1000).toISOString() };
}));
const read = (period: Period = 'today', now = NOW): ReturnType<typeof discoverAsOf> => discoverAsOf(DB, account, period, now);

test('nothing stored is no data, never an empty screen', async () => {
  expect(await read()).toBeNull();
  await member('AAA', 1);
  expect(await read()).toBeNull();
});

test('each period runs from the close it starts at', async () => {
  await member('AAA', 1);
  await closes('AAA', ['50', '80', '90', '100', '95', '96', '98', '101']);
  const seen = async (p: Period): Promise<unknown> => { const [name] = (await read(p))!.names; return [name!.price, name!.change_bps, name!.trend[0], name!.trend.length]; };
  expect(await seen('today')).toEqual(['101', 306, '98', 2]);
  expect(await seen('week')).toEqual(['101', 100, '100', 5]); // from Tuesday the 22nd
  expect(await seen('month')).toEqual(['101', 10200, '50', 8]); // 30 days back is a Sunday: from the Friday before
});

test('the largest moves come first, falls too, and a name with a day missing is not among them', async () => {
  for (const [k, s] of ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH', 'BTC/USD'].entries()) await member(s, k + 1);
  for (const [s, last] of [['AAA', '101'], ['BBB', '95'], ['CCC', '103'], ['DDD', '100'], ['EEE', '102'], ['FFF', '100.5']] as const) await closes(s, ['100', last]);
  await closes('BTC/USD', ['100', '96']);
  await closes('GGG', ['100', '150'], SESSIONS.slice(0, -1)); // no close for the last session
  const got = (await read())!;
  expect(got.movers).toEqual(['BBB', 'BTC/USD', 'CCC', 'EEE', 'AAA']);
  expect(got.names.map(x => x.symbol)).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'BTC/USD']); // HHH has no price
  expect(got.names.find(x => x.symbol === 'BBB')!.change_bps).toBe(-500);
});

test('APP-229: from the largest rise to the largest fall, shares and coins apart, between two closes that are named; what lacks one is counted', async () => {
  const movers = async (p: Period = 'today', now = NOW): ReturnType<typeof moversAsOf> => moversAsOf(DB, account, p, now);
  expect(await movers()).toBeNull();
  for (const [k, s] of ['AAA', 'BBB', 'CCC', 'DDD', 'GGG', 'HHH', 'BTC/USD', 'ETH/USD'].entries()) await member(s, k + 1);
  for (const [s, last] of [['AAA', '101'], ['BBB', '95'], ['CCC', '103'], ['DDD', '100']] as const) await closes(s, ['100', last]);
  await closes('GGG', ['100', '150'], SESSIONS.slice(0, -1)); // no close of the last session; HHH has none at all
  await closes('BTC/USD', ['100', '96'], ['2026-12-28', '2026-12-29']); await closes('ETH/USD', ['100', '101'], ['2026-12-28', '2026-12-29']);
  const got = (await movers())!, moved = (part: Movers['shares']): unknown => part && [part.from, part.to, part.left_out, part.names.map(m => [m.symbol, m.price, m.change_bps])];
  expect(moved(got.shares)).toEqual(['2026-12-28', '2026-12-29', 2, [['CCC', '103', 300], ['AAA', '101', 100], ['DDD', '100', 0], ['BBB', '95', -500]]]);
  expect(moved(got.coins)).toEqual(['2026-12-28', '2026-12-29', 0, [['ETH/USD', '101', 100], ['BTC/USD', '96', -400]]]);
  // A session that still runs has no close: the day before stands, and says so.
  await addBars(DB, [{ symbol: 'AAA', sessionDate: '2026-12-30', open: '200', high: '200', low: '200', close: '200', volume: '1', source: 'sip', rawId: 'r', fetchedAt: '2026-12-30T16:00:00.000Z' }]);
  expect(moved((await movers('today', '2026-12-30T17:00:00.000Z'))!.shares)).toEqual(moved(got.shares));
});
test('APP-229: one close alone is nothing to compare', async () => {
  await member('AAA', 1); await closes('AAA', ['100']);
  expect(await moversAsOf(DB, account, 'today', NOW)).toMatchObject({ shares: null, coins: null });
});

test('every share of a sector weighs the same, whatever its price; coins and names without a sector are left out', async () => {
  await member('AAA', 1); await member('BBB', 2); await member('CCC', 3, 'Cloud', { grp: 'global' }); await member('DDD', 4, null); await member('BTC/USD', 5, 'Coins'); await member('EEE', 6);
  await closes('AAA', ['1000', '1100']); await closes('BBB', ['1', '0.98']); await closes('CCC', ['10', '9']); await closes('DDD', ['1', '2']); await closes('BTC/USD', ['1', '2']);
  await closes('EEE', ['5']); // new today: it would pull the line
  expect((await read())!.sectors).toEqual([{ name: 'Cloud', change_bps: -1000, trend: ['100', '90'] }, { name: 'Energy', change_bps: 400, trend: ['100', '104'] }]);
});

test('held comes from the newest snapshot, the call is the latest and the pin is this account\'s', async () => {
  await member('AAA', 1); await member('BBB', 2); await member('BTC/USD', 3, null); await member('OLD', 4, 'Energy', { to: '2026-12-01' });
  for (const s of ['AAA', 'BBB', 'BTC/USD', 'OLD']) await closes(s, ['1', '2']);
  const snapshot = (id: string, at: string, symbols: string[]): Promise<unknown> => DB.prepare("INSERT INTO equity_snapshots (id, account_id, taken_at, reason, value_cents, cash_cents, invested_cents, positions_json, created_at) VALUES (?, ?, ?, 'close', 1, 1, 0, ?, 'x')").bind(`${account}${id}`, account, at, JSON.stringify(symbols.map(symbol => ({ symbol })))).run();
  await snapshot('1', '2026-12-28T21:00:00Z', ['BBB']); await snapshot('2', '2026-12-29T21:00:00Z', ['AAA', 'BTC/USD']);
  const call = (id: string, who: string, action: string, at: string): Promise<unknown> => DB.prepare("INSERT INTO calls (id, run_id, account_id, symbol, action, reason, held, opened, created_at) VALUES (?, ?, ?, 'BBB', ?, 'r', 0, 1, ?)").bind(`${account}${id}`, `${account}${id}`, who, action, at).run();
  await call('1', account, 'buy', '2026-12-28T22:00:00Z'); await call('2', account, 'sell', '2026-12-29T22:00:00Z'); await call('3', 'someone', 'hold', '2026-12-30T01:00:00Z');
  for (const [who, slot, s] of [[account, 1, 'AAA'], ['someone', 1, 'BBB']] as const) await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, ?, ?, 'x')").bind(who, slot, s).run();
  expect((await read())!.names.map(x => [x.symbol, x.sub, x.group, x.held, x.call, x.pinned])).toEqual([
    ['AAA', 'AAA Inc.', 'us', true, null, true], ['BBB', 'BBB Inc.', 'us', false, 'sell', false], ['BTC/USD', 'BTC/USD Inc. · Crypto', 'crypto', true, null, false],
  ]);
});

test('APP-307: a company of another country is in a group of its own, and counts in its sector like any other share', async () => {
  await member('AAA', 1); await member('FFF', 2, 'Energy', { grp: 'global' }); await member('BTC/USD', 3, null);
  await closes('AAA', ['100', '110']); await closes('FFF', ['100', '90']); await closes('BTC/USD', ['1', '2']);
  const got = (await read())!;
  expect(got.names.map(n => [n.symbol, n.group])).toEqual([['AAA', 'us'], ['FFF', 'global'], ['BTC/USD', 'crypto']]);
  expect(got.sectors).toEqual([{ name: 'Energy', change_bps: 0, trend: ['100', '100'] }]);
});

test('a day that is not over has no close', async () => {
  await member('AAA', 1);
  await closes('AAA', ['1', '2']);
  await addBars(DB, [{ symbol: 'AAA', sessionDate: '2026-12-30', open: '9', high: '9', low: '9', close: '9', volume: '1', source: 'iex', rawId: 'r', fetchedAt: '2026-12-30T15:00:00.000Z' }]);
  expect((await read('today', '2026-12-30T15:30:00.000Z'))!.names[0]!.price).toBe('2');
});

test('a list ranked by dollars traded says so, and CoinGecko is not credited for it (ADR-019)', async () => {
  await member('AAA', 1, 'Energy', { version: '2026-12-29-0a1b2c3d-traded' }); await member('BTC/USD', 1, null, { version: '2026-12-29-0a1b2c3d-traded' });
  await closes('AAA', ['1', '2']); await closes('BTC/USD', ['1', '2']);
  expect(await read()).toMatchObject({ ranked_by: 'dollars_traded', credit: null });
});
test('CoinGecko is credited in its own words when coins are listed, and only then', async () => {
  await member('AAA', 1);
  await closes('AAA', ['1', '2']);
  expect((await read())!.credit).toBeNull();
  expect((await moversAsOf(DB, account, 'today', NOW))!.credit).toBeNull();
  await member('BTC/USD', 2, null);
  await closes('BTC/USD', ['1', '2']);
  expect((await read())!.credit).toEqual({ text: 'Powered by CoinGecko API', url: 'https://www.coingecko.com' });
  expect((await moversAsOf(DB, account, 'today', NOW))!.credit).toEqual((await read())!.credit);
  expect((await read())!.ranked_by).toBe('market_value');
});

test('the route gives the screen its shape with live data, and says so while there is none', async () => {
  serveKeys();
  const env = makeEnv({ DATA_SOURCE: 'live' });
  expect((await ask('/api/discover', { env })).status).toBe(503);
  await ensureAccount(env);
  const today = new Date().toISOString().slice(0, 10), days = [3, 2].map(k => new Date(Date.parse(today) - k * 86_400_000).toISOString().slice(0, 10));
  await member('AAA', 1);
  await closes('AAA', ['10', '11'], days);
  const got = Discover.parse(await (await ask('/api/discover?period=today', { env })).json());
  expect(got).toMatchObject({ sample: false, most: 50, period: 'today', movers: ['AAA'], names: [{ symbol: 'AAA', price: '11', change_bps: 1000, priced_on: days[1] }] });
});
