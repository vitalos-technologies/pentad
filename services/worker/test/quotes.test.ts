// DAT-014: the newest price in the app, and when a close is the better word. Names and prices are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { parseDecimal } from '@pentad/core/decimal';
import { Asset, Bars, Today } from '@pentad/shared/schemas';
import { alpaca as limits } from '../../../config/providers.json';
import { ProviderClient } from '../src/providers/client.ts';
import { newYorkTrades } from '@pentad/shared/new-york';
import { byItself, quoteOf, screensMay } from '../src/routes/quotes.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { alpacaSays, ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, close = { price: '100', changeBps: 50, day: '2026-12-28' };
const quote = (symbol: string, at: string, price = '102'): unknown[] => { const q = quoteOf(symbol, close, { price: parseDecimal(price), at }, []); return [q.price, q.change_bps, q.priced_on, q.priced_at]; };
const last = ['100', 50, '2026-12-28', null];

test('a price of a later day is shown with its time and its move from the close before; without one the close stands', () => {
  expect(quote('AAA', '2026-12-29T15:00:00Z')).toEqual(['102', 200, '2026-12-29', '2026-12-29T15:00:00Z']);
  expect(Object.values(quoteOf('AAA', close, undefined, []))).toEqual(last);
  expect(Object.values(quoteOf('AAA', undefined, undefined, []))).toEqual([null, null, null, null]);
});
test('once the close of its day is stored, a trade after hours is not shown; the day is New York\u2019s for a share and UTC\u2019s for a coin', () => {
  expect(quote('AAA', '2026-12-28T21:30:00Z')).toEqual(last);
  expect(quote('AAA', '2026-12-29T02:00:00Z')).toEqual(last); // still the evening of the 28th in New York
  expect(quote('BTC/USD', '2026-12-29T00:01:00Z')).toEqual(['102', 200, '2026-12-29', '2026-12-29T00:01:00Z']);
});
test('a move is of one day: a weekend may lie between, a session that is missing may not, and nothing is said when there is no close before', () => {
  const from = (day: string, at: string): number | null => quoteOf('AAA', { ...close, day }, { price: parseDecimal('102'), at }, []).change_bps;
  expect([from('2027-01-08', '2027-01-11T15:00:00Z'), from('2027-01-11', '2027-01-12T15:00:00Z')]).toEqual([200, 200]); // Friday to Monday, Monday to Tuesday
  expect([from('2026-12-28', '2026-12-30T15:00:00Z'), from('2027-01-04', '2027-01-08T15:00:00Z'), from('2027-01-07', '2027-01-11T15:00:00Z')]).toEqual([null, null, null]);
  expect(from('2026-12-24', '2026-12-28T15:00:00Z')).toBeNull(); // over Christmas: not told from a missed session, so nothing is said
  expect(quote('BTC/USD', '2026-12-30T15:00:00Z')[1]).toBeNull();
  expect(quoteOf('AAA', undefined, { price: parseDecimal('102'), at: '2026-12-29T15:00:00Z' }, [])).toEqual({ price: '102', change_bps: null, priced_on: '2026-12-29', priced_at: '2026-12-29T15:00:00Z' });
});
test('a holiday of New York may lie between as well, as the exchange has published it; for a coin there is none', () => {
  const from = (symbol: string, day: string, at: string): number | null => quoteOf(symbol, { ...close, day }, { price: parseDecimal('102'), at }, []).change_bps;
  expect(from('AAA', '2026-12-31', '2027-01-04T15:00:00Z')).toBe(200); // New Year's Day and a weekend
  expect(from('AAA', '2027-01-15', '2027-01-19T15:00:00Z')).toBe(200); // a weekend and Martin Luther King Jr. Day
  expect(from('AAA', '2026-12-30', '2027-01-04T15:00:00Z')).toBeNull(); // the 31st was a session, and it is missing
  expect(from('BTC/USD', '2026-12-31', '2027-01-02T15:00:00Z')).toBeNull();
});
test('from the morning of a split until the evening after it, no move is said; one still to come or long past changes nothing', () => {
  const move = (exDate: string, symbol = 'AAA'): number | null => quoteOf('AAA', close, { price: parseDecimal('51'), at: '2026-12-29T15:00:00Z' }, [{ symbol, exDate }]).change_bps;
  expect([move('2026-12-29'), move('2026-12-30'), move('2026-12-28'), move('2026-12-29', 'BBB')]).toEqual([null, -4900, -4900, -4900]);
});

const day = (back: number): string => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
let n = 0, symbol = '';
beforeEach(async () => {
  serveKeys(); symbol = `Q${++n}/USD`; // a new name each time: a price is remembered for a minute
  await DB.batch(['universe_members', 'bars_daily', 'watchlist_items', 'raw_fetches'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, 'v', ?1, 'A coin', 'crypto', 'crypto', 1, '1', '2026-01-01')").bind(symbol).run();
  await DB.batch([[2, '90'], [1, '100']].map(([back, price]) => DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, ?2, ?3, ?3, ?3, ?3, '1', 'alpaca_us', ?4)").bind(symbol, day(back as number), price, `${day((back as number) - 1)}T00:00:01.000Z`)));
});
/** Alpaca answers with this price of a moment ago, or not at all. */
const alpaca = (price: number | null): string[] => alpacaSays(() => (price === null ? new Response('', { status: 403 }) : Response.json({ snapshots: { [symbol]: { latestTrade: { t: new Date(Date.now() - 1000).toISOString(), p: price, s: 1 } } } })));
const env = makeEnv({ DATA_SOURCE: 'live' }), get = async (path: string, e = env): Promise<unknown> => (await ask(path, { env: e })).json();
const used = (calls: number, secondsAgo: number): Promise<unknown> => DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT 'u' || key, 'alpaca', IIF(key % 2, 'alpaca.news', 'alpaca.stock_bars'), 'h', 200, 1, ?2 FROM json_each(?1)").bind(JSON.stringify(Array(calls).fill(0)), new Date(Date.now() - secondsAgo * 1000).toISOString()).run();

test('Asset, the chart and Today show the newest price; opened one after another they ask once', async () => {
  const asked = alpaca(110), account = await ensureAccount(env);
  await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, 1, ?, 'x')").bind(account, symbol).run();
  const want = { price: '110', change_bps: 1000, priced_on: day(0), priced_at: expect.any(String) as string };
  expect(Asset.parse(await get(`/api/assets/${encodeURIComponent(symbol)}`))).toMatchObject(want);
  const bars = Bars.parse(await get(`/api/assets/${encodeURIComponent(symbol)}/bars`));
  expect(bars).toMatchObject(want);
  expect(bars.bars.at(-1)!.close).toBe('100'); // the chart is of days that are over
  expect(Today.parse(await get('/api/today')).watchlist).toMatchObject([{ symbol, ...want }]);
  expect(asked).toHaveLength(1);
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM raw_fetches WHERE provider = 'alpaca'").first('n')).toBe(1); // counted by the budgeter
});
test('when Alpaca gives no price the last close is shown as one; on recorded data nobody is asked', async () => {
  const want = { price: '100', change_bps: 1111, priced_on: day(1), priced_at: null }, asked = alpaca(null);
  expect(Asset.parse(await get(`/api/assets/${encodeURIComponent(symbol)}`))).toMatchObject(want);
  expect(asked).toHaveLength(1);
  expect(Asset.parse(await get(`/api/assets/${encodeURIComponent(symbol)}`, makeEnv({ DATA_SOURCE: 'recorded' })))).toMatchObject(want);
  expect(asked).toHaveLength(1);
});
test('with the screens\u2019 share of Alpaca\u2019s day or a third of its minute used, by any call, the screens show the close and ask nothing; the evening run still gets its prices', async () => {
  const asked = alpaca(110), show = async (): Promise<Asset> => Asset.parse(await get(`/api/assets/${encodeURIComponent(symbol)}`)), screen = async (): Promise<unknown> => (await show()).price;
  const morning = Math.floor((Date.now() % 86_400_000) / 2000); // earlier today, whenever this runs
  await used(Math.ceil(screensMay(Date.now())) + 5, morning);
  expect([await show(), asked.length]).toEqual([expect.objectContaining({ price: '100', no_newer_prices: true }), 0]);
  const evening = new ProviderClient(env, { transport: async () => Response.json({ snapshots: {} }) });
  expect((await evening.get('alpaca.coin_snapshots', { symbols: symbol })).ok).toBe(true);
  await DB.prepare('DELETE FROM raw_fetches').run(); await used(limits.per_minute / 3, 5);
  expect([await screen(), asked.length]).toEqual(['100', 0]);
  await DB.prepare("DELETE FROM raw_fetches WHERE id = 'u0'").run();
  expect([await screen(), asked.length]).toEqual(['110', 1]);
});
test('what the app reads by itself asks for a coin every five minutes, and what the Owner does for one of this minute', async () => {
  const asked = alpaca(110), path = `/api/assets/${encodeURIComponent(symbol)}`, read = async (seen: string): Promise<number> => { await ask(path, { env, headers: { 'pentad-visible': seen } }); return asked.length; };
  const real = Date.now(), at = (minutes: number): unknown => vi.spyOn(Date, 'now').mockReturnValue(real + minutes * 60_000);
  try {
    expect(await read('1')).toBe(1);
    at(2); expect(await read('0')).toBe(1);
    expect(await read('1')).toBe(2);
    at(6.5); expect(await read('0')).toBe(2);
    at(7.5); expect(await read('0')).toBe(3);
  } finally { vi.restoreAllMocks(); }
});
test('New York trades from 09:30 to 16:00 on a weekday, in summer and in winter', () => {
  const at = (iso: string): boolean => newYorkTrades(Date.parse(iso));
  expect(['2026-12-30T14:29:59Z', '2026-12-30T14:30:00Z', '2026-12-30T20:59:59Z', '2026-12-30T21:00:00Z', '2027-01-02T16:00:00Z', '2027-01-03T16:00:00Z'].map(at)).toEqual([false, true, true, false, false, false]);
  expect(['2026-07-01T13:29:00Z', '2026-07-01T13:30:00Z', '2026-07-01T19:59:00Z', '2026-07-01T20:00:00Z'].map(at)).toEqual([false, true, true, false]);
  // New York changes its clock two weeks before London does, and a week after it.
  expect(['2027-03-15T13:29:00Z', '2027-03-15T13:30:00Z', '2027-03-15T20:00:00Z', '2027-11-01T13:30:00Z'].map(at)).toEqual([false, true, false, true]);
  // A holiday, and a day that ends at 13:00 there.
  expect(['2027-01-01T16:00:00Z', '2027-11-26T14:30:00Z', '2027-11-26T17:59:00Z', '2027-11-26T18:00:00Z'].map(at)).toEqual([false, true, true, false]);
});
test('APP-018: by themselves shares are asked for by the minute from the opening to the close, once after it, and not again before the next opening', () => {
  const again = (now: string, read: string): boolean => Date.parse(now) - Date.parse(read) >= byItself(Date.parse(now))('AAA');
  expect([['2027-01-05T14:30:10Z', '2027-01-05T14:29:50Z'], ['2027-01-05T14:31:00Z', '2027-01-05T14:30:00Z']].map(([now, read]) => again(now!, read!))).toEqual([false, true]);
  // Read before the close of Tuesday: once more. Read after it: kept over the night, and Friday's over the weekend.
  expect([['2027-01-05T21:00:10Z', '2027-01-05T20:59:40Z'], ['2027-01-05T21:00:40Z', '2027-01-05T21:00:10Z'], ['2027-01-06T14:29:00Z', '2027-01-05T21:00:10Z'], ['2027-01-11T14:29:00Z', '2027-01-08T21:00:10Z'], ['2027-01-11T14:30:00Z', '2027-01-08T21:00:10Z']]
    .map(([now, read]) => again(now!, read!))).toEqual([true, false, false, false, true]);
  // The short day after Thanksgiving, and the holiday before it.
  expect([['2027-11-26T18:00:10Z', '2027-11-26T17:59:40Z'], ['2027-11-25T17:00:00Z', '2027-11-24T21:00:10Z']].map(([now, read]) => again(now!, read!))).toEqual([true, false]);
});

/**
 * A whole day at Alpaca, minute by minute, with shares and coins held and alerts on both (docs/60): what the stops, the alerts and the evening run
 * ask, and beside them the screens, up to what they may. `greedy`: pages that open without end from midnight on.
 */
function day24(date: string, runAt: string, greedy: boolean): { others: number; missed: number; total: number; stale: number } {
  let used = 0, others = 0, missed = 0, stale = 0;
  for (let m = 0; m < 1440; m++) {
    const now = Date.parse(`${date}T00:00:00Z`) + m * 60_000, trades = newYorkTrades(now), hhmm = new Date(now).toISOString().slice(11, 16);
    const need = 1 + (trades ? 1 : 0) + (m % 72 === 0 ? 1 : 0) + (m % 5 === 0 ? 1 + (trades ? 1 : 0) : 0) + (hhmm === runAt ? 60 : 0) + (m === 300 ? 1 : 0); // at last the calendar, once New York's day has begun
    for (let k = 0; k < need; k++) { others++; if (used < limits.per_day) used++; else missed++; }
    const page = (trades ? 1 : 0) + (m % 5 === 0 ? 1 : 0), wants = greedy ? limits.per_minute / 3 : page;
    for (let k = 0; k < wants; k++) if (used < screensMay(now)) used++; else if (!greedy) stale++;
  }
  return { others, missed, total: used, stale };
}
test.each([['2026-12-30', '21:15'], ['2026-07-01', '20:15'], ['2027-01-02', '21:15']])('on %s a page left open all day always gets its prices, and pages without end never take a call from the stops', (date, runAt) => {
  const usual = day24(date, runAt, false), worst = day24(date, runAt, true);
  expect([usual.missed, usual.stale, worst.missed]).toEqual([0, 0, 0]);
  if (date !== '2027-01-02') expect([usual.others, usual.total]).toEqual([1851 + 366 + 60, 2955]); // the table in docs/60; a Saturday has less
  expect(worst.others).toBeLessThan(2400);
  expect(worst.total).toBeLessThanOrEqual(limits.per_day);
});
test('the screens\u2019 share grows with the day, from 1,500 to 4,800', () => {
  expect(['00:00', '12:00', '23:00', '23:59'].map(t => screensMay(Date.parse(`2026-12-30T${t}:00Z`)))).toEqual([1500, 3250, expect.closeTo(4800, -2), 4800]);
});
test('nobody is asked about a name Pentad does not cover', async () => {
  const asked = alpaca(110);
  for (const path of ['/api/assets/NOPE', '/api/assets/NOPE/bars']) expect((await ask(path, { env })).status).toBe(404);
  expect(asked).toEqual([]);
});
test('Asset, the chart and Today know of a listed split', async () => {
  alpaca(50); const account = await ensureAccount(env);
  await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, 1, ?, 'x')").bind(account, symbol).run();
  await DB.prepare("INSERT INTO listed_splits (id, symbol, kind, ex_date, new_rate, old_rate, fetched_at) VALUES (?1, ?1, 'forward_split', ?2, '2', '1', ?3)").bind(symbol, day(0), `${day(1)}T21:30:00.000Z`).run();
  const want = { price: '50', change_bps: null, priced_on: day(0) };
  for (const path of ['', '/bars']) expect(await get(`/api/assets/${encodeURIComponent(symbol)}${path}`)).toMatchObject(want);
  expect(Today.parse(await get('/api/today')).watchlist).toMatchObject([{ symbol, ...want }]);
});
