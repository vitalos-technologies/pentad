// DAT-014: the newest price in the app, and when a close is the better word. Names and prices are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { parseDecimal } from '@pentad/core/decimal';
import { Asset, Bars, Today } from '@pentad/shared/schemas';
import { alpaca as limits } from '../../../config/providers.json';
import { ProviderClient } from '../src/providers/client.ts';
import { quoteOf } from '../src/routes/quotes.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { alpacaSays, ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, close = { price: '100', changeBps: 50, day: '2026-12-28' };
const quote = (symbol: string, at: string, price = '102'): unknown[] => { const q = quoteOf(symbol, close, { price: parseDecimal(price), at }); return [q.price, q.change_bps, q.priced_on, q.priced_at]; };
const last = ['100', 50, '2026-12-28', null];

test('a price of a later day is shown with its time and its move from the close before; without one the close stands', () => {
  expect(quote('AAA', '2026-12-29T15:00:00Z')).toEqual(['102', 200, '2026-12-29', '2026-12-29T15:00:00Z']);
  expect(Object.values(quoteOf('AAA', close, undefined))).toEqual(last);
  expect(Object.values(quoteOf('AAA', undefined, undefined))).toEqual([null, null, null, null]);
});
test('once the close of its day is stored, a trade after hours is not shown; the day is New York\u2019s for a share and UTC\u2019s for a coin', () => {
  expect(quote('AAA', '2026-12-28T21:30:00Z')).toEqual(last);
  expect(quote('AAA', '2026-12-29T02:00:00Z')).toEqual(last); // still the evening of the 28th in New York
  expect(quote('BTC/USD', '2026-12-29T00:01:00Z')).toEqual(['102', 200, '2026-12-29', '2026-12-29T00:01:00Z']);
});
test('no move of a day is said when the close before is too old for one, or there is none', () => {
  expect(quote('AAA', '2027-01-01T15:00:00Z')[1]).toBe(200); // four days: a long weekend
  expect(quote('AAA', '2027-01-02T15:00:00Z')[1]).toBeNull();
  expect(quote('BTC/USD', '2026-12-30T15:00:00Z')[1]).toBeNull();
  expect(quoteOf('AAA', undefined, { price: parseDecimal('102'), at: '2026-12-29T15:00:00Z' })).toEqual({ price: '102', change_bps: null, priced_on: '2026-12-29', priced_at: '2026-12-29T15:00:00Z' });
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
test('with half of Alpaca\u2019s day or a third of its minute used, by any call, the screens show the close and ask nothing; the evening run still gets its prices', async () => {
  const asked = alpaca(110), screen = async (): Promise<unknown> => Asset.parse(await get(`/api/assets/${encodeURIComponent(symbol)}`)).price;
  const morning = Math.floor((Date.now() % 86_400_000) / 2000); // earlier today, whenever this runs
  await used(limits.per_day / 2, morning);
  expect([await screen(), asked.length]).toEqual(['100', 0]);
  const evening = new ProviderClient(env, { transport: async () => Response.json({ snapshots: {} }) });
  expect((await evening.get('alpaca.coin_snapshots', { symbols: symbol })).ok).toBe(true);
  await DB.prepare('DELETE FROM raw_fetches').run(); await used(limits.per_minute / 3, 5);
  expect([await screen(), asked.length]).toEqual(['100', 0]);
  await DB.prepare("DELETE FROM raw_fetches WHERE id = 'u0'").run();
  expect([await screen(), asked.length]).toEqual(['110', 1]);
});
test('nobody is asked about a name Pentad does not cover', async () => {
  const asked = alpaca(110);
  for (const path of ['/api/assets/NOPE', '/api/assets/NOPE/bars']) expect((await ask(path, { env })).status).toBe(404);
  expect(asked).toEqual([]);
});
