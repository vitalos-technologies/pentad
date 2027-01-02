// DAT-061, APP-303: the prices within the day that the screens draw. Names and prices are invented; the days are of January 2027.
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Asset, Bars, Discover, Lines, Movers } from '@pentad/shared/schemas';
import { lines as may } from '../../../config/intelligence.json';
import type { Env } from '../src/env.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { alpacaSays, ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, MINUTE = 60_000, DAY = 86_400_000, env = makeEnv({ DATA_SOURCE: 'live' });
/** A Tuesday at 13:00 in New York. */
const NOON = '2027-01-12T18:00:00.000Z';
const at = (now: string): void => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(now), shouldAdvanceTime: true }); }; // it goes on: the budget waits by it
const iso = (ms: number): string => new Date(ms).toISOString();
let n = 0;
const member = (symbol: string, grp = symbol.includes('/') ? 'crypto' : 'us', sector: string | null = 'Energy'): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) VALUES (?1, ?2, ?1, ?1, ?3, ?4, ?5, 1, '1', '2026-01-01')").bind(symbol, `v${n}`, symbol.includes('/') ? 'crypto' : 'us_equity', grp, sector).run();
const close = (symbol: string, day: string, price: string): Promise<unknown> => DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, ?2, ?3, ?3, ?3, ?3, '1', ?4, ?5)").bind(symbol, day, price, symbol.includes('/') ? 'alpaca_us' : 'sip', `${iso(Date.parse(day) + DAY).slice(0, 10)}T00:00:01.000Z`).run();
beforeEach(async () => {
  n++; // another list each time: an answer is kept for the list it is of
  serveKeys(); at(NOON);
  await DB.batch(['universe_members', 'bars_daily', 'raw_fetches'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  for (const { key } of (await bindings.RAW.list({ prefix: 'lines/' })).objects) await bindings.RAW.delete(key);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** Alpaca has a bar for every step from `start` to `end`, each one higher by 1, and a newest price for the names in `now`. */
interface Market { price?: (symbol: string, k: number, began: string) => number; now?: Record<string, number>; fails?: boolean; unknown?: string; also?: (symbol: string) => unknown[] }
function market({ price = (_, k) => 100 + k, now = {}, fails = false, unknown, also = () => [] }: Market = {}): { bars: URLSearchParams[]; all: string[] } {
  const bars: URLSearchParams[] = [], all = alpacaSays(url => {
    const { pathname, searchParams: q } = new URL(url), names = q.get('symbols')!.split(',');
    if (pathname.endsWith('/snapshots')) { const of = Object.fromEntries(names.filter(s => s in now).map(s => [s, { latestTrade: { t: iso(Date.now() - 1000), p: now[s], s: 1 } }])); return Response.json(pathname.includes('crypto') ? { snapshots: of } : of); }
    bars.push(q);
    if (fails) return new Response('', { status: 422 });
    if (unknown && names.includes(unknown)) return Response.json({ message: `invalid symbol: ${unknown}` }, { status: 400 });
    const [, count, unit] = /^(\d+)(Min|Hour)$/.exec(q.get('timeframe')!)!, step = Number(count) * (unit === 'Hour' ? 60 : 1) * MINUTE, from = Date.parse(q.get('start')!), to = Date.parse(q.get('end')!);
    return Response.json({ bars: Object.fromEntries(names.map(s => [s, [...Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, k) => { const t = iso(from + k * step), c = price(s, k, t); return { t, o: c - 1, h: c + 1, l: c - 2, c, v: 10 }; }), ...also(s)]])), next_page_token: null });
  });
  return { bars, all };
}
const get = async (path = '/api/lines', e: Env = env): Promise<unknown> => (await ask(path, { env: e })).json();
const lines = async (e: Env = env): Promise<Lines> => Lines.parse(await get('/api/lines', e));
const used = (calls: number, secondsAgo: number, endpoint = 'alpaca.news'): Promise<unknown> => DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT 'u' || key, 'alpaca', ?3, 'h', 200, 1, ?2 FROM json_each(?1)").bind(JSON.stringify(Array(calls).fill(0)), iso(Date.now() - secondsAgo * 1000), endpoint).run();

test('DAT-061: the session so far for every share in one question, and the last 24 hours for every coin in another; nothing newer than the full feed may say', async () => {
  for (const s of ['AAA', 'BBB', 'BTC/USD', 'ETH/USD']) await member(s);
  const { bars } = market(), got = await lines();
  expect(bars.map(q => [q.get('symbols'), q.get('timeframe'), q.get('feed'), q.get('adjustment'), q.get('start'), q.get('end')]).sort()).toEqual([
    ['AAA,BBB', '10Min', 'sip', 'all', '2027-01-12T14:30:00.000Z', '2027-01-12T17:39:59.000Z'], // 16 minutes ago was 17:44: the step that ends at 17:50 is not over
    ['BTC/USD,ETH/USD', '30Min', null, null, '2027-01-11T17:30:00.000Z', '2027-01-12T17:29:59.000Z'],
  ]);
  const { names: shares, ...day } = got.shares!, { names: coins, ...hours } = got.coins!;
  expect(day).toEqual({ day: '2027-01-12', from: '2027-01-12T14:30:00.000Z', to: '2027-01-12T21:00:00.000Z', step: 10 });
  expect([Object.keys(shares), shares.AAA!.length, shares.AAA!.slice(0, 3), shares.AAA!.at(-1)]).toEqual([['AAA', 'BBB'], 20, ['99', '100', '101'], '118']);
  expect(hours).toEqual({ day: null, from: '2027-01-11T17:30:00.000Z', to: '2027-01-12T17:30:00.000Z', step: 30 });
  expect(coins['BTC/USD']).toHaveLength(49);
});
test('DAT-061: the call is counted under a name of its own; its answer is in no table and in no raw file, only in the one that the next answer overwrites', async () => {
  await member('AAA'); await member('BTC/USD');
  const files = async (): Promise<string[]> => (await bindings.RAW.list()).objects.map(o => o.key), before = new Set(await files());
  market(); await lines(); at('2027-01-12T19:00:00Z'); await lines();
  expect((await DB.prepare('SELECT endpoint, status, r2_key AS file, bytes > 0 AS came FROM raw_fetches GROUP BY endpoint ORDER BY endpoint').all()).results).toEqual(['coin', 'stock'].map(kind => ({ endpoint: `alpaca.day_${kind}_bars`, status: 200, file: null, came: 1 })));
  expect([(await files()).filter(f => !before.has(f)), await DB.prepare('SELECT COUNT(*) AS n FROM bars_daily').first('n')]).toEqual([['coins', 'shares'].flatMap(f => [`lines/${f}.json`, `lines/${f}.json.asking`]), 0]);
});
test('DAT-061: one answer is for everybody: it is asked for again after five minutes, and only when another step is over', async () => {
  await member('AAA');
  const { bars } = market(), calls = async (now: string): Promise<number> => { at(now); await lines(); return bars.length; };
  expect([await calls('2027-01-12T18:00:00Z'), await calls('2027-01-12T18:00:30Z'), await calls('2027-01-12T18:05:30Z')]).toEqual([1, 1, 1]); // until 18:06 no other step can be had
  expect([await calls('2027-01-12T18:06:01Z'), await calls('2027-01-12T18:10:00Z'), await calls('2027-01-12T18:16:30Z')]).toEqual([2, 2, 3]);
  // The evening and the weekend after a session have nothing new to ask for.
  expect([await calls('2027-01-15T23:30:00Z'), await calls('2027-01-16T12:00:00Z'), await calls('2027-01-17T20:00:00Z')]).toEqual([4, 4, 4]);
});
test('DAT-061: a call that fails leaves the last line, with the time it goes up to, and is not made again at once; before the first one there is none', async () => {
  await member('AAA');
  const none = market({ fails: true });
  expect([(await lines()).shares, (await lines()).shares, none.bars.length]).toEqual([null, null, 1]);
  serveKeys(); at('2027-01-12T18:10:00Z'); market(); const first = (await lines()).shares!;
  expect(first.names.AAA).toHaveLength(21);
  serveKeys(); at('2027-01-12T19:00:00Z'); const { bars } = market({ fails: true });
  expect([(await lines()).shares, (await lines()).shares, bars.length]).toEqual([first, first, 1]);
});
test('DAT-061: nothing is asked while the evening run has Alpaca to itself, from 20:45 to 23:00 in London and as long as a run has no end; the last line stands', async () => {
  await member('AAA');
  const { bars } = market(), first = (await lines()).shares!, show = async (now: string): Promise<unknown> => { at(now); return [(await lines()).shares!.names.AAA!.length, bars.length]; };
  expect(first.names.AAA).toHaveLength(20);
  expect([await show('2027-01-12T20:45:00Z'), await show('2027-01-12T22:59:59Z')]).toEqual([[20, 1], [20, 1]]);
  const event = (status: string, when: string): Promise<unknown> => DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES (?, 'daily-x-2027-01-12', ?, ?)").bind(`${status}${n}`, status, when).run();
  await event('running', '2027-01-12T21:15:00Z');
  expect(await show('2027-01-12T23:10:00Z')).toEqual([20, 1]);
  await event('complete', '2027-01-12T23:12:00Z');
  expect(await show('2027-01-12T23:20:00Z')).toEqual([40, 2]); // the whole session
});
test('DAT-061: nothing is asked without room in the day or in the minute, nor beyond the lines\u2019 own share; recorded data asks nobody', async () => {
  await member('AAA');
  const { bars } = market(), tried = async (calls: number, secondsAgo: number, endpoint?: string): Promise<unknown> => { await DB.prepare('DELETE FROM raw_fetches').run(); await used(calls, secondsAgo, endpoint); return [(await lines()).shares, bars.length]; };
  expect(await tried(100, 5)).toEqual([null, 0]);
  expect(await tried(50, 5)).toEqual([null, 0]);
  expect(await tried(4500, 3600)).toEqual([null, 0]);
  expect([may.share_bars_per_day + may.coin_bars_per_day, (await lines(makeEnv({ DATA_SOURCE: 'recorded' }))).shares, bars.length]).toEqual([1000, null, 0]);
  expect(await tried(may.share_bars_per_day, 3600, 'alpaca.day_stock_bars')).toEqual([null, 0]);
});
test('DAT-061: another list has its own lines at once, and a file that cannot be read is none', async () => {
  await member('AAA');
  const { bars } = market(), names = async (): Promise<unknown> => [Object.keys((await lines()).shares!.names), bars.length];
  expect([await names(), await names()]).toEqual([[['AAA'], 1], [['AAA'], 1]]);
  n++; await DB.prepare('DELETE FROM universe_members').run(); await member('BBB'); at('2027-01-12T18:00:31Z');
  expect(await names()).toEqual([['BBB'], 2]);
  await bindings.RAW.put('lines/shares.json', '{'); at('2027-01-12T18:01:02Z');
  expect(await names()).toEqual([['BBB'], 3]);
});
test('DAT-061: with the last call of its share the line comes', async () => {
  await member('AAA'); await used(may.share_bars_per_day - 1, 3600, 'alpaca.day_stock_bars');
  expect([market().bars.length, (await lines()).shares!.names.AAA!.length]).toEqual([0, 20]);
});
test('DAT-061: before the first step of a day is over, on a weekend and on a holiday the session before stands whole; a short day ends at 13:00', async () => {
  const { bars } = market(), day = async (now: string): Promise<unknown> => { at(now); n++; await DB.batch(['universe_members', 'raw_fetches'].map(t => DB.prepare(`DELETE FROM ${t}`))); await member('AAA'); const { names, ...of } = (await lines()).shares!; return [of.day, of.to, names.AAA!.length]; };
  expect(await day('2027-01-12T14:55:00Z')).toEqual(['2027-01-11', '2027-01-11T21:00:00.000Z', 40]);
  expect(await day('2027-01-12T14:56:00Z')).toEqual(['2027-01-12', '2027-01-12T21:00:00.000Z', 2]);
  expect(await day('2027-01-18T18:00:00Z')).toEqual(['2027-01-15', '2027-01-15T21:00:00.000Z', 40]); // Martin Luther King Jr. Day
  expect(await day('2027-11-27T12:00:00Z')).toEqual(['2027-11-26', '2027-11-26T18:00:00.000Z', 22]); // the day after Thanksgiving
  expect(await day('2027-07-01T17:00:00Z')).toEqual(['2027-07-01', '2027-07-01T20:00:00.000Z', 20]); // summer time
  expect(bars).toHaveLength(5);
});
test('DAT-061: one name that Alpaca does not know leaves the others their lines; what is not a bar of this time, or no price, is not drawn', async () => {
  for (const s of ['AAA', 'GONE']) await member(s);
  const late = { t: '2027-01-12T17:40:00Z', o: 900, h: 900, l: 900, c: 900, v: 1 };
  const { bars } = market({ unknown: 'GONE', price: (_, k) => (k === 3 ? 0 : 100 + k), also: () => [late, { ...late, t: '2027-01-12T18:30:00Z' }, { ...late, t: '2027-01-11T20:50:00Z' }, 'x'] });
  const { names } = (await lines()).shares!;
  expect([Object.keys(names), bars.map(q => q.get('symbols'))]).toEqual([['AAA'], ['AAA,GONE', 'AAA']]);
  expect([names.AAA!.length, names.AAA!.slice(3, 6), names.AAA!.includes('900')]).toEqual([20, ['102', null, '104'], false]);
});
test('DAT-061: the sample has lines of its own, the same each time, that end at its prices', async () => {
  const demo = makeEnv({ DATA_SOURCE: 'demo' }), got = await lines(demo), discover = Discover.parse(await get('/api/discover', demo));
  expect(await lines(demo)).toEqual(got);
  for (const s of discover.names) expect(Number((got.shares!.names[s.symbol] ?? got.coins!.names[s.symbol])!.at(-1)), s.symbol).toBe(Number(s.price));
});

test('DAT-061: a chart of a day or a week has finer bars of the sessions alone, and a coin\u2019s goes round the clock; longer ranges stay with the days', async () => {
  await member('AAA'); await member('BTC/USD');
  for (const [day, p] of [['2027-01-08', '99'], ['2027-01-11', '100']] as const) { await close('AAA', day, p); await close('BTC/USD', day, p); }
  const { bars } = market(), chart = async (s: string, range: string): Promise<Bars> => Bars.parse(await get(`/api/assets/${encodeURIComponent(s)}/bars?range=${range}`));
  const day = await chart('AAA', '1D');
  expect([day.step, day.session, day.bars.length, day.bars.at(-1)!.at, day.average.every(a => a === null)]).toEqual([5, { from: '2027-01-12T14:30:00.000Z', to: '2027-01-12T21:00:00.000Z' }, 38, '2027-01-12T17:35:00.000Z', true]);
  const week = await chart('AAA', '1W'), clock = week.bars.map(b => b.at.slice(11, 16));
  expect([week.step, week.session, week.bars[0]!.at, week.bars.length, clock.every(t => t >= '14:30' && t < '21:00')]).toEqual([30, null, '2027-01-06T14:30:00.000Z', 4 * 13 + 6, true]);
  const coin = await chart('BTC/USD', '1D'), coinWeek = await chart('BTC/USD', '1W');
  expect([coin.step, coin.bars.length, coinWeek.step, coinWeek.bars.length]).toEqual([15, 96, 120, 84]);
  expect(bars.map(q => q.get('timeframe'))).toEqual(['5Min', '30Min', '15Min', '2Hour']);
  await chart('AAA', '1D'); expect(bars).toHaveLength(4); // one answer for everybody
  const month = await chart('AAA', '1M');
  expect([month.step, month.session, month.bars.map(b => b.close), bars.length]).toEqual([null, null, ['99', '100'], 4]);
});
test('DAT-061: where the finer bars do not come the daily closes stand in, and a name that Pentad does not cover is not asked for', async () => {
  await member('CCC'); await close('CCC', '2027-01-11', '100');
  const { bars } = market({ fails: true }), got = Bars.parse(await get('/api/assets/CCC/bars?range=1D'));
  expect([got.step, got.session, got.bars.map(b => b.close), bars.length]).toEqual([null, null, ['100'], 1]);
  expect((await ask('/api/assets/ZZZ/bars?range=1D', { env })).status).toBe(404);
  expect(bars).toHaveLength(1);
});

const discover = async (period = 'today'): Promise<Discover> => Discover.parse(await get(`/api/discover?period=${period}`));
test('APP-303: Discover shows and ranks by the newest prices, its sectors too, with the time of each; screen 29 stays between two closes', async () => {
  await ensureAccount(env);
  for (const s of ['AAA1', 'BBB1']) await member(s); await member('CCC1', 'global', 'Cloud'); await member('DDD1');
  for (const s of ['AAA1', 'BBB1', 'CCC1', 'DDD1']) { await close(s, '2027-01-08', '80'); await close(s, '2027-01-11', '100'); }
  market({ now: { AAA1: 101, BBB1: 94, CCC1: 103 } });
  const got = await discover(), priced = expect.stringMatching(/^2027-01-12T17:59:59|^2027-01-12T18:00:0/) as string;
  expect(got.names.map(x => [x.symbol, x.group, x.price, x.change_bps, x.priced_on, x.priced_at])).toEqual([
    ['AAA1', 'us', '101', 100, '2027-01-12', priced], ['BBB1', 'us', '94', -600, '2027-01-12', priced], ['CCC1', 'global', '103', 300, '2027-01-12', priced], ['DDD1', 'us', '100', 2500, '2027-01-11', null],
  ]);
  expect([got.movers, got.sectors.map(s => [s.name, s.change_bps]), got.as_of]).toEqual([['BBB1', 'CCC1', 'AAA1'], [['Cloud', 300], ['Energy', -250]], expect.stringMatching(/^2027-01-12T18:00:0/)]); // DDD1 was not traded today, and is not ranked among those that were
  const week = await discover('week');
  expect(week.names[0]).toMatchObject({ trend: ['80', '100', '101'], change_bps: 2625, priced_at: priced });
  expect(Movers.parse(await get('/api/movers')).shares).toMatchObject({ from: '2027-01-08', to: '2027-01-11' });
});
test('APP-303: while fewer than half have been traded today, and after a session that is missing here, the closes stand for all', async () => {
  await ensureAccount(env);
  for (const s of ['AAA2', 'BBB2', 'CCC2']) { await member(s); await close(s, '2027-01-08', '80'); await close(s, '2027-01-11', '100'); }
  market({ now: { AAA2: 101 } });
  expect((await discover()).names.map(x => [x.price, x.priced_at])).toEqual([['100', null], ['100', null], ['100', null]]);
  at('2027-01-13T18:00:00Z'); serveKeys(); market({ now: { AAA2: 101, BBB2: 102, CCC2: 103 } });
  expect((await discover()).names.map(x => x.price)).toEqual(['100', '100', '100']); // the close of the 12th is not there: no move of today can be said
  expect((await discover('week')).names.map(x => x.price)).toEqual(['101', '102', '103']);
});
test('APP-303: a coin\u2019s move of today counts from midnight, whose price stands in its line before the evening has stored it', async () => {
  await ensureAccount(env); await member('XA/USD');
  await close('XA/USD', '2027-01-09', '80'); await close('XA/USD', '2027-01-10', '90');
  market({ now: { 'XA/USD': 110 }, price: (_, __, t) => (t === '2027-01-11T23:30:00.000Z' ? 100 : 70) });
  expect((await discover()).names[0]).toMatchObject({ price: '110', change_bps: 1000, priced_on: '2027-01-12', trend: ['100', '110'] });
});
test('APP-303: without room for a call Discover shows the closes and says that no newer prices come', async () => {
  await ensureAccount(env); await member('AAA3'); await close('AAA3', '2027-01-08', '80'); await close('AAA3', '2027-01-11', '100');
  await used(4700, 3600); const { all } = market({ now: { AAA3: 101 } });
  expect([await discover(), all.length]).toEqual([expect.objectContaining({ no_newer_prices: true, names: [expect.objectContaining({ price: '100' })] }), 0]);
});

test('APP-303: in the evening run\u2019s time Discover makes do with the prices last known, and one name\u2019s own page still asks', async () => {
  await ensureAccount(env); await member('AAA4'); await close('AAA4', '2027-01-08', '80'); await close('AAA4', '2027-01-11', '100');
  at('2027-01-12T20:44:00Z'); serveKeys(); const { all } = market({ now: { AAA4: 101 } });
  const seen = async (): Promise<unknown> => (await discover()).names.map(x => [x.price, x.priced_at !== null]);
  expect([await seen(), all.length]).toEqual([[['101', true]], 1]);
  at('2027-01-12T20:46:00Z'); serveKeys(); const evening = market({ now: { AAA4: 102 } });
  expect([await seen(), evening.all.length]).toEqual([[['101', true]], 0]);
  expect([Asset.parse(await get('/api/assets/AAA4')).price, evening.all.length]).toEqual(['102', 1]);
});
// What an approval, an order by hand, a stop or a notice rests on is asked for at any hour: coins trade all night, and the Owner approves just then.
test('APP-303: the wait for the evening is for what fills a screen alone', () => {
  const files = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }), having = (words: RegExp): string[] => Object.entries(files).filter(([, text]) => words.test(text)).map(([name]) => name.replace('../src/', '')).sort();
  expect(having(/\bmustWait\b/)).toEqual(['intel/run.ts', 'live/dial.ts', 'live/relay.ts', 'live/route.ts', 'news/by-day.ts', 'news/kept.ts', 'routes/lines.ts', 'routes/paper-balance.ts', 'routes/quotes.ts']);
  expect(having(/\bwholeList\b/)).toEqual(['routes/markets.ts', 'routes/quotes.ts']);
  expect(having(/\bnewestOf\b/)).toEqual(['routes/assets.ts', 'routes/markets.ts', 'routes/notices.ts', 'routes/quotes.ts', 'routes/today.ts']);
});

test('DAT-061, DAT-063: no file of the evening run, its agents, its rules or the Intelligence Engine knows of these bars, or of the files that are written over', () => {
  const files = { ...import.meta.glob<string>('../src/{run,pipeline,agents,intel,broker}/**/*.ts', { query: '?raw', import: 'default', eager: true }), ...import.meta.glob<string>('../../../packages/core/src/**/*.ts', { query: '?raw', import: 'default', eager: true }) };
  expect(Object.keys(files).length).toBeGreaterThan(60);
  expect(Object.entries(files).filter(([, text]) => /day_(?:stock|coin)_bars|within-day|routes\/lines|innerBars|\/api\/lines|screen-files|screenFile|['"`]lines\//.test(text)).map(([name]) => name)).toEqual([]);
});
