// ARC-001 to 004, ENG-070, DAT-004, DAT-005, DAT-011 to 013, DAT-021, DAT-022: the evening run on fakes, from the clock to the last row.
import { NO_NEWS_COUNTED } from '../src/agents/research.ts';
import { researchSteps } from '../src/agents/steps.ts';
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import type { Env } from '../src/env.ts';
import type { Provider, Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { eventNumbers, mergeStories, pricesReadyAt, sweepToday } from '../src/run/collect.ts';
import { addFilingRead } from '../src/storage/company.ts';
import { candidatesStep } from '../src/pipeline/candidates.ts';
import type { Run } from '../src/pipeline/run.ts';
import { dailyRun, ranAs, type DailyDeps, type Steps } from '../src/run/daily.ts';
import { unexplainedMoves } from '../src/run/moves.ts';
import { london, mayRunFor, nextRunIsDue, runDate } from '../src/run/schedule.ts';
import { onSchedule, startDaily } from '../src/run/workflow.ts';
import { turn } from '../src/intel/run.ts';
import { secJob } from '../src/intel/sec.ts';
import { fromNewYork } from '../src/providers/zones.ts';
import { addBars, barsAsOf } from '../src/storage/bars.ts';
import { listedEventsAsOf } from '../src/storage/events.ts';
import type { Sealed } from '../src/storage/manifest.ts';
import { newsAsOf } from '../src/storage/news.ts';
import { NEWS_NOT_READ, OLDER_NEWS_NOT_READ } from '@pentad/core/events';
import trading from '../../../config/trading.json';
import { tradingRules } from '@pentad/core/rules';
import { newsNotRead, newsStops } from '../src/pipeline/newsbrake.ts';
import { markOlder } from '../src/run/record.ts';
import { splitsAsOf } from '../src/storage/splits.ts';
import { sec } from '../../../config/providers.json';
import { makeEnv, noSeals } from './helpers.ts';

const DB = bindings.DB;
/** Journal rows cannot be removed, so each test runs under an account of its own. */
let account = 0;
/** A test that runs out of time goes on by itself. It starts no step and no evening once the next test has begun, and that one waits for the step under way. */
const underWay = new Set<Promise<unknown>>();
const tracked = async <T>(work: Promise<T>): Promise<T> => { underWay.add(work); try { return await work; } finally { underWay.delete(work); } };
const TABLES = ['universe_members', 'raw_fetches', 'bars_daily', 'news_items', 'news_symbols', 'sec_filings', 'company_facts', 'earnings_events', 'analyst_recs', 'economic_events', 'coin_stats', 'accounts', 'notifications', 'listed_splits', 'listed_events', 'list_reads', 'watchlist_items', 'price_alerts'];
beforeEach(async () => {
  account++;
  await Promise.allSettled(underWay);
  await noSeals(DB);
  await DB.batch(TABLES.map(t => DB.prepare(`DELETE FROM ${t}`)));
  await DB.prepare('INSERT INTO accounts (id, owner_email, created_at) VALUES (?, ?, ?)').bind(`acc${account}`, 'owner@example.invalid', '2026-01-01T00:00:00.000Z').run();
  const member = (symbol: string, cls: string): D1PreparedStatement => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?, 'v1', ?, ?, ?, ?, 1, '1', '2026-01-01')").bind(`m-${symbol}`, symbol, `${symbol} Inc`, cls, cls === 'crypto' ? 'crypto' : 'us');
  await DB.batch([member('AAA', 'us_equity'), member('BBB', 'us_equity'), member('BTC/USD', 'crypto')]);
});

// ---- a small market: 60 sessions, a close for each day, and whatever a test changes ----
const DAY = 86_400_000;
const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const days = (from: string, to: string): string[] => { const all = []; for (let ms = Date.parse(from); ms <= Date.parse(to); ms += DAY) all.push(day(ms)); return all; };
const isSession = (d: string): boolean => ![0, 6].includes(new Date(d).getUTCDay()) && d !== '2026-12-25';
type Over = Partial<Record<Endpoint, FakeAnswer>>;
interface World { from?: string; closeAt?: string;  price?: (symbol: string, d: string) => number; closed?: string[]; over?: Over; has?: (symbol: string, d: string, feed: string | null, now: number) => boolean; /** The provider answers no request for such bars. */ down?: (coins: boolean, now: number) => boolean }

/** A company's list as it nearly always is: it files at home, and there is nothing of ours in it. */
const NOTHING_NEW = { form: ['10-K/A'] };
const world = ({ from: first = '2026-10-01', closeAt = '16:00', price = () => 100, closed = [], over = {}, has = () => true, down = () => false }: World, now: () => number): Over => {
  const bars = (coins: boolean): FakeAnswer => url => {
    if (down(coins, now())) return new Response('', { status: 503 });
    const q = url.searchParams;
    const [from, to] = [q.get('start')!.slice(0, 10), q.get('end')!.slice(0, 10)];
    const listed = days(from < first ? first : from, to).filter(d => coins || (isSession(d) && !closed.includes(d)));
    return Response.json({ next_page_token: null, bars: Object.fromEntries(q.get('symbols')!.split(',').map(s => [s, listed.filter(d => has(s, d, q.get('feed'), now())).map(d => { const c = price(s, d); return { t: coins ? `${d}T00:00:00Z` : fromNewYork(d, '00:00'), o: c, h: c, l: c, c, v: 1 }; })])) });
  };
  return {
    'alpaca.calendar': url => Response.json(days(first, url.searchParams.get('end')!).filter(d => isSession(d) && !closed.includes(d)).map(date => ({ date, open: '09:30', close: date === url.searchParams.get('end') ? closeAt : '16:00' }))),
    'alpaca.stock_bars': bars(false), 'alpaca.coin_bars': bars(true),
    'alpaca.corporate_actions': () => Response.json({ corporate_actions: {}, next_page_token: null }),
    'alpaca.news': () => Response.json({ news: [], next_page_token: null }),
    'finnhub.company_news': () => Response.json([]), 'finnhub.earnings_calendar': () => Response.json({ earningsCalendar: [] }), 'finnhub.earnings': () => Response.json([]), 'finnhub.recommendations': () => Response.json([]),
    'fred.release_dates': url => Response.json({ release_dates: [{ release_id: Number(url.searchParams.get('release_id')), date: new Date(now() + 10 * DAY).toISOString().slice(0, 10) }] }),
    'coingecko.markets': () => Response.json([{ symbol: 'btc', market_cap: 9e11, circulating_supply: 1 }]),
    'sec.tickers': () => Response.json({ 0: { cik_str: 1, ticker: 'AAA' }, 1: { cik_str: 2, ticker: 'BBB' } }),
    'sec.submissions': () => Response.json({ filings: { recent: NOTHING_NEW } }), 'sec.concept': () => new Response('', { status: 404 }),
    ...over,
  };
};

interface Ran { status: string; names: string[]; slept: string[]; asked: { url: URL; at: number }[]; run: Run | null; jobs: Record<string, { ok: number; dropped: number; note: string | null }>; events: string[] }
const evening = async (londonDate: string, w: World = {}, more: Partial<DailyDeps> & { startAt?: string; /** Nothing is switched off here unless a test says so. */ off?: ReadonlySet<Provider>; wrap?: (s: Steps) => Steps } = {}): Promise<Ran> => {
  let now = Date.parse(more.startAt ?? `${londonDate}T21:15:00Z`);
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const names: string[] = [], slept: string[] = [], asked: Ran['asked'] = [];
  const fake = fakeProviders(world(w, () => now));
  const kept = new Map<string, unknown>(), mine = account;
  const inTime = (): void => { if (mine !== account) throw new Error('this test is over'); };
  let steps: Steps = {
    do: async (name, work) => { inTime(); expect(kept.has(name), `two steps are called ${name}`).toBe(false); names.push(name); const got = structuredClone(await tracked(work())); expect(JSON.stringify(got ?? null).length).toBeLessThan(500_000); kept.set(name, got); now += 1000; return got; },
    // As Cloudflare does: a sleep that is not ahead is an error.
    sleep: async (name, ms) => { if (!(ms > 0)) throw new Error("You can't sleep until a time in the past"); now += ms; slept.push(`${name} ${new Date(now).toISOString()}`); },
  };
  if (more.wrap) steps = more.wrap(steps);
  let run: Run | null = null;
  const { runId, status } = await dailyRun({ env: makeEnv(), londonDate, positions: async () => [], options: { clock, off: more.off ?? new Set(), random: () => 0, transport: r => { asked.push({ url: new URL(r.url), at: now }); return fake(r); } }, ...more, steps, thinking: more.thinking ?? [{ name: 'technicals', work: async r => { run = r; return { items: 1, dropped: 0, costMicroUsd: 7, note: null }; } }] });
  const rows = (await DB.prepare('SELECT step, ok, dropped, note FROM job_runs WHERE run_id = ? ORDER BY rowid').bind(runId).all<{ step: string; ok: number; dropped: number; note: string | null }>()).results;
  const events = (await DB.prepare('SELECT status FROM run_events WHERE run_id = ? ORDER BY rowid').bind(runId).all<{ status: string }>()).results.map(e => e.status);
  inTime(); // nor another evening
  return { status, names, slept, asked, run, events, jobs: Object.fromEntries(rows.map(({ step, ...r }) => [step, r])) };
};
const closes = async (symbol: string, from: string, to: string): Promise<string[]> => (await barsAsOf(DB, [symbol], from, to, '2027-12-31T00:00:00Z')).map(b => `${b.sessionDate} ${b.close}`);

test('a first evening: everything is fetched, every step has its row, and the run is complete', async () => {
  const got = await evening('2026-12-28');
  expect([got.status, got.events]).toEqual(['complete', ['running', 'complete']]);
  expect(Object.values(got.jobs).every(j => j.ok === 1)).toBe(true);
  for (const step of ['calendar', 'prices 1', 'price changes', 'coin days', 'history of shares 1', 'history of coins 1', 'gaps in shares', 'news', 'backup news 1', 'company ids', 'filings 1', 'events', 'release dates', 'coin prices', 'technicals']) expect(got.jobs, step).toHaveProperty([step]);
  expect(await DB.prepare('SELECT us_session_date, universe_version, account_id FROM runs WHERE id = ?').bind(`daily-acc${account}-2026-12-28`).first()).toEqual({ us_session_date: '2026-12-28', universe_version: 'v1', account_id: `acc${account}` });
  expect(got.run).toMatchObject({ londonDate: '2026-12-28', usSession: '2026-12-28', coinSession: '2026-12-27', universeVersion: 'v1' });
  expect((await closes('AAA', '2026-10-01', '2026-12-28')).length).toBe(days('2026-10-01', '2026-12-28').filter(isSession).length);
});

/** Everything the sheets of an evening are made from, without the ids that hold an account's or a fetch's own. The first evening of all also reads older news, which another test may have had: so its own times don't count. */
const SHEETS_READ = ['bars_daily', 'news_items', 'news_symbols', 'sec_filings', 'company_facts', 'earnings_events', 'analyst_recs', 'economic_events', 'coin_stats', 'listed_events'];
const played: unknown[] = [];
test.each(['without', 'after'])('INT-004: an evening %s a day on which the engine looked through the companies\' own lists asks the same and stores the same', async way => {
  const list = { form: ['8-K', '10-Q'], accessionNumber: ['0000000001-26-000019', '0000000001-26-000010'], filingDate: ['2026-12-29', '2026-10-30'], acceptanceDateTime: ['2026-12-29T12:05:00.000Z', '2026-10-30T12:00:00.000Z'], reportDate: ['', '2026-09-30'], primaryDocument: ['a.htm', 'b.htm'], primaryDocDescription: ['', ''], items: ['2.02,9.01', ''] };
  const over: Over = { 'sec.submissions': () => Response.json({ filings: { recent: list } }), 'sec.recent': () => Response.json({ filings: { recent: list } }) };
  await evening('2026-12-28', { over });
  let looks = 0;
  for (const t of way === 'after' ? ['12:07', '12:22', '16:07'] : []) {
    let now = Date.parse(`2026-12-29T${t}:00Z`);
    const { done } = await turn({ env: makeEnv(), jobs: [secJob], clock: { now: () => now, sleep: async ms => { now += ms; } }, steps: { do: async (_, work) => work(), sleep: async () => {} }, transport: r => { looks++; return fakeProviders(over)(r); } });
    expect(done).toBeGreaterThan(0);
  }
  expect(looks > 0).toBe(way === 'after');
  const got = await evening('2026-12-29', { over }), rows = await Promise.all(SHEETS_READ.map(async t => (await DB.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()).results.map(r => ({ ...r, id: null, raw_id: null, fetched_at: String(r.fetched_at) < '2026-12-29' ? 'the evening before' : r.fetched_at }))));
  expect([got.status, rows[3]!.length > 0]).toEqual(['complete', true]);
  played.push({ asked: got.asked.map(a => `${a.at} ${a.url.href}`), slept: got.slept, rows });
  if (played.length === 2) expect(played[1]).toEqual(played[0]);
});

test('the point in time comes after the last fetch, and nothing is fetched after it', async () => {
  const got = await evening('2026-12-28');
  expect(Date.parse(got.run!.asOf)).toBeGreaterThan(Math.max(...got.asked.map(a => a.at)));
  const last = await DB.prepare('SELECT MAX(fetched_at) AS at FROM bars_daily').first<string>('at');
  expect(got.run!.asOf >= last!).toBe(true);
  expect(got.asked.at(-1)!.url.pathname).toBe('/v1beta3/crypto/us/bars'); // the coins' prices, as fresh as they can be
});

test('prices are asked for only once the closing price can be in the delayed feed', async () => {
  const got = await evening('2026-12-28');
  expect(Date.parse(got.slept[0]!.split(' ').at(-1)!) - Date.parse('2026-12-28T21:20:00.000Z')).toBeLessThan(5000);
  expect(got.slept[0]).toMatch(/^wait for the close 2026-12-28T21:20:0/);
  const first = got.asked.find(a => a.url.pathname === '/v2/stocks/bars')!;
  expect(Date.parse(first.url.searchParams.get('end')!)).toBeGreaterThan(Date.parse('2026-12-28T21:00:00Z'));
  expect(first.at - Date.parse(first.url.searchParams.get('end')!)).toBeGreaterThanOrEqual(15 * 60_000);
  expect(pricesReadyAt('2026-12-24T18:00:00.000Z')).toBe('2026-12-24T18:20:00.000Z');
});

test.each<[string, string, World]>([
  ['on a half day', '2026-12-24', { closeAt: '13:00' }],
  ['in March, when New York has changed its clocks and London has not', '2026-03-10', { from: '2026-01-05' }],
])('%s the close is long past: the run does not wait and goes on', async (_, day, w) => {
  const got = await evening(day, w);
  expect([got.status, got.slept]).toEqual(['complete', []]);
  expect(await closes('AAA', day, day)).toEqual([`${day} 100`]);
});

test('a run started the morning after does not wait either', async () => {
  const got = await evening('2026-12-28', {}, { startAt: '2026-12-29T09:00:00Z' });
  expect([got.status, got.slept]).toEqual(['complete', []]);
});

test('a sleep that throws ends the run as failed, with a row, and never as running', async () => {
  const got = await evening('2026-12-28', {}, { wrap: s => ({ ...s, sleep: async () => { throw new RangeError('secret detail'); } }) });
  expect([got.status, got.events]).toEqual(['failed', ['running', 'failed']]);
  expect(got.jobs.run).toMatchObject({ ok: 0, note: 'broke off (RangeError)' });
});

test('a run that cannot even start says so', async () => {
  await DB.prepare('DELETE FROM accounts').run();
  let now = Date.parse('2026-12-28T21:15:00Z');
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const env = makeEnv({ OWNER_EMAIL: '' });
  expect(await dailyRun({ env, steps: { do: (_, work) => work(), sleep: async () => undefined }, londonDate: '2026-12-28', options: { clock, transport: fakeProviders() } })).toEqual({ runId: 'daily-none-2026-12-28', status: 'failed' });
  expect(await DB.prepare("SELECT ok, note FROM job_runs WHERE run_id = 'daily-none-2026-12-28'").first()).toEqual({ ok: 0, note: 'could not start: is OWNER_EMAIL set?' });
});

test("today's bar is late for one name: it is asked for again for 20 minutes, then taken from the other feed", async () => {
  const late: World = { has: (s, d, feed) => !(s === 'BBB' && d === '2026-12-28' && feed === 'sip') };
  const got = await evening('2026-12-28', late);
  expect(got.names.filter(n => /^prices /.test(n))).toEqual(['prices 1', 'prices 2', 'prices 3', 'prices 4', 'prices 5', 'prices from one exchange']);
  const today = async (symbol: string, d: string): Promise<(string | undefined)[]> => (await barsAsOf(DB, [symbol], d, d, '2027-01-01T00:00:00Z')).map(b => b.source);
  expect([await today('AAA', '2026-12-28'), await today('BBB', '2026-12-28')]).toEqual([['sip'], ['iex']]);
  expect(got.asked.filter(a => a.url.searchParams.get('feed') === 'iex').map(a => a.url.searchParams.get('symbols'))).toEqual(['BBB']);
  expect(Date.parse(got.slept.at(-1)!.split(' ').at(-1)!) - Date.parse('2026-12-28T21:20:00Z')).toBeGreaterThanOrEqual(20 * 60_000);
  // The end and the look by name say the same of it: there, and no whole evening.
  expect([got.status, got.jobs['price check']]).toEqual(['degraded', { ok: 0, dropped: 1, note: 'a price from one exchange only: BBB' }]);
  // The consolidated bar takes its place the evening after, and that is not taken for a changed past.
  const next = await evening('2026-12-29');
  expect(next.names.some(n => n.startsWith('history'))).toBe(false);
  expect(await today('BBB', '2026-12-28')).toEqual(['sip']);
});

// ---- a share that is halted for days ----
const tries = (got: Ran): string[] => got.names.filter(n => /^prices \d/.test(n));
const halted = (symbol: string, ...gone: string[]): World => ({ has: (s, d) => !(s === symbol && gone.includes(d)) });
test('a share halted for days gets five tries the first evening and two the next, and neither evening is whole', async () => {
  await evening('2026-12-28');
  const first = await evening('2026-12-29', halted('BBB', '2026-12-29'));
  const next = await evening('2026-12-30', halted('BBB', '2026-12-29', '2026-12-30'));
  expect([tries(first).length, tries(next)]).toEqual([5, ['prices 1', 'prices 2']]);
  expect(next.asked.filter(a => a.url.searchParams.get('feed') === 'iex')).toHaveLength(1);
  expect([first.status, next.status]).toEqual(['degraded', 'degraded']);
  expect([next.jobs['prices 2'], next.jobs['price check']!.note]).toEqual([{ ok: 0, dropped: 1, note: 'no bar for 2026-12-30: BBB' }, 'no price of the day: BBB']);
  // It trades again: its price is there at the first try, and the evening is whole.
  const back = await evening('2026-12-31', halted('BBB', '2026-12-29', '2026-12-30'));
  expect([tries(back), back.jobs['price check']!.ok]).toEqual([['prices 1'], 1]);
});
test('a second share whose bar is only late keeps all the tries, for both', async () => {
  await evening('2026-12-28');
  await evening('2026-12-29', halted('BBB', '2026-12-29'));
  const got = await evening('2026-12-30', { has: (s, d, _, now) => !(s === 'BBB' && d >= '2026-12-29') && !(s === 'AAA' && d === '2026-12-30' && now < Date.parse('2026-12-30T21:34:00Z')) });
  expect([tries(got).length, await closes('AAA', '2026-12-30', '2026-12-30')]).toEqual([4, ['2026-12-30 100']]);
});
test('a price that was missed the evening before for a fault of the provider makes no share a halted one', async () => {
  await evening('2026-12-28');
  await evening('2026-12-29', halted('BBB', '2026-12-29')); // not there yesterday, and there today, with today's own late
  const got = await evening('2026-12-30', { has: (s, d, _, now) => !(s === 'BBB' && d === '2026-12-30' && now < Date.parse('2026-12-30T21:34:00Z')) });
  expect([tries(got).length, got.status]).toEqual([4, 'complete']);
});
test('an answer that is not whole does not call a share halted', async () => {
  await evening('2026-12-28');
  await evening('2026-12-29', halted('BBB', '2026-12-29'));
  const usual = world(halted('BBB', '2026-12-29', '2026-12-30'), () => Date.parse('2026-12-30T21:30:00Z'))['alpaca.stock_bars'] as (url: URL) => Response;
  const got = await evening('2026-12-30', { over: { 'alpaca.stock_bars': async (url: URL) => (url.searchParams.has('page_token') ? new Response('', { status: 503 }) : Response.json({ ...await usual(url).json<object>(), next_page_token: 'more' })) } });
  expect(tries(got)).toHaveLength(5);
});
test('one exchange\'s price that is stored already: no step misses it, and the look at the end alone makes the evening no whole one', async () => {
  await evening('2026-12-28');
  await DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES ('BBB', '2026-12-29', '100', '100', '100', '100', '1', 'iex', '2026-12-29T21:19:00.000Z')").run();
  const got = await evening('2026-12-29', halted('BBB', '2026-12-29'));
  expect([tries(got), got.jobs['prices 1']!.ok, got.jobs['price check']!.note]).toEqual([['prices 1'], 1, 'a price from one exchange only: BBB']);
  expect([got.status, (await endOf('2026-12-29')).note]).toEqual(['degraded', 'not whole: price check (BBB)']);
});

test('a bar that comes on the second try ends the waiting', async () => {
  const got = await evening('2026-12-28', { has: (s, d, _, now) => !(s === 'BBB' && d === '2026-12-28' && now < Date.parse('2026-12-28T21:24:00Z')) });
  expect(got.names.filter(n => /^prices /.test(n))).toEqual(['prices 1', 'prices 2']);
  expect(got.status).toBe('complete');
});

test('the next evening adds one day and fetches no history again', async () => {
  await evening('2026-12-28');
  const before = await DB.prepare('SELECT COUNT(*) AS n FROM bars_daily').first<number>('n');
  const got = await evening('2026-12-29');
  expect(got.names.filter(n => n.startsWith('history'))).toEqual([]);
  // Two shares' new day, the coin's running one, and its day that has ended since: the same figures, but now they are a close. And the fund's.
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM bars_daily').first<number>('n') as number - before!).toBe(5);
});

test('SPY has its prices for the weekly comparison and is no name of Pentad\u2019s: not researched, not counted, and its fault is no fault of the evening', async () => {
  const good = await evening('2026-12-28', {}, { thinking: [review] });
  expect([good.status, good.jobs['comparison prices']]).toEqual(['complete', { ok: 1, dropped: 0, note: null }]);
  expect(await closes('SPY', '2026-10-01', '2026-12-28')).toEqual(await closes('AAA', '2026-10-01', '2026-12-28'));
  expect((await told())[0]).toEqual(expect.arrayContaining(['Research complete', 'All 3 assets reviewed']));
  expect(good.asked.filter(a => !['/v2/stocks/bars', '/v1/corporate-actions'].includes(a.url.pathname) && a.url.href.includes('SPY'))).toEqual([]); // no news, no filing, no profile
  const without = await evening('2026-12-29', { has: s => s !== 'SPY' }, { thinking: [review] });
  expect([without.status, without.jobs['comparison prices']]).toEqual(['complete', { ok: 0, dropped: 1, note: 'no bar for 2026-12-29: SPY' }]);
  expect(await closes('AAA', '2026-12-29', '2026-12-29')).toHaveLength(1);
  // When it is back, the day it missed comes with the next.
  await evening('2026-12-30', {}, { thinking: [review] });
  expect(await closes('SPY', '2026-12-29', '2026-12-30')).toHaveLength(2);
});
test('the days of economic releases are for the Calendar alone: without them the evening is complete', async () => {
  const got = await evening('2026-12-28', { over: { 'fred.release_dates': () => new Response('', { status: 500 }) } });
  expect([got.status, got.jobs['release dates']]).toEqual(['complete', { ok: 0, dropped: expect.any(Number) as number, note: 'no day ahead for: us_cpi, us_jobs, us_gdp, us_pce' }]);
});
test('SPY\u2019s own dividend brings its whole history again; on a closed day it is not asked for', async () => {
  await evening('2026-12-28');
  await evening('2026-12-29', { price: s => (s === 'SPY' ? 99 : 100) });
  expect(new Set((await closes('SPY', '2026-10-01', '2026-12-29')).map(c => c.split(' ')[1]))).toEqual(new Set(['99']));
  expect((await evening('2026-12-30', { closed: ['2026-12-30'] })).names).not.toContain('comparison prices');
});

test('SPY\u2019s own listed change brings its history again too, when no price of the last days shows it', async () => {
  await evening('2026-12-28');
  const listed: Over = { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { cash_dividends: [{ symbol: 'SPY', ex_date: '2026-12-29', process_date: '2027-01-14' }] }, next_page_token: null }) };
  await evening('2026-12-29', { over: listed, price: (s, d) => (s === 'SPY' && d < '2026-12-01' ? 99 : 100) });
  expect(await closes('SPY', '2026-11-30', '2026-11-30')).toEqual(['2026-11-30 99']);
});

test('a split: the past closes differ, so the whole history is fetched and old and new prices never stand side by side', async () => {
  await evening('2026-12-28');
  const split: World = { price: s => (s === 'AAA' ? 50 : 100) };
  const got = await evening('2026-12-29', split);
  expect(got.names.filter(n => n.startsWith('history'))).toEqual(['history of shares 1']);
  expect(new Set((await closes('AAA', '2026-10-01', '2026-12-29')).map(c => c.split(' ')[1]))).toEqual(new Set(['50']));
  expect((await barsAsOf(DB, ['AAA'], '2026-10-01', '2026-12-28', '2026-12-29T00:00:00Z')).every(b => b.close === '100')).toBe(true); // as it was then
});

test('a split whose history cannot be fetched: nothing new is stored for that name, and the next evening puts it right', async () => {
  await evening('2026-12-28');
  const price = (s: string): number => (s === 'AAA' ? 50 : 100);
  const good = world({ price }, () => 0)['alpaca.stock_bars']!;
  const got = await evening('2026-12-29', { price, over: { 'alpaca.stock_bars': url => (url.searchParams.get('start')! < '2026-12-01' ? new Response('', { status: 500 }) : good(url)) } });
  expect(got.status).toBe('degraded');
  expect((await closes('AAA', '2026-12-28', '2026-12-29'))).toEqual(['2026-12-28 100']);
  expect((await closes('BBB', '2026-12-29', '2026-12-29'))).toEqual(['2026-12-29 100']);
  await evening('2026-12-30', { price });
  expect(new Set((await closes('AAA', '2026-10-01', '2026-12-30')).map(c => c.split(' ')[1]))).toEqual(new Set(['50']));
});

const splitOf = (symbol: string, exDate: string): Over => ({ 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { forward_splits: [{ symbol, ex_date: exDate, process_date: exDate, new_rate: 2, old_rate: 1 }] }, next_page_token: null }) });
test('a split the provider has not put into its past prices yet: no price that evening, never a false one, and right the evening after', async () => {
  await evening('2026-12-28');
  const early = await evening('2026-12-29', { over: splitOf('AAA', '2026-12-29'), price: (s, d) => (s === 'AAA' && d >= '2026-12-29' ? 50 : 100) });
  expect(early.status).toBe('degraded');
  expect(early.jobs['history of shares 1']!.note).toBe('split not in the past prices yet, so no price tonight: AAA');
  expect(await closes('AAA', '2026-12-28', '2026-12-29')).toEqual(['2026-12-28 100']);
  expect(await closes('BBB', '2026-12-29', '2026-12-29')).toEqual(['2026-12-29 100']);
  const next = await evening('2026-12-30', { over: splitOf('AAA', '2026-12-29'), price: s => (s === 'AAA' ? 50 : 100) });
  expect(next.status).toBe('complete');
  expect(new Set((await closes('AAA', '2026-10-01', '2026-12-30')).map(c => c.split(' ')[1]))).toEqual(new Set(['50']));
});

// ---- a run keeps to the settings it was started with ----
const LIVE = { DATA_SOURCE: 'live', BROKER: 'fake', TRADING_MODE: 'paper', BUILD: 'one', AI_MODEL_RESEARCH: 'claude-haiku-5-5', AI_MODEL_MANAGER: 'claude-sonnet-5-6' } as const;
const written = async (runId: string): Promise<number[]> => Promise.all(['verdicts', 'agent_calls', 'calls', 'proposals'].map(async t => (await DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE run_id = ?`).bind(runId).first<number>('n'))!));
/** A Workflow that is taken up again: what is done is kept, and every run of the code begins at the top. It dies at the step `until`. */
const workflow = () => {
  const kept = new Map<string, unknown>(), done: string[] = [];
  let now = Date.parse('2026-12-29T21:15:00Z');
  const take = async (env: Env, until: string | null, more: Partial<DailyDeps> = {}): Promise<{ runId: string; status: string } | 'died'> => {
    let die = (): void => undefined;
    const died = new Promise<'died'>(r => { die = () => { r('died'); }; });
    const steps: Steps = {
      do: async <T>(name: string, work: (attempt?: number) => Promise<T>): Promise<T> => {
        if (kept.has(name)) return kept.get(name) as T;
        if (name === until) { die(); return new Promise<T>(() => undefined); }
        const got = await tracked(work()); kept.set(name, structuredClone(got)); done.push(name); return got;
      },
      sleep: async (name, ms) => { if (!kept.has(name)) { kept.set(name, null); now += ms; } },
    };
    const asked = fakeProviders(world({}, () => now));
    return Promise.race([died, dailyRun({ env, steps, londonDate: '2026-12-29', positions: async () => [], thinking: researchSteps(env), options: { clock: { now: () => now, sleep: async ms => { now += ms; } }, off: new Set(), random: () => 0, transport: asked }, ...more })]);
  };
  return { take, done };
};

test.each<[string, Partial<Env>]>([
  ['sample data', { DATA_SOURCE: 'demo' }], ['another broker', { BROKER: 'alpaca' }], ['another mode', { TRADING_MODE: 'live' }], ['another version', { BUILD: 'two' }],
  ['another research model', { AI_MODEL_RESEARCH: 'other' }], ['another model for the manager', { AI_MODEL_MANAGER: 'other' }],
])('taken up again with %s: it ends as failed, no model is asked and nothing is decided', async (_, over) => {
  const runId = `daily-acc${account}-2026-12-29`, w = workflow();
  expect(await w.take(makeEnv(LIVE), 'research 1')).toBe('died');
  const before = w.done.length;
  expect(await w.take(makeEnv({ ...LIVE, ...over }), null)).toEqual({ runId, status: 'failed' });
  expect(w.done.slice(before)).toEqual(['broke off', 'tell of what was proposed']);
  expect(await written(runId)).toEqual([0, 0, 0, 0]);
  expect(await endOf('2026-12-29')).toEqual({ note: 'Pentad was changed while it ran', body: 'It stopped: Pentad was changed while it ran.' });
  expect(await DB.prepare("SELECT ok, note FROM job_runs WHERE run_id = ? AND step = 'run'").bind(runId).first()).toEqual({ ok: 0, note: 'Pentad was changed while it ran' });
});
test('taken up again with the same settings it goes on where it was, and the research is written', async () => {
  const w = workflow(), env = (): Env => makeEnv({ ...LIVE, APP_ENV: 'preview', DATA_SOURCE: 'recorded' });
  expect(await w.take(env(), 'research 1')).toBe('died');
  expect(w.done.filter(n => n === 'calendar')).toHaveLength(1);
  const got = await w.take(env(), null);
  expect([got === 'died' ? got : got.status, w.done.filter(n => n === 'calendar')]).toEqual(['complete', ['calendar']]);
  expect((await written(`daily-acc${account}-2026-12-29`))[0]).toBeGreaterThan(0);
});
test('changed between two steps without a break, or before the first: the next step is not done', async () => {
  const env = makeEnv(LIVE), asked: string[] = [], seals: string[] = [];
  const thinking = ['one', 'two'].map(name => ({ name, work: async () => { asked.push(name); env.DATA_SOURCE = 'demo'; return { items: 0, dropped: 0, costMicroUsd: 0, note: null }; } }));
  const seal = async (day: string): Promise<Sealed> => { seals.push(day); return { state: 'sealed', rows: 1 }; };
  expect(await workflow().take(env, null, { thinking, seal })).toMatchObject({ status: 'failed' });
  expect([asked, seals]).toEqual([['one'], ['2026-12-29']]); // the day is sealed all the same
  account++;
  await DB.prepare('DELETE FROM accounts').run();
  await DB.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES (?, 'owner@example.invalid', '2026-01-01T00:00:00.000Z')").bind(`acc${account}`).run();
  const w = workflow();
  expect(await w.take(makeEnv(), null, { thinking, startedWith: ranAs(makeEnv(LIVE)) })).toMatchObject({ status: 'failed' });
  expect([w.done, asked]).toEqual([['settings', 'day', 'start', 'broke off', 'tell of what was proposed'], ['one']]);
});
test('stopped when its proposals are already stored: the Owner hears that it stopped, and of the proposals, once', async () => {
  const env = makeEnv(LIVE), me = `acc${account}`, runId = `daily-${me}-2026-12-29`, at = '2026-12-29T21:40:00Z';
  const publish = async () => {
    await DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, weight_bps, qty, order_type, limit_price, reference_price, initial_status, mode, created_at) VALUES (?1, ?2, ?3, 'c', 'AAA', 'buy', 400, '1', 'limit', '1', '1', 'awaiting_approval', 'paper', ?4)").bind(`p-${me}`, runId, me, at).run();
    env.BUILD = 'two';
    return { items: 1, dropped: 0, costMicroUsd: 0, note: null };
  };
  expect(await workflow().take(env, null, { thinking: [{ name: 'publish', work: publish }] })).toEqual({ runId, status: 'failed' });
  const { results } = await DB.prepare('SELECT title, body FROM notifications WHERE account_id = ? ORDER BY rowid').bind(me).all<{ title: string; body: string }>();
  expect(results.filter(n => n.body.startsWith('It stopped'))).toHaveLength(1);
  expect(results.filter(n => n.title === 'Proposal ready')).toEqual([{ title: 'Proposal ready', body: 'Buy AAA · 4% of portfolio' }]);
});
test.each([['once: the next try tells', 1, 1], ['for good: the run has its end all the same, and the day is sealed', 99, 0]] as const)('the line breaks while it tells of them, %s', async (_, breaks, told) => {
  const me = `acc${account}`, runId = `daily-${me}-2026-12-29`, at = '2026-12-29T21:40:00Z', seal = async (): Promise<Sealed> => { sealed++; return { state: 'sealed', rows: 1 }; };
  let broken = 0, sealed = 0;
  const db = new Proxy(DB, { get: (t, k) => { const own: unknown = Reflect.get(t, k); return typeof own !== 'function' ? own : (...a: unknown[]): unknown => { if (k === 'prepare' && /FROM proposals p JOIN v_proposal_status s .* WHERE p.run_id/.test(String(a[0])) && broken < breaks) { broken++; throw new Error('the line broke'); } return Reflect.apply(own, t, a); }; } });
  const env = makeEnv({ ...LIVE, DB: db });
  // As a Workflow does: each step has three tries.
  const steps: Steps = { sleep: async () => undefined, do: async <T>(_name: string, work: (attempt?: number) => Promise<T>): Promise<T> => { for (let k = 1; ; k++) try { return await work(k); } catch (error) { if (k === 3) throw error; } } };
  const publish = async () => {
    await DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, weight_bps, qty, order_type, limit_price, reference_price, initial_status, mode, created_at) VALUES (?1, ?2, ?3, 'c', 'AAA', 'buy', 400, '1', 'limit', '1', '1', 'awaiting_approval', 'paper', ?4)").bind(`p-${me}`, runId, me, at).run();
    env.BUILD = 'two';
    return { items: 1, dropped: 0, costMicroUsd: 0, note: null };
  };
  expect(await workflow().take(env, null, { steps, seal, thinking: [{ name: 'publish', work: publish }] })).toEqual({ runId, status: 'failed' });
  const { results } = await DB.prepare('SELECT title, body FROM notifications WHERE account_id = ? ORDER BY rowid').bind(me).all<{ title: string; body: string }>();
  expect([results.filter(n => n.body.startsWith('It stopped')).length, results.filter(n => n.title === 'Proposal ready').length, sealed]).toEqual([1, told, 1]);
});
test.each([
  ['skipped meanwhile', 'skipped', '2026-12-29T21:40:00Z'], ['expired meanwhile', 'expired', '2026-12-29T21:40:00Z'], ['of the evening before, not marked yet', null, '2026-12-28T21:40:00Z'],
] as const)('stopped when its proposals are stored, and one is no longer up to the Owner (%s): only the one that waits is told as ready', async (_, became, made) => {
  const env = makeEnv(LIVE), me = `acc${account}`, runId = `daily-${me}-2026-12-29`, at = '2026-12-29T21:40:00Z';
  const publish = async () => {
    const add = (id: string, symbol: string, status: string, when: string) => DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, weight_bps, qty, order_type, limit_price, reference_price, initial_status, mode, created_at) VALUES (?1, ?2, ?3, 'c', ?4, 'buy', 400, '1', 'limit', '1', '1', ?5, 'paper', ?6)").bind(`${id}-${me}`, runId, me, symbol, status, when).run();
    await add('p', 'AAA', 'awaiting_approval', made); await add('q', 'BBB', 'awaiting_approval', at); await add('r', 'CCC', 'blocked', made);
    if (became) await DB.prepare('INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?1, ?2, ?3, ?4)').bind(`e-${me}`, `p-${me}`, became, at).run();
    env.BUILD = 'two';
    return { items: 3, dropped: 0, costMicroUsd: 0, note: null };
  };
  expect(await workflow().take(env, null, { thinking: [{ name: 'publish', work: publish }] })).toEqual({ runId, status: 'failed' });
  const { results } = await DB.prepare("SELECT title, symbol FROM notifications WHERE account_id = ? AND category = 'trades' ORDER BY rowid").bind(me).all();
  expect(results).toEqual([{ title: 'Proposal ready', symbol: 'BBB' }, { title: 'CCC proposal blocked', symbol: 'CCC' }]);
});
test('a change after its end changes nothing of how it ended, and the day is sealed', async () => {
  const seal = async (): Promise<Sealed> => ({ state: 'sealed', rows: 1 }), w = workflow(), runId = `daily-acc${account}-2026-12-29`;
  expect(await w.take(makeEnv(LIVE), 'journal', { thinking: [], seal })).toBe('died');
  expect(await w.take(makeEnv(), null, { thinking: [], seal })).toEqual({ runId, status: 'complete' });
  expect([(await endOf('2026-12-29')).note, w.done.at(-1)]).toEqual([null, 'journal']);
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM job_runs WHERE run_id = ? AND ok = 0').bind(runId).first('n')).toBe(0);
});

// ---- a try that fails and a later one (./tries.test.ts reads the same from the rows) ----
const silent = (coins: boolean, until: string, w: World = {}): World => ({ ...w, down: (c, now) => c === coins && now < Date.parse(until) });
const endOf = async (d: string): Promise<{ note: string | null; body: string }> => (await DB.prepare("SELECT e.note, n.body FROM run_events e JOIN notifications n ON n.dedupe_key = 'run:' || e.run_id WHERE e.run_id = ? AND e.status <> 'running'").bind(`daily-acc${account}-${d}`).first<{ note: string | null; body: string }>())!;

test('the first try for prices fails and the second gets them all: a whole evening, with the failed try on record', async () => {
  await evening('2026-12-28');
  const got = await evening('2026-12-29', silent(false, '2026-12-29T21:24:00Z')), { note, body } = await endOf('2026-12-29');
  expect(got.names.filter(n => /^prices /.test(n))).toEqual(['prices 1', 'prices 2']);
  expect([got.jobs['prices 1']!.ok, got.jobs['prices 1: dropped']!.ok, got.jobs['prices 2']!.ok, got.jobs['price check']!.ok]).toEqual([0, 0, 1, 1]);
  expect([got.status, note]).toEqual(['complete', null]);
  expect(body).not.toContain('Not whole');
});
test('the same when the first try broke off as a step', async () => {
  await evening('2026-12-28');
  const got = await evening('2026-12-29', {}, { wrap: s => ({ ...s, do: (name, work) => (name === 'prices 1' ? Promise.reject(new Error('x')) : s.do(name, work)) }) });
  expect([got.status, got.jobs['prices 1']!.ok, got.jobs['prices 2']!.ok]).toEqual(['complete', 0, 1]);
});
test('a failed try and a name that has no price to the end: everything stays a fault', async () => {
  await evening('2026-12-28');
  const got = await evening('2026-12-29', silent(false, '2026-12-29T21:24:00Z', { has: (s, d) => !(s === 'BBB' && d === '2026-12-29') })), { note, body } = await endOf('2026-12-29');
  expect([got.status, got.jobs['price check']]).toEqual(['degraded', { ok: 0, dropped: 1, note: 'no price of the day: BBB' }]);
  expect(note).toMatch(/^not whole: prices 1, prices 5, prices from one exchange/);
  expect(body).toContain('Not whole: prices');
});
test('only the coins\' prices do not come: a fault, and the bar stored while that day was running is no price of the day', async () => {
  await evening('2026-12-28');
  expect(await closes('BTC/USD', '2026-12-28', '2026-12-28')).toHaveLength(1); // of the running day
  const got = await evening('2026-12-29', silent(true, '2026-12-30T00:00:00Z'));
  expect([got.status, got.jobs['price check']]).toEqual(['degraded', { ok: 0, dropped: 1, note: 'no price of the day: BTC/USD' }]);
});
test('a coin whose day the provider answers without: the bar of the running day, stored the evening before, does not stand in for it', async () => {
  await evening('2026-12-28');
  const got = await evening('2026-12-29', { has: (s, d) => !(s === 'BTC/USD' && d === '2026-12-28') });
  expect([got.status, got.jobs['coin days'], got.jobs['price check']]).toEqual(['degraded', { ok: 0, dropped: 1, note: 'no bar for 2026-12-28: BTC/USD' }, { ok: 0, dropped: 1, note: 'no price of the day: BTC/USD' }]);
});
test('a share whose day never comes: a bar of that day stored before the close does not stand in for it', async () => {
  await evening('2026-12-28');
  await DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES ('BBB', '2026-12-29', '100', '100', '100', '100', '1', 'sip', '2026-12-29T18:00:00.000Z')").run();
  const got = await evening('2026-12-29', { has: (s, d) => !(s === 'BBB' && d === '2026-12-29') });
  expect([got.status, got.jobs['prices 5']!.note, got.jobs['price check']!.note]).toEqual(['degraded', 'no bar for 2026-12-29: BBB', 'no price of the day: BBB']);
});
test('a price that every step took for there and that is not stored: the look by name has the last word', async () => {
  await evening('2026-12-28');
  const got = await evening('2026-12-29', changedPast(() => [])), { note, body } = await endOf('2026-12-29');
  expect([got.jobs['prices 1']!.ok, got.jobs['history of shares 1'], got.jobs['price check']!.note]).toEqual([1, { ok: 1, dropped: 1, note: 'no history: BBB' }, 'no price of the day: BBB']);
  expect([got.status, note]).toEqual(['degraded', 'not whole: price check (BBB)']);
  expect(body).toContain("Not whole: the day's price of BBB");
});
/** BBB's past has changed, so its history is asked for, and `left` says what that answer leaves out. */
const changedPast = (left: (bars: { t: string }[]) => object[]): World => {
  const all: World = { price: s => (s === 'BBB' ? 90 : 100) }, usual = world(all, () => Date.parse('2026-12-29T21:30:00Z'))['alpaca.stock_bars'] as (url: URL) => Response;
  return { ...all, over: { 'alpaca.stock_bars': async (url: URL) => {
    const body = await usual(url).json<{ bars: Record<string, { t: string }[]> }>();
    return Response.json(url.searchParams.get('start')! < '2026-11' ? { ...body, bars: { ...body.bars, BBB: left(body.bars.BBB!) } } : body);
  } } };
};
test('the same when its history comes without the day alone, and after a first try that failed: that try is a fault again', async () => {
  await evening('2026-12-28');
  const w = changedPast(bars => bars.filter(b => !b.t.startsWith('2026-12-29')));
  const got = await evening('2026-12-29', w, { wrap: s => ({ ...s, do: (name, work) => (name === 'prices 1' ? Promise.reject(new Error('x')) : s.do(name, work)) }) });
  expect([got.jobs['prices 1']!.ok, got.jobs['prices 2']!.ok, got.jobs['price check']!.note]).toEqual([0, 1, 'no price of the day: BBB']);
  expect([got.status, (await endOf('2026-12-29')).note]).toEqual(['degraded', 'not whole: prices 1']);
});
test('a price that was not believed at the first try and is another at the second: still a fault', async () => {
  await evening('2026-12-28');
  let at = 0;
  const got = await evening('2026-12-29', { price: (s, d) => (s === 'AAA' && d === '2026-12-29' && at < Date.parse('2026-12-29T21:24:00Z') ? 50 : 100), has: (s, d, _, now) => { at = now; return !(s === 'BBB' && d === '2026-12-29' && now < Date.parse('2026-12-29T21:24:00Z')); } });
  expect([got.names.filter(n => /^prices /.test(n)), got.jobs['prices 2']!.ok, got.jobs['price check']!.ok]).toEqual([['prices 1', 'prices 2'], 1, 1]);
  expect([got.status, (await endOf('2026-12-29')).note]).toEqual(['degraded', expect.stringMatching(/not whole: prices 1/)]);
});
test('a last try that was cut off after it had every price of the day: still a fault', async () => {
  await evening('2026-12-28');
  const usual = world({}, () => Date.parse('2026-12-29T21:30:00Z'))['alpaca.stock_bars'] as (url: URL) => Response;
  const got = await evening('2026-12-29', { over: { 'alpaca.stock_bars': async (url: URL) => (url.searchParams.has('page_token') ? new Response('', { status: 503 }) : Response.json({ ...await usual(url).json<object>(), next_page_token: url.searchParams.get('symbols')!.includes('AAA') ? 'more' : null })) } });
  expect([got.names.filter(n => /^prices /.test(n)), got.jobs['price check']!.ok, got.status]).toEqual([['prices 1'], 1, 'degraded']);
});
test('a halted share is told as it was before: by its tries, and not once more by the look at the end', async () => {
  await evening('2026-12-28');
  await evening('2026-12-29', { has: (s, d) => !(s === 'BBB' && d === '2026-12-29') });
  expect((await endOf('2026-12-29')).note).toMatch(/^not whole: prices 5, prices from one exchange;/);
});

test('a share that halves with no listed reason has no price that evening; the evening after, a real crash is stored as it was', async () => {
  await evening('2026-12-28');
  const crash = (s: string, d: string): number => (s === 'AAA' && d >= '2026-12-29' ? 50 : s === 'BTC/USD' && d >= '2026-12-28' ? 40 : 100);
  const got = await evening('2026-12-29', { price: crash });
  expect(got.status).toBe('degraded');
  expect(got.jobs['prices 1']).toMatchObject({ ok: 0, note: 'moved by more than a quarter in a day and no listed split explains it, so no price tonight: AAA (-50%)' });
  expect(got.asked.some(a => a.url.searchParams.get('feed') === 'iex')).toBe(false);
  expect(await closes('AAA', '2026-12-28', '2026-12-29')).toEqual(['2026-12-28 100']);
  expect(await closes('BTC/USD', '2026-12-28', '2026-12-28')).toEqual(['2026-12-28 40']); // a coin can do that
  const told = async (): Promise<unknown[]> => (await DB.prepare("SELECT title, body, link FROM notifications WHERE kind = 'big_move' AND account_id = ?").bind(`acc${account}`).all()).results;
  expect(await told()).toEqual([{ title: 'AAA has no price tonight', body: 'AAA moved 50% in a day and no listed split explains it. It has no price tonight.', link: '/asset/AAA' }]);
  expect(await DB.prepare("SELECT note FROM run_events WHERE run_id = ? AND status = 'degraded'").bind(`daily-acc${account}-2026-12-29`).first('note')).toMatch(/^no price after a big move: AAA \(-50%\); not whole: prices 1/);
  const seen = async (r: Ran): Promise<unknown[]> => [...await unexplainedMoves(DB, ['AAA', 'BBB', 'BTC/USD'], r.run!.usSession!, r.run!.asOf)];
  expect(await seen(got)).toEqual([]); // that evening the price is not stored, so there is nothing to sell on
  const after = await evening('2026-12-30', { price: crash });
  expect(after.status).toBe('complete');
  expect(await seen(after)).toEqual([['AAA', { symbol: 'AAA', day: '2026-12-29', pct: -50 }]]);
  expect(await told()).toHaveLength(1);
  expect(await closes('AAA', '2026-12-28', '2026-12-30')).toEqual(['2026-12-28 100', '2026-12-29 50', '2026-12-30 50']);
});

test('a split put right late: the move is gone from the stored prices, and with it the warning', async () => {
  await evening('2026-12-28');
  await evening('2026-12-29', { price: (s, d) => (s === 'AAA' && d >= '2026-12-29' ? 50 : 100) });
  const after = await evening('2026-12-30', { price: s => (s === 'AAA' ? 50 : 100) });
  expect((await unexplainedMoves(DB, ['AAA'], '2026-12-30', after.run!.asOf)).size).toBe(0);
});

test('one exchange alone cannot bring in such a price either, nor can a history fetched on that day', async () => {
  await evening('2026-12-28');
  const price = (s: string, d: string): number => (d >= '2026-12-29' && s !== 'BTC/USD' ? 50 : 100);
  const dividend: Over = { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { cash_dividends: [{ symbol: 'BBB', ex_date: '2026-12-29', process_date: '2027-01-14' }] }, next_page_token: null }) };
  const got = await evening('2026-12-29', { price, over: dividend, has: (s, d, feed) => !(s === 'AAA' && d === '2026-12-29' && feed === 'sip') });
  expect(got.asked.some(a => a.url.searchParams.get('feed') === 'iex')).toBe(true);
  expect([await closes('AAA', '2026-12-29', '2026-12-29'), await closes('BBB', '2026-12-29', '2026-12-29')]).toEqual([[], []]);
  expect(got.jobs['history of shares 1']!.note).toMatch(/moved by more than a quarter.*BBB/);
});

test('a history that came only in part is not stored, and one exchange gives no price to a name whose history failed', async () => {
  await evening('2026-12-28');
  const price = (s: string): number => (s === 'AAA' ? 50 : 100);
  let at = 0;
  const w: World = { price, over: { ...splitOf('AAA', '2026-12-29'), 'alpaca.stock_bars': url => {
    const q = url.searchParams;
    if (q.get('page_token')) return new Response('', { status: 400 });
    // The long history breaks off after its first page. Today's bar never comes from the consolidated feed.
    return Promise.resolve(good(url)).then(async r => { const j: { bars: Record<string, { t: string }[]>; next_page_token: string | null } = await r.json(); if (q.get('start')! < '2026-12-01') j.next_page_token = 'more'; return Response.json(j); });
  } }, has: (s, d, feed) => !(s === 'AAA' && d === '2026-12-29' && feed === 'sip') };
  const good = world({ price, has: w.has! }, () => at)['alpaca.stock_bars']!;
  at = 1;
  const got = await evening('2026-12-29', w);
  expect(got.status).toBe('degraded');
  expect(got.jobs['history of shares 1']).toMatchObject({ ok: 0 });
  expect(new Set((await closes('AAA', '2026-10-01', '2026-12-29')).map(c => c.split(' ')[1]))).toEqual(new Set(['100']));
  expect(got.asked.filter(a => a.url.searchParams.get('feed') === 'iex')).toEqual([]);
});

test('a calendar with a bad day in it is not believed', async () => {
  const got = await evening('2026-12-28', { over: { 'alpaca.calendar': () => Response.json([{ date: '2026-12-24', open: '09:30', close: '16:00' }, { date: '2026-12-28', open: '09:30', close: 'late' }]) } });
  expect(got.jobs.calendar).toMatchObject({ ok: 0 });
  expect([got.status, got.run!.usSession]).toEqual(['degraded', null]);
});

test('a dividend on its ex-date fetches the history again, once', async () => {
  await evening('2026-12-28');
  const dividend: World = { over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { cash_dividends: [{ symbol: 'BBB', ex_date: '2026-12-29', process_date: '2027-01-14' }] }, next_page_token: null }) } };
  expect((await evening('2026-12-29', dividend)).names).toContain('history of shares 1');
  expect((await evening('2026-12-30', dividend)).names).not.toContain('history of shares 1');
});

test('a symbol change fetches the history again, whole, although no price of the last days shows it (DAT-013)', async () => {
  await evening('2026-12-28');
  const renamed: World = { price: (s, d) => (s === 'AAA' && d < '2026-12-01' ? 99 : 100), over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { name_changes: [{ old_symbol: 'OLD', new_symbol: 'AAA', process_date: '2026-12-29' }] }, next_page_token: null }) } };
  expect((await evening('2026-12-29', renamed)).names.filter(n => n.startsWith('history'))).toEqual(['history of shares 1']);
  expect(await closes('AAA', '2026-11-30', '2026-11-30')).toEqual(['2026-11-30 99']);
});

const noneOf = (name: string): World['has'] => (s, d) => s !== name || d < '2026-12-29';
test.each<[string, object, string]>([
  ['called something else', { name_changes: [{ id: 'n', old_symbol: 'BBB', new_symbol: 'BBBX', process_date: '2026-12-29' }] }, 'BBB is called BBBX now'],
  ['taken over', { cash_mergers: [{ id: 'm', acquiree_symbol: 'BBB', effective_date: '2026-12-29', process_date: '2026-12-29', rate: 5 }] }, 'BBB was taken over'],
])('a share that is %s has no price, and the Owner is told why, once', async (_, list, title) => {
  await evening('2026-12-28');
  const w: World = { has: noneOf('BBB')!, over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: list, next_page_token: null }) } };
  const got = await evening('2026-12-29', w);
  const words = async (): Promise<unknown[]> => (await DB.prepare("SELECT title, link FROM notifications WHERE kind = 'name_gone' AND account_id = ?").bind(`acc${account}`).all()).results;
  expect([got.status, await words()]).toEqual(['degraded', [{ title, link: '/agents' }]]);
  expect(await DB.prepare("SELECT note FROM run_events WHERE run_id = ? AND status = 'degraded'").bind(`daily-acc${account}-2026-12-29`).first('note')).toContain(title);
  await evening('2026-12-30', w);
  expect(await words()).toHaveLength(1);
});
test.each<[string, object]>([
  ['a name change that keeps the symbol', { name_changes: [{ id: 'n', old_symbol: 'BBB', new_symbol: 'BBB', process_date: '2026-12-22' }] }],
  ['a takeover whose day has not come', { cash_mergers: [{ id: 'm', acquiree_symbol: 'BBB', effective_date: '2027-01-11', process_date: '2027-01-11', rate: 5 }] }],
])('%s is no reason for a missing price', async (_, list) => {
  await evening('2026-12-28');
  expect((await evening('2026-12-29', { has: noneOf('BBB')!, over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: list, next_page_token: null }) } })).status).toBe('degraded');
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'name_gone'").first('n')).toBe(0);
});
test('a share that was taken over is told also when it is its history that could not be fetched', async () => {
  await evening('2026-12-28');
  const good = world({}, () => 0)['alpaca.stock_bars']!;
  await evening('2026-12-29', { over: {
    'alpaca.corporate_actions': () => Response.json({ corporate_actions: { cash_mergers: [{ id: 'm', acquiree_symbol: 'BBB', effective_date: '2026-12-29', process_date: '2026-12-29', rate: 5 }] }, next_page_token: null }),
    'alpaca.stock_bars': url => (url.searchParams.get('start')! < '2026-12-01' ? new Response('', { status: 500 }) : good(url)),
  } });
  expect((await DB.prepare("SELECT title FROM notifications WHERE kind = 'name_gone'").all()).results).toEqual([{ title: 'BBB was taken over' }]);
});
test('the same news about a share that still has its price tells nothing', async () => {
  await evening('2026-12-28');
  const got = await evening('2026-12-29', { over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { name_changes: [{ id: 'n', old_symbol: 'BBB', new_symbol: 'BBBX', process_date: '2026-12-29' }] }, next_page_token: null }) } });
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'name_gone'").first('n')).toBe(0);
  expect(got.names.filter(n => n.startsWith('history'))).toEqual([]); // and its past is no other for it
});
test('a share Alpaca refuses by name costs that share its evening, and no other', async () => {
  await evening('2026-12-28', { over: splitOf('BBB', '2027-01-11') });
  const refuse = (path: Endpoint): FakeAnswer => url => (url.searchParams.get('symbols')!.split(',').includes('BBB') ? new Response('{"message":"invalid symbol: BBB"}', { status: 400 }) : good[path]!(url));
  const good = world({}, () => Date.parse('2026-12-29T21:30:00Z'));
  const got = await evening('2026-12-29', { over: { 'alpaca.stock_bars': refuse('alpaca.stock_bars'), 'alpaca.corporate_actions': refuse('alpaca.corporate_actions'), 'alpaca.news': refuse('alpaca.news') } });
  expect(got.status).toBe('degraded');
  expect([await closes('AAA', '2026-12-29', '2026-12-29'), await closes('BBB', '2026-12-29', '2026-12-29')]).toEqual([['2026-12-29 100'], []]);
  expect(got.jobs['prices from one exchange']!.note).toContain('no bar for 2026-12-29: BBB');
  expect((await splitsAsOf(DB, ['BBB'], '2027-12-31T00:00:00Z')).map(x => x.exDate)).toEqual(['2027-01-11']); // a refusal takes no listed split away
});

test('a listed split is stored the evening it is heard of, and is gone the evening it is off the list', async () => {
  const listed = (on: boolean): World => ({ over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: on ? { forward_splits: [{ symbol: 'BBB', new_rate: 3, old_rate: 2, ex_date: '2027-01-11', process_date: '2027-01-11' }] } : {}, next_page_token: null }) } });
  const known = async (): Promise<unknown[]> => (await splitsAsOf(DB, ['AAA', 'BBB'], '2027-12-31T00:00:00Z')).map(s => [s.symbol, s.exDate, s.newRate, s.oldRate]);
  const got = await evening('2026-12-28', listed(true));
  expect([got.status, await known()]).toEqual(['complete', [['BBB', '2027-01-11', '3', '2']]]);
  await evening('2026-12-29', listed(false));
  expect(await known()).toEqual([]);
});

test('a share outside the evening with a price alert gets its splits, and nothing else; when they cannot be had the evening is whole all the same', async () => {
  const alert = (symbol: string, status: string): Promise<unknown> => DB.prepare("INSERT INTO price_alerts (id, account_id, symbol, direction, target, frequency, push, created_at, status) VALUES (?1, 'x', ?1, 'above', '500', 'always', 1, 'x', ?2)").bind(symbol, status).run();
  await alert('LEFT', 'active'); await alert('GONE', 'removed'); await alert('AAA', 'active'); await alert('OLD/USD', 'active');
  const lists = (got: Ran): (string | null)[] => got.asked.filter(a => a.url.pathname.endsWith('/corporate-actions')).map(a => a.url.searchParams.get('symbols'));
  const down = await evening('2026-12-28', { over: { 'alpaca.corporate_actions': url => (url.searchParams.get('symbols') === 'LEFT' ? new Response('', { status: 400 }) : Response.json({ corporate_actions: {}, next_page_token: null })) } });
  expect([down.status, down.jobs['price changes']!.ok, down.jobs['splits for alerts']]).toMatchObject(['complete', 1, { ok: 0, note: 'splits not read whole for LEFT' }]);
  const got = await evening('2026-12-29', { over: splitOf('LEFT', '2026-12-30') });
  expect([got.status, lists(got).filter(s => s !== 'SPY')]).toEqual(['complete', ['AAA,BBB', 'LEFT']]);
  // Months ahead: heard of on the evening after it, a split would come too late for the alert.
  expect(got.asked.find(a => a.url.searchParams.get('symbols') === 'LEFT')!.url.searchParams.get('end')! >= '2027-03-29').toBe(true);
  expect((await splitsAsOf(DB, ['LEFT'], '2027-12-31T00:00:00Z')).map(s => [s.symbol, s.exDate, s.newRate, s.oldRate])).toEqual([['LEFT', '2026-12-30', '2', '1']]);
  expect(await closes('LEFT', '2026-01-01', '2026-12-31')).toEqual([]);
  // Refused by name on another evening, beside one that is not: that takes no listed split away.
  await alert('STAY', 'active');
  await evening('2026-12-30', { over: { 'alpaca.corporate_actions': url => (url.searchParams.get('symbols')!.split(',').includes('LEFT') ? new Response('invalid symbol: LEFT', { status: 400 }) : Response.json({ corporate_actions: {}, next_page_token: null })) } });
  expect((await splitsAsOf(DB, ['LEFT'], '2027-12-31T00:00:00Z')).map(s => s.exDate)).toEqual(['2026-12-30']);
});

test('a dividend and a merger are stored with the evening, and one that cannot be read is counted', async () => {
  const more: World = { over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { cash_dividends: [{ id: 'd1', symbol: 'BBB', ex_date: '2027-01-11', process_date: '2027-01-29', rate: 0.25 }, { symbol: 'BBB', ex_date: '2027-01-12', process_date: '2027-01-29', rate: 0.5 }], cash_mergers: [{ id: 'm1', acquiree_symbol: 'AAA', effective_date: '2027-01-20', process_date: '2027-01-20', rate: 5 }] }, next_page_token: null }) } };
  const got = await evening('2026-12-28', more);
  expect(got.jobs['price changes']).toMatchObject({ dropped: 1, note: 'dividends or mergers not clear: 1; history to fetch again: AAA, BBB' });
  expect((await listedEventsAsOf(DB, ['AAA', 'BBB'], '2027-12-31T00:00:00Z')).map(e => [e.symbol, e.kind, e.exDate, e.amount])).toEqual([['AAA', 'cash_merger', '2027-01-20', null], ['BBB', 'cash_dividend', '2027-01-11', '0.25']]);
});

// ---- where the steps join (docs/30 section 8) ----
const told = async (): Promise<unknown[]> => (await DB.prepare("SELECT kind, title, body, link FROM notifications WHERE kind IN ('research_complete', 'run_problem') AND account_id = ? AND body NOT LIKE 'There was no run%' ORDER BY created_at, id").bind(`acc${account}`).all()).results.map(r => Object.values(r));
/** All three checks of every name, with something to go by. */
const review = { name: 'research', work: async (r: Run): Promise<typeof fine> => { await verdicts(r, ['AAA', 'BBB', 'BTC/USD']); return fine; } };
const verdicts = async (r: Run, names: string[], label = 'Good'): Promise<void> => { await DB.batch(names.flatMap(s => ['fundamentals', 'sentiment', 'technicals'].map(c => DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, created_at) SELECT ?1, ?2, ?3, ?4, '=', ?5, 'x' WHERE NOT EXISTS (SELECT 1 FROM verdicts WHERE id = ?1)").bind(`${r.runId}:${s}:${c}`, r.runId, s, c, label)))); };
const fine = { items: 1, dropped: 0, costMicroUsd: 0, note: null };
test('the Owner is told once how the evening ended, in the same batch as its end', async () => {
  const kept: string[] = [];
  await evening('2026-12-28', {}, { thinking: [review], wrap: s => ({ ...s, do: async (name, work) => { if (name === 'finish') { kept.push(name); await work(); } return s.do(name, work); } }) }); // cut off after writing, and run again
  expect(kept).toEqual(['finish']);
  expect(await told()).toEqual([['research_complete', 'Research complete', 'All 3 assets reviewed', `/runs/daily-acc${account}-2026-12-28`]]);
  await evening('2026-12-29', {}, { thinking: [{ name: 'research 1', work: async () => ({ ...fine, whole: false }) }, { name: 'research 2', work: async () => { throw new Error('x'); } }, { name: 'publish', work: async () => fine }] });
  expect((await told())[1]).toEqual(['run_problem', 'Daily run incomplete', '0 of 3 assets reviewed. Not whole: research', `/runs/daily-acc${account}-2026-12-29`]);
});
// ---- what the run goes without until somebody sets it up ----
const without = async (): Promise<unknown[]> => (await DB.prepare("SELECT kind, title, body FROM notifications WHERE account_id = ? AND kind IN ('research_complete', 'run_problem', 'run_goes_without') AND body NOT LIKE 'There was no run%' ORDER BY created_at, rowid").bind(`acc${account}`).all()).results.map(r => Object.values(r).slice(r.kind === 'run_goes_without' ? 1 : 0));
const COMPLETE = ['research_complete', 'Research complete', 'All 3 assets reviewed'], NO_BROKER = ['What the daily run goes without', 'The broker is not connected.'];
const noBroker = { positions: undefined } as unknown as Partial<DailyDeps>;
test('never a broker is a state: the run is whole, every evening has its word, and the cause is told once and when it is gone', async () => {
  for (const d of ['2026-12-28', '2026-12-29']) {
    const got = await evening(d, {}, { ...noBroker, thinking: [review] });
    expect([got.status, got.jobs.positions]).toEqual(['complete', { ok: 1, dropped: 0, note: 'the broker is not connected' }]);
    expect(await DB.prepare("SELECT note FROM run_events WHERE run_id = ? AND status = 'complete'").bind(`daily-acc${account}-${d}`).first('note')).toContain('The broker is not connected.');
  }
  await evening('2026-12-30', {}, { thinking: [review] });
  expect(await without()).toEqual([COMPLETE, NO_BROKER, COMPLETE, COMPLETE, ['The daily run is whole again', 'Nothing is missing any more.']]);
});
test('once there was a broker, none is a fault, told every evening until it is back', async () => {
  await evening('2026-12-28', {}, { thinking: [review] });
  for (const d of ['2026-12-29', '2026-12-30']) expect((await evening(d, {}, { ...noBroker, thinking: [review] })).jobs.positions).toEqual({ ok: 0, dropped: 0, note: 'the broker was connected before and is not now' });
  const fault = ['run_problem', 'Daily run incomplete', '3 of 3 assets reviewed. Not whole: what is held at the broker'];
  expect(await without()).toEqual([COMPLETE, fault, fault]);
});
test('a provider switched off by choice is not asked and is no fault: the run is whole, says so, and tells it once', async () => {
  const off = new Set<Provider>(['finnhub', 'coingecko']);
  for (const d of ['2026-12-28', '2026-12-29']) {
    const got = await evening(d, {}, { off, thinking: [review] });
    expect([got.status, Object.entries(got.jobs).filter(([, j]) => !j.ok)]).toEqual(['complete', []]);
    expect(got.asked.filter(a => /finnhub|coingecko/.test(a.url.hostname))).toEqual([]);
    expect(await DB.prepare("SELECT note FROM run_events WHERE run_id = ? AND status = 'complete'").bind(`daily-acc${account}-${d}`).first('note')).toBe('Finnhub is switched off by choice. CoinGecko is switched off by choice.');
  }
  expect(await without()).toEqual([COMPLETE, ['What the daily run goes without', 'Finnhub is switched off by choice. CoinGecko is switched off by choice.'], COMPLETE]);
});
test('with two switched off, a third that is down still makes the evening incomplete', async () => {
  await evening('2026-12-28', {}, { off: new Set<Provider>(['finnhub', 'coingecko']) });
  const down = Object.fromEntries(Object.keys(world({}, () => 0)).filter(e => e.startsWith('sec.')).map(e => [e, () => new Response('', { status: 503 })])) as Over;
  expect((await evening('2026-12-29', { over: down }, { off: new Set<Provider>(['finnhub', 'coingecko']) })).status).toBe('degraded');
});
test('one switched off alone: the other still gives its figures', async () => {
  const got = await evening('2026-12-28', {}, { off: new Set<Provider>(['finnhub']) });
  expect(got.asked.some(a => a.url.hostname.includes('coingecko'))).toBe(true);
  expect([got.asked.some(a => a.url.hostname.includes('finnhub')), got.jobs.events?.ok]).toEqual([false, 1]);
});
test('ENG-011: a pinned name that has left the list gets its prices and is handed to the research, until it is unpinned', async () => {
  const row = (version: string, symbol: string, to: string | null): D1PreparedStatement => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) VALUES (?1 || ?2, ?1, ?2, ?2, 'us_equity', 'us', 1, '1', '2025-01-01', ?3)").bind(version, symbol, to);
  const mine = `acc${account}`, pin = (slot: number, symbol: string): D1PreparedStatement => DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, ?, ?, 'x')").bind(mine, slot, symbol);
  await DB.prepare('DELETE FROM universe_members').run();
  await DB.batch([row('v0', 'AAA', '2026-01-01'), row('v0', 'GONE', '2026-01-01'), row('v0', 'OTHER', '2026-01-01'), row('v1', 'AAA', null), pin(1, 'AAA'), pin(2, 'GONE')]);
  let beside: string[] = [];
  const more = { thinking: [{ name: 'look', work: async (_: Run, names: string[]) => { beside = names; return fine; } }] };
  const got = await evening('2026-12-28', {}, more);
  expect([got.status, beside]).toEqual(['complete', ['GONE']]); // AAA is in the list anyway
  expect([(await closes('GONE', '2026-12-28', '2026-12-28')).length, (await closes('OTHER', '2026-12-28', '2026-12-28')).length]).toEqual([1, 0]);
  await DB.prepare("DELETE FROM watchlist_items WHERE symbol = 'GONE'").run();
  await evening('2026-12-29', {}, more);
  expect([beside, (await closes('GONE', '2026-12-29', '2026-12-29')).length]).toEqual([[], 0]);
});
test('an order alone shows that there was a broker', async () => {
  await DB.prepare("INSERT INTO orders (id, account_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, created_at) VALUES (?1, ?2, ?1, 'fake', 'paper', 'AAA', 'sell', 'external', 'market', 'day', '1', 'x')").bind(`had-${account}`, `acc${account}`).run();
  expect((await evening('2026-12-28', {}, noBroker)).status).toBe('degraded');
});
test.each<[string, string[], string[], string, string]>([
  ['one name without its checks', ['AAA', 'BBB'], [], 'Daily run finished', '2 of 3 assets reviewed'],
  ['two with nothing to go by', ['AAA'], ['BBB', 'BTC/USD'], 'Daily run finished', '1 of 3 assets reviewed'],
  ['every name', ['AAA', 'BBB', 'BTC/USD'], [], 'Research complete', 'All 3 assets reviewed'],
])('how many were reviewed, never "complete" or "all" when it was fewer: %s', async (_, good, empty, title, body) => {
  await evening('2026-12-28', {}, { thinking: [{ name: 'research', work: async r => { if (good.length) await verdicts(r, good); if (empty.length) await verdicts(r, empty, 'No data'); return fine; } }] });
  expect((await without()).map(t => (t as string[]).slice(1))).toEqual([[title, body]]);
});
test('a verdict carried over because the market is closed is no review of today', async () => {
  await evening('2026-12-28', {}, { thinking: [{ name: 'research', work: async r => {
    await DB.prepare("INSERT INTO agent_calls (id, run_id, symbol, agent, model, prompt_version, sheet_hash, outcome, reject_reason, created_at) VALUES (?1 || ':c', ?1, 'AAA', 'sentiment', 'm', 'p', 'h', 'reused', 'carried forward: market closed', 'x')").bind(r.runId).run();
    await DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, reused_from, agent_call_id, created_at) VALUES (?1 || ':AAA:sentiment', ?1, 'AAA', 'sentiment', '=', 'Good', 'old', ?1 || ':c', 'x')").bind(r.runId).run();
    await verdicts(r, ['AAA', 'BBB']); return fine;
  } }] });
  expect(((await without())[0] as string[])[2]).toBe('1 of 3 assets reviewed');
});
test('the journal is sealed after the end, however the run ended; what does not fit is told, and changes nothing about the run', async () => {
  const seals: string[] = [], fits = { seal: async (d: string): Promise<Sealed> => { seals.push(`${d} ${(await DB.prepare('SELECT status FROM run_events WHERE run_id = ? ORDER BY rowid DESC LIMIT 1').bind(`daily-acc${account}-${d}`).first<string>('status'))!}`); return { state: 'sealed', rows: 7 }; } };
  expect((await evening('2026-12-28', {}, fits)).jobs.journal).toEqual({ ok: 1, dropped: 0, note: null });
  await evening('2026-12-29', {}, { ...fits, wrap: s => ({ ...s, do: (name, work) => (name === 'collected' ? Promise.reject(new RangeError('x')) : s.do(name, work)) }) });
  expect(seals).toEqual(['2026-12-28 complete', '2026-12-29 failed']);
  const got = await evening('2026-12-30', {}, { seal: async () => ({ state: 'broken', faults: [{ date: '2026-12-29', table: 'calls', what: 'a row was changed', id: 'run:NOVA' }] }) });
  expect([got.status, got.jobs.journal]).toEqual(['complete', { ok: 0, dropped: 1, note: 'does not fit: 2026-12-29 calls: a row was changed' }]);
  expect((await DB.prepare("SELECT title FROM notifications WHERE account_id = ? AND kind = 'journal_broken'").bind(`acc${account}`).all()).results).toEqual([{ title: 'The journal does not add up' }]);
  expect((await evening('2026-12-31', {}, { seal: async () => { throw new Error('R2 is down'); } })).jobs.journal).toMatchObject({ ok: 0, note: 'gave up after its retries (Error)' });
});
test('a second cause is told with the first; a new fault is told the same evening, every time', async () => {
  const step = (over: object): Partial<DailyDeps> => ({ ...noBroker, thinking: [review, { name: 'manager', work: async () => ({ ...fine, ...over }) }] });
  await evening('2026-12-28', {}, step({}));
  const got = await evening('2026-12-29', {}, step({ whole: false, lasting: 'The manager is not asked.' }));
  expect([got.status, got.jobs.manager!.ok]).toEqual(['degraded', 0]);
  await evening('2026-12-30', {}, step({ whole: false, lasting: 'The manager is not asked.' }));
  const finished = ['run_problem', 'Daily run finished', '3 of 3 assets reviewed'];
  expect(await without()).toEqual([COMPLETE, NO_BROKER, finished, [NO_BROKER[0], 'The broker is not connected. The manager is not asked.'], finished]);
  for (const d of ['2026-12-31', '2027-01-04']) await evening(d, {}, step({ whole: false }));
  const fault = ['run_problem', 'Daily run incomplete', '3 of 3 assets reviewed. Not whole: manager'];
  expect((await without()).slice(5)).toEqual([fault, NO_BROKER, fault]);
});
test('an evening whose news came from strangers is incomplete every time, and the Owner is told why once (ADR-023)', async () => {
  const strangers = { ...noBroker, thinking: [review, { name: 'sheets', work: async () => ({ ...fine, whole: false, lasting: NO_NEWS_COUNTED }) }] } as Partial<DailyDeps>;
  expect([(await evening('2026-12-28', {}, strangers)).status, (await evening('2026-12-29', {}, strangers)).status]).toEqual(['degraded', 'degraded']);
  const told = (await DB.prepare("SELECT body FROM notifications WHERE account_id = ? AND kind = 'run_goes_without'").bind(`acc${account}`).all<{ body: string }>()).results.filter(n => n.body.includes(NO_NEWS_COUNTED));
  expect(told).toHaveLength(1);
});
test('a provider without its key is told once by name, and what fails for that alone is no new fault', async () => {
  const keyless = async (d: string, over: Over = {}): Promise<Ran> => evening(d, { over }, { thinking: [review], env: makeEnv({ SEC_CONTACT_EMAIL: '' }) });
  const got = await keyless('2026-12-28');
  expect(got.status).toBe('degraded');
  expect(got.asked.some(a => a.url.hostname.endsWith('sec.gov'))).toBe(false);
  await keyless('2026-12-29'); await keyless('2026-12-30', { 'finnhub.earnings_calendar': () => new Response('', { status: 403 }) });
  const finished = ['run_problem', 'Daily run finished', '3 of 3 assets reviewed'];
  expect(await without()).toEqual([finished, ['What the daily run goes without', 'SEC is not asked: it has no contact address from us.'], finished, ['run_problem', 'Daily run incomplete', '3 of 3 assets reviewed. Not whole: events']]);
});
test('a run ends once: one that still goes when the next one starts was written down as failed, and stays so', async () => {
  const id = `daily-acc${account}-2026-12-28`;
  const statuses = async (): Promise<unknown[]> => (await DB.prepare('SELECT status FROM run_events WHERE run_id = ? ORDER BY rowid').bind(id).all()).results.map(r => r.status);
  // The next evening's run starts while this one is stuck just before its end.
  await evening('2026-12-28', {}, { thinking: [review], wrap: s => ({ ...s, do: async (name, work) => { if (name === 'finish') await evening('2026-12-29', {}, { thinking: [review] }); return s.do(name, work); } }) });
  expect(await statuses()).toEqual(['running', 'failed']);
  expect((await without()).map(t => (t as string[])[2])).toEqual(['It never came to its end.', 'All 3 assets reviewed']);
});
test('a day without any run is told by the next run and by the night, once; a run by hand after it still ends as it ends', async () => {
  const said = async (): Promise<unknown[]> => (await DB.prepare("SELECT body FROM notifications WHERE account_id = ? AND body LIKE '%no run%' ORDER BY created_at, rowid").bind(`acc${account}`).all()).results.map(r => r.body);
  await evening('2026-12-28'); // there is a universe since January, and no run on the 27th
  expect(await said()).toEqual(['There was no run on 27 December.']);
  const night = (at: string, env = makeEnv({ DATA_SOURCE: 'live' })): Promise<string> => onSchedule('20 3 * * *', Date.parse(at), env);
  await night('2026-12-29T03:20:00Z'); // the 28th had one
  await night('2026-12-30T03:20:00Z'); await night('2026-12-30T03:20:00Z'); await night('2026-12-31T03:20:00Z', makeEnv());
  expect(await said()).toEqual(['There was no run on 27 December.', 'There was no run on 29 December.']);
  expect((await evening('2026-12-29', {}, { startAt: '2026-12-30T09:00:00Z' })).events).toEqual(['running', 'complete']);
  expect(await said()).toHaveLength(2);
});
test('each proposal of the evening is told once: what can be approved, and which limit stopped the other', async () => {
  const publish = async (r: Run): Promise<typeof fine> => {
    const make = (key: string, symbol: string, side: string, weight: number | null, status: string, checks: object[]): D1PreparedStatement[] => [
      DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, weight_bps, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1, ?2, ?3, 'c', ?4, ?5, ?6, '1', 'limit', '1', ?7, 'paper', '2026-12-28T21:15:00Z')").bind(`${r.runId}:${key}`, r.runId, r.accountId, symbol, side, weight, status),
      DB.prepare("INSERT INTO risk_reviews (id, proposal_id, stage, passed, checks_json, limits_json, portfolio_json, created_at) VALUES (?1 || ':r', ?1, 'proposed', 5, ?2, '{}', '{}', 'x')").bind(`${r.runId}:${key}`, JSON.stringify(checks))];
    await DB.batch([...make('1', 'AAA', 'buy', 400, 'awaiting_approval', [{ ok: true }]), ...make('2', 'BTC/USD', 'buy', 450, 'blocked', [{ ok: true }, { ok: false, title: 'Position limit exceeded' }, { ok: false, title: 'Another' }]), ...make('3', 'BBB', 'sell', 400, 'awaiting_approval', [])]);
    return fine;
  };
  // The step that tells is tried twice, as a Workflow does when it was cut off.
  await evening('2026-12-28', {}, { thinking: [{ name: 'publish', decides: true, work: publish }], wrap: s => ({ ...s, do: async (name, work) => { if (name === 'tell of proposals') await work(); return s.do(name, work); } }) });
  const id = `daily-acc${account}-2026-12-28`;
  expect((await DB.prepare("SELECT kind, title, body, symbol, link FROM notifications WHERE account_id = ? AND kind LIKE 'proposal%' ORDER BY rowid").bind(`acc${account}`).all()).results.map(r => Object.values(r))).toEqual([
    ['proposal_ready', 'Proposal ready', 'Buy AAA · 4% of portfolio', 'AAA', '/proposals'],
    ['proposal_blocked', 'BTC/USD proposal blocked', 'Position limit exceeded', 'BTC/USD', `/proposals/${id}:2/risk`],
    ['proposal_ready', 'Proposal ready', 'Sell BBB', 'BBB', '/proposals'],
  ]);
});
test('an export that cannot start fails aloud, and the missed evening is told all the same', async () => {
  await evening('2026-12-28');
  const broken = { create: async () => { throw new Error('no export'); }, get: async () => { throw new Error('none'); } } as unknown as Workflow<{ londonDate: string }>;
  await expect(onSchedule('20 3 * * *', Date.parse('2026-12-30T03:20:00Z'), makeEnv({ DATA_SOURCE: 'live', EXPORT_DATABASE: broken }))).rejects.toThrow('no export');
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND body = 'There was no run on 29 December.'").bind(`acc${account}`).first('n')).toBe(1);
});
test('a run that the cron could not start is told at once, and not again by the night', async () => {
  const at = Date.parse('2026-12-28T21:15:00Z'), broken = { create: async () => { throw new Error('down'); }, get: async () => { throw new Error('none'); } } as unknown as Workflow<{ londonDate: string }>;
  const env = makeEnv({ DATA_SOURCE: 'live', DAILY_RUN: broken });
  await expect(startDaily(env, at)).rejects.toThrow('down');
  await onSchedule('20 3 * * *', Date.parse('2026-12-29T03:20:00Z'), env);
  // The night looks at the journal as well, which has its own test.
  expect((await DB.prepare("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'run_problem'").bind(`acc${account}`).all()).results).toEqual([{ title: 'Daily run incomplete', body: 'It could not start.' }]);
});
test('a run that broke off, or had no names, says so too', async () => {
  await evening('2026-12-28', {}, { wrap: s => ({ ...s, do: (name, work) => (name === 'collected' ? Promise.reject(new RangeError('x')) : s.do(name, work)) }) });
  await DB.prepare('DELETE FROM universe_members').run();
  await evening('2026-12-29');
  expect((await told()).map(t => (t as string[])[2])).toEqual(['It stopped before its end.', 'There is no list of names yet.']);
});
test('a run that died without a word is told by the next one, once, and not as if it were whole', async () => {
  const dead = `daily-acc${account}-2026-12-27`;
  await DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES (?1 || ':running', ?1, 'running', 'x'), ('other:running' || ?1, 'daily-someone-2026-12-27', 'running', 'x')").bind(dead).run();
  await evening('2026-12-28', {}, { thinking: [review] }); await evening('2026-12-29', {}, { thinking: [review] });
  expect((await told()).map(t => (t as string[])[2])).toEqual(['It never came to its end.', 'All 3 assets reviewed', 'All 3 assets reviewed']);
  expect((await DB.prepare('SELECT status, note FROM run_events WHERE run_id = ? ORDER BY rowid').bind(dead).all()).results).toEqual([{ status: 'running', note: null }, { status: 'failed', note: 'never came to its end' }]);
});
test("once the next evening's run is due, nothing is chosen or published any more", async () => {
  const done: string[] = [];
  const late = async (hours: number): Promise<Ran> => evening('2026-12-28', {}, { thinking: ['research', 'candidates', 'publish'].map(name => ({ name, decides: name !== 'research', work: async () => { done.push(name); return fine; } })), wrap: s => ({ ...s, do: (name, work) => { if (name === 'collected') s.sleep('stuck', hours * 3_600_000).catch(() => undefined); return s.do(name, work); } }) });
  const got = await late(24);
  expect([done, got.status, got.jobs.publish]).toEqual([['research'], 'degraded', { ok: 0, dropped: 0, note: "not done: the next evening's run is due" }]);
  account++; await DB.prepare("UPDATE accounts SET id = ?").bind(`acc${account}`).run();
  done.length = 0;
  await late(23);
  expect(done).toEqual(['research', 'candidates', 'publish']);
});
test("a run that is a day late leaves the newer run's proposals as they are", async () => {
  // As publish does: what still waits is ended, and the run's own proposal is made.
  const publish = async (r: Run): Promise<typeof fine> => {
    await DB.batch([
      DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) SELECT proposal_id || ':expired', proposal_id, 'expired', 'x' FROM v_proposal_status WHERE account_id = ? AND status = 'awaiting_approval'").bind(r.accountId),
      DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1 || ':p', ?1, ?2, 'c', 'AAA', 'buy', '1', 'limit', '1', 'awaiting_approval', 'paper', 'x')").bind(r.runId, r.accountId),
    ]);
    return fine;
  };
  const steps = { thinking: [{ name: 'publish', decides: true, work: publish }] };
  await evening('2026-12-29', {}, steps);
  const late = await evening('2026-12-28', {}, { ...steps, wrap: s => ({ ...s, do: (name, work) => { if (name === 'collected') s.sleep('stuck', 25 * 3_600_000).catch(() => undefined); return s.do(name, work); } }) });
  expect([late.status, late.jobs.publish!.ok]).toEqual(['degraded', 0]);
  expect((await DB.prepare('SELECT proposal_id AS id, status FROM v_proposal_status WHERE account_id = ?').bind(`acc${account}`).all()).results).toEqual([{ id: `daily-acc${account}-2026-12-29:p`, status: 'awaiting_approval' }]);
});
test.each([['2026-12-29T21:14:59Z', false], ['2026-12-29T21:15:00Z', true], ['2026-12-30T00:01:00Z', true], ['2026-12-28T23:59:00Z', false]])('the next run after the 28th is due at %s: %s', (at, due) => { expect(nextRunIsDue('2026-12-28', '21:15', Date.parse(at))).toBe(due); });
test('in summer 21:15 in London is 20:15 UTC', () => { expect([nextRunIsDue('2026-07-01', '21:15', Date.parse('2026-07-02T20:14:59Z')), nextRunIsDue('2026-07-01', '21:15', Date.parse('2026-07-02T20:15:00Z'))]).toEqual([false, true]); });
test('no list, and a list with nobody on it, are two things; every research step ends before it is made', async () => {
  const seen: string[] = [];
  const step = (name: string, work: () => Promise<typeof fine>): { name: string; decides: boolean; work: () => Promise<typeof fine> } => ({ name, decides: true, work: async () => { seen.push(name); return work(); } });
  const down = { positions: async () => { throw new Error('down'); }, openOrders: async () => [], asset: async () => null };
  let run: Run | null = null;
  const lists = async (): Promise<unknown> => (await DB.prepare('SELECT COUNT(*) AS names, SUM(shortlisted) AS shown FROM candidates WHERE run_id = ?').bind(run!.runId).first());
  const thinking = (broker: Parameters<typeof candidatesStep>[2]): NonNullable<DailyDeps['thinking']> => [step('research 1', async () => { throw new Error('x'); }), step('research 2', async () => fine), { name: 'candidates', decides: true, work: async r => { run = r; seen.push('candidates'); return candidatesStep(makeEnv(), r, broker); } }];
  expect((await evening('2026-12-28', {}, { thinking: thinking(down) })).jobs.candidates).toMatchObject({ ok: 0 });
  expect([seen, await lists()]).toEqual([['research 1', 'research 2', 'candidates'], { names: 0, shown: null }]);
  await evening('2026-12-29', {}, { thinking: thinking({ ...down, positions: async () => [] }) });
  expect(await lists()).toEqual({ names: 3, shown: 0 });
});

test("a coin's bar from a day that was still running is replaced, and is not taken for a changed past", async () => {
  await evening('2026-12-28', { price: (s, d) => (s === 'BTC/USD' && d === '2026-12-28' ? 90 : 100) });
  const got = await evening('2026-12-29', { price: (s, d) => (s === 'BTC/USD' && d === '2026-12-28' ? 95 : 100) });
  expect(got.names).not.toContain('history of coins 1');
  expect(await closes('BTC/USD', '2026-12-27', '2026-12-29')).toEqual(['2026-12-27 100', '2026-12-28 95', '2026-12-29 100']);
});

test("a manifest that was put back on record is in the step's note", async () => {
  const note = async (d: string, got: Sealed): Promise<unknown> => (await evening(d, {}, { seal: async () => got })).jobs.journal!.note;
  expect(await note('2026-12-28', { state: 'sealed', rows: 1, putBack: ['2026-12-26', '2026-12-27'] })).toBe('put back on record: the manifest of 2026-12-26, 2026-12-27');
  expect(await note('2026-12-29', { state: 'already today', putBack: ['2026-12-29'] })).toBe('there is a manifest of today: these rows are in the next one; put back on record: the manifest of 2026-12-29');
});
test('an evening that could not be sealed is told; the word names the seal of the evening before', async () => {
  const seals = async (): Promise<unknown[]> => (await DB.prepare("SELECT title FROM notifications WHERE account_id = ? AND kind = 'journal_broken'").bind(`acc${account}`).all()).results.map(r => r.title);
  await evening('2026-12-28', {}, { thinking: [review], seal: async () => { throw new Error('no R2'); } });
  expect(await seals()).toEqual(['The journal was not sealed']);
  await DB.prepare("INSERT INTO journal_manifests (london_date, row_count, manifest_hash, prev_hash, r2_key, created_at) VALUES ('2026-12-28', 1, '3fa92c01ab34ffff', NULL, 'k', 'x')").run();
  await evening('2026-12-29', {}, { thinking: [review], seal: async () => ({ state: 'sealed', rows: 1 }) });
  expect(await seals()).toHaveLength(1);
  expect((await told()).map(t => (t as string[])[2])).toEqual(['All 3 assets reviewed', 'All 3 assets reviewed. Journal seal of 28 Dec: 3fa92c01ab34']);
});
test('the US market is closed: coins only, the shares keep their last bar, and the run says so', async () => {
  const got = await evening('2026-12-27');
  expect(got.run).toMatchObject({ usSession: null, coinSession: '2026-12-26' });
  expect(got.names.some(n => /^prices/.test(n))).toBe(false);
  expect(got.jobs.calendar!.note).toBe('the US market is closed today');
  expect((await DB.prepare('SELECT us_session_date FROM runs WHERE id = ?').bind(`daily-acc${account}-2026-12-27`).first())).toEqual({ us_session_date: null });
  expect(got.status).toBe('complete');
  expect((await told()).at(-1)).toEqual(['research_complete', 'Daily run finished', '0 of 3 assets reviewed. The US market was closed today', `/runs/daily-acc${account}-2026-12-27`]);
});

test('a day missing in the middle is on record', async () => {
  const got = await evening('2026-12-28', { has: (s, d) => !(s === 'AAA' && d === '2026-11-10') });
  expect(got.jobs['gaps in shares']).toMatchObject({ ok: 1, dropped: 1, note: 'days missing: AAA 1 from 2026-11-10' });
});

test('names with no news at Alpaca are asked about at Finnhub, shares only, and a story about two is one item', async () => {
  const at = Date.parse('2026-12-28T12:00:00Z');
  const got = await evening('2026-12-28', { over: { 'finnhub.company_news': url => Response.json([{ id: url.searchParams.get('symbol') === 'AAA' ? 1 : 2, headline: 'One story', datetime: at / 1000, summary: '', source: 'Wire', url: 'https://news.example/1' }]) } });
  expect(got.asked.filter(a => a.url.pathname.endsWith('/company-news')).map(a => a.url.searchParams.get('symbol'))).toEqual(['AAA', 'BBB']);
  expect((await newsAsOf(DB, ['AAA', 'BBB'], '2026-12-28T00:00:00Z', '2026-12-29T00:00:00Z')).map(n => [n.symbol, n.providerId])).toEqual([['AAA', '1:AAA'], ['BBB', '1:AAA']]);
  const one = { provider: 'finnhub', providerId: '1:AAA', kind: 'news', headline: 'AAA wins a contract', summary: null, source: null, author: null, url: 'https://news.example/live', imageUrl: null, publishedAt: '', updatedAt: null, symbols: ['AAA'], rawId: 'r', fetchedAt: '' };
  expect(mergeStories([one, { ...one, symbols: ['BBB'] }]).map(n => n.symbols)).toEqual([['AAA', 'BBB']]);
  expect(mergeStories([one, { ...one, headline: 'BBB is sued', symbols: ['BBB'] }]).map(n => n.symbols)).toEqual([['AAA'], ['BBB']]); // one page, two stories
});

test('news is asked for from an hour before the last good look', async () => {
  const from = (r: Ran): string => r.asked.find(a => a.url.pathname === '/v1beta1/news')!.url.searchParams.get('start')!;
  expect(from(await evening('2026-12-28')).slice(0, 10)).toBe('2026-12-25');
  const at = await DB.prepare("SELECT MAX(started_at) AS at FROM job_runs WHERE step = 'news was read' AND run_id LIKE ?").bind(`daily-acc${account}-%`).first<string>('at');
  expect(Date.parse(from(await evening('2026-12-29')))).toBeGreaterThanOrEqual(Date.parse(at!) - 3_600_000);
});

/** Why each may not be bought for its news, as the evening left it. */
const waits = async (r: Ran): Promise<Record<string, string>> => Object.fromEntries(await newsNotRead(DB, r.run!, ['AAA', 'BBB', 'BTC/USD']));
const newsAsked = (r: Ran): { start: string; symbols: string }[] => r.asked.filter(a => a.url.pathname === '/v1beta1/news').map(a => ({ start: a.url.searchParams.get('start')!.slice(0, 10), symbols: a.url.searchParams.get('symbols')! }));
test.each<[string, FakeAnswer]>([
  ['does not come', () => new Response('', { status: 403 })], ['ends before its last page', url => (url.searchParams.has('page_token') ? new Response('', { status: 403 }) : Response.json({ news: [], next_page_token: 'more' }))],
  ['turns in a circle', () => Response.json({ news: [], next_page_token: 'again' })], ['has another shape', () => Response.json({ stories: [], next_page_token: null })],
])('ADR-023: when the news %s nothing new may be bought, and the next evening asks for that time again', async (_, answer) => {
  expect(await waits(await evening('2026-12-28'))).toEqual({}); // whole, without a story about anybody
  const cut = await evening('2026-12-29', { over: { 'alpaca.news': answer } });
  expect(await waits(cut)).toEqual({ AAA: NEWS_NOT_READ, BBB: NEWS_NOT_READ, 'BTC/USD': NEWS_NOT_READ });
  expect([cut.status, cut.jobs.news!.ok, cut.jobs['news again']!.ok]).toEqual(['degraded', 0, 0]);
  const next = await evening('2026-12-30');
  expect([newsAsked(next)[0]!.start, await waits(next)]).toEqual(['2026-12-28', {}]);
});

test('ADR-023: news that comes at the second try of the evening is no fault', async () => {
  let asked = 0;
  const got = await evening('2026-12-28', { over: { 'alpaca.news': () => (++asked <= 3 ? Response.json({ stories: [] }) : Response.json({ news: [], next_page_token: null })) } });
  expect([got.status, got.jobs.news!.ok, got.jobs['news again']!.ok, await waits(got)]).toEqual(['complete', 0, 1, {}]);
});

test('ADR-023: a name whose own news is cut off waits, the others do not, and the next evening goes back for it alone', async () => {
  const busy: FakeAnswer = url => Response.json({ news: [], next_page_token: url.searchParams.get('symbols')!.includes('BTCUSD') ? 'again' : null });
  await evening('2026-12-28');
  const got = await evening('2026-12-29', { over: { 'alpaca.news': busy } });
  expect([await waits(got), got.status]).toEqual([{ 'BTC/USD': NEWS_NOT_READ }, 'degraded']);
  expect(newsAsked(await evening('2026-12-30')).map(a => `${a.start} ${a.symbols}`)).toEqual(['2026-12-29 AAA,BBB', '2026-12-28 BTCUSD']);
});

test('ADR-023: a share whose ticker the news refuses waits alone, and the next evening goes on from there', async () => {
  const refuse: FakeAnswer = url => (url.searchParams.get('symbols')!.split(',').includes('BBB') ? new Response('{"message":"invalid symbol: BBB"}', { status: 400 }) : Response.json({ news: [], next_page_token: null }));
  expect(await waits(await evening('2026-12-28', { over: { 'alpaca.news': refuse } }))).toEqual({ BBB: NEWS_NOT_READ });
  expect(newsAsked(await evening('2026-12-29', { over: { 'alpaca.news': refuse } }))[0]!.start).toBe('2026-12-28');
});

test('ADR-023: a name that is new has its news of ten days read once; until then a share that came to the list later waits, and no other', async () => {
  // Names no other test has: what was read of a name stays on record.
  await DB.batch([['EEE', '2026-01-01'], ['FFF', '2026-12-27']].map(([s, from]) => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m-' || ?1, 'v1', ?1, ?1 || ' Inc', 'us_equity', 'us', 1, '1', ?2)").bind(s!, from!)));
  const older = (r: Ran): string[] => [...new Set(newsAsked(r).filter(a => a.start < '2026-12-22').map(a => `${a.start} ${a.symbols}`))].filter(a => /EEE|FFF/.test(a));
  const both = async (r: Ran): Promise<unknown> => Object.fromEntries(await newsNotRead(DB, r.run!, ['EEE', 'FFF']));
  const down: World = { over: { 'alpaca.news': url => (url.searchParams.get('start')! < '2026-12-22' ? Response.json({ stories: [] }) : Response.json({ news: [], next_page_token: null })) } };
  const first = await evening('2026-12-28', down);
  expect([older(first).slice(0, 2), first.jobs['older news 1']!.ok, await both(first)]).toEqual([['2026-12-18 FFF', expect.stringMatching(/^2026-12-18 .*EEE/)], 0, { FFF: OLDER_NEWS_NOT_READ }]); // alone, and first
  const second = await evening('2026-12-29', {}, { wrap: twice });
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM job_runs WHERE step = 'older news was read' AND note = 'FFF'").first('n')).toBe(1);
  expect([older(second)[0], await both(second)]).toEqual(['2026-12-19 FFF', {}]);
  expect(older(await evening('2026-12-30'))).toEqual([]);
});

test('ADR-023: a share that left the list and came back waits until its older news is read again; one that was on every list since the first does not', async () => {
  const row = (s: string, from: string, to: string | null): D1PreparedStatement => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) VALUES (?1 || ?2, 'v1', ?1, ?1 || ' Inc', 'us_equity', 'us', 1, '1', ?2, ?3)").bind(s, from, to);
  await DB.batch([row('HAA', '2026-01-01', '2026-12-10'), row('HAA', '2026-12-28', null), row('HBB', '2026-01-01', '2026-12-28'), row('HBB', '2026-12-28', null)]);
  await markOlder(DB, 'an-evening-before', 1, ['HAA', 'HBB'], '2026-12-05T21:20:00.000Z');
  const wait = async (r: Ran): Promise<unknown> => Object.fromEntries(await newsNotRead(DB, r.run!, ['HAA', 'HBB']));
  const down: World = { over: { 'alpaca.news': url => (url.searchParams.get('start')! < '2026-12-22' ? Response.json({ stories: [] }) : Response.json({ news: [], next_page_token: null })) } };
  const older = (r: Ran): string[] => [...new Set(newsAsked(r).filter(a => a.start < '2026-12-22').flatMap(a => a.symbols.split(',')))].filter(s => s.startsWith('H'));
  const first = await evening('2026-12-28', down), second = await evening('2026-12-29'), third = await evening('2026-12-30');
  expect([older(first), await wait(first), older(second), await wait(second), older(third)]).toEqual([['HAA'], { HAA: OLDER_NEWS_NOT_READ }, ['HAA'], {}, []]);
});

test('ADR-023: a story about several names stops each of them, in whatever groups and however often they were asked about', async () => {
  // Two that came to the list later are asked about each alone; the third belongs to another group.
  await DB.batch([['JAA', '2026-12-27'], ['JBB', '2026-12-27'], ['JCC', '2026-01-01']].map(([s, from]) => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m-' || ?1, 'v1', ?1, ?1 || ' Inc', 'us_equity', 'us', 1, '1', ?2)").bind(s!, from!)));
  const names = ['JAA', 'JBB', 'JCC'], story = { id: 77, headline: 'JAA, JBB and JCC charged with fraud', summary: '', author: '', source: 'benzinga', created_at: '2026-12-28T12:00:00Z', updated_at: '2026-12-28T12:00:00Z', symbols: names, url: 'https://news.example/77' };
  const answer: FakeAnswer = url => Response.json({ next_page_token: null, news: names.some(s => url.searchParams.get('symbols')!.split(',').includes(s)) ? [story] : [] });
  for (const date of ['2026-12-28', '2026-12-29'] as const) {
    const got = await evening(date, { over: { 'alpaca.news': answer } });
    expect([...(await newsStops(DB, names, tradingRules(trading), got.run!.asOf)).keys()].sort(), date).toEqual(names);
  }
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM news_items WHERE provider_id = '77'").first('n')).toBe(1);
});

test('ADR-023: what "news again" stores keeps the names that had their news the first time', async () => {
  const add = (s: string): D1PreparedStatement => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m-' || ?1, 'v1', ?1, ?1 || ' Inc', 'us_equity', 'us', 1, '1', '2026-01-01')").bind(s);
  await DB.batch(['KAA', 'KBB'].map(add));
  await markOlder(DB, 'an-evening-before', 2, ['AAA', 'BBB', 'KAA', 'KBB', 'BTC/USD'], '2026-12-05T21:20:00.000Z'); // no older news to put it right again
  const story = { id: 78, headline: 'KAA and KBB charged with fraud', summary: '', author: '', source: 'benzinga', created_at: '2026-12-28T12:00:00Z', updated_at: '2026-12-28T12:00:00Z', symbols: ['KAA', 'KBB'], url: 'https://news.example/78' };
  let failed = 0; // the question about all, and then the half with KBB
  const got = await evening('2026-12-28', { over: { 'alpaca.news': url => (url.searchParams.get('symbols')!.includes('KBB') && ++failed <= 2 ? Response.json({ stories: [] }) : Response.json({ news: [story], next_page_token: null })) } });
  expect([got.jobs.news!.ok, got.jobs['news again']!.ok]).toEqual([0, 1]);
  expect([...(await newsStops(DB, ['KAA', 'KBB'], tradingRules(trading), got.run!.asOf)).keys()].sort()).toEqual(['KAA', 'KBB']);
});

test('ADR-023: a share that leaves the list and comes back within days has its stories again, and a story read again without a change is stored once', async () => {
  // Three lists in three days: LAA is on the first and the third.
  const list = (version: string, from: string, names: string[]): D1PreparedStatement[] => [
    DB.prepare('UPDATE universe_members SET valid_to = ?1 WHERE valid_to IS NULL').bind(from),
    ...names.map(s => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1 || ?2, ?1, ?2, ?2 || ' Inc', ?3, ?4, 1, '1', ?5)").bind(version, s, s.includes('/') ? 'crypto' : 'us_equity', s.includes('/') ? 'crypto' : 'us', from)),
  ];
  await DB.prepare('DELETE FROM universe_members').run();
  await DB.batch(list('v1', '2026-01-01', ['AAA', 'LAA', 'LBB', 'BTC/USD']));
  const story = { id: 79, headline: 'LAA and LBB file for bankruptcy', summary: '', author: '', source: 'benzinga', created_at: '2026-12-28T12:00:00Z', updated_at: '2026-12-28T12:00:00Z', symbols: ['LAA', 'LBB'], url: 'https://news.example/79' };
  const answer: World = { over: { 'alpaca.news': url => Response.json({ next_page_token: null, news: /LAA|LBB/.test(url.searchParams.get('symbols')!) ? [story] : [] }) } };
  const after = async (date: string): Promise<unknown> => { const { run } = await evening(date, answer); return [[...(await newsStops(DB, ['LAA', 'LBB'], tradingRules(trading), run!.asOf)).keys()].sort(), Object.fromEntries(await newsNotRead(DB, run!, ['LAA', 'LBB']))]; };
  const first = await after('2026-12-28');
  await DB.batch(list('v2', '2026-12-29', ['AAA', 'LBB', 'BTC/USD']));
  await after('2026-12-29');
  await DB.batch(list('v3', '2026-12-30', ['AAA', 'LAA', 'LBB', 'BTC/USD']));
  expect([first, await after('2026-12-30')]).toEqual([[['LAA', 'LBB'], {}], [['LAA', 'LBB'], {}]]);
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM news_items WHERE provider_id = '79'").first('n')).toBe(1);
});

test('ADR-023: older news has five minutes of an evening: the shares that wait for it come first, and the rest goes on the next evening', async () => {
  const names = Array.from({ length: 12 }, (_, k) => `G${String.fromCharCode(65 + k)}`), last = names.at(-1)!;
  await DB.batch(names.map(s => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m-' || ?1, 'v1', ?1, ?1 || ' Inc', 'us_equity', 'us', 1, '1', ?2)").bind(s, s === last ? '2026-12-27' : '2026-01-01')));
  const of = (r: Ran): string[] => newsAsked(r).filter(a => a.start < '2026-12-22').flatMap(a => a.symbols.split(',')).filter(s => names.includes(s));
  const first = await evening('2026-12-28', {}, { wrap: s => ({ ...s, do: async (name, work) => { const v = await s.do(name, work); if (name === 'older news 1') await s.sleep('slow', 6 * 60_000); return v; } }) });
  expect([of(first)[0], of(first).length < 12, Object.fromEntries(await newsNotRead(DB, first.run!, names))]).toEqual([last, true, {}]);
  expect(first.jobs['older news 1']).toMatchObject({ ok: 1, note: 'pages: 1' });
  expect(first.jobs['older news 2']).toMatchObject({ ok: 0, note: 'left for the next evening: the time for older news was used up' });
  expect([...of(first), ...of(await evening('2026-12-29'))].sort()).toEqual(names);
});

test('a new report becomes a filing, a news item and facts; the next evening does not ask for its facts again', async () => {
  const over: Over = {
    'sec.submissions': url => Response.json({ filings: { recent: url.pathname.includes('0000000001') ? { form: ['10-Q'], accessionNumber: ['0000000001-26-000010'], acceptanceDateTime: ['2026-12-28T20:05:00.000Z'], reportDate: ['2026-09-30'], primaryDocument: ['a.htm'], primaryDocDescription: ['10-Q'] } : NOTHING_NEW } }),
    'sec.concept': url => (url.pathname.endsWith('/Revenues.json') ? Response.json({ units: { USD: [{ start: '2026-07-01', end: '2026-09-30', val: 5, filed: '2026-12-28', form: '10-Q', fp: 'Q3', accn: '0000000001-26-000010' }] } }) : new Response('', { status: 404 })),
  };
  const got = await evening('2026-12-28', { over });
  expect(got.names).toContain('facts of AAA');
  expect(got.status).toBe('complete');
  expect((await newsAsOf(DB, ['AAA'], '2026-12-28T00:00:00Z', '2026-12-29T00:00:00Z')).map(n => [n.kind, n.headline])).toEqual([['10-Q', 'AAA Inc filed a form 10-Q with the SEC']]);
  const next = await evening('2026-12-29', { over });
  expect(next.names).not.toContain('facts of AAA');
  expect(next.asked.some(a => a.url.pathname.includes('company_tickers'))).toBe(true); // BBB has never filed, so its id is not known from a filing
});

test("when SEC's calls of the day are used up in the middle of a company, none of its facts is kept, the evening ends and says so, and the next one fetches them all", async () => {
  const report = (n: number): object => ({ form: ['10-Q'], accessionNumber: [`000000000${n}-26-000010`], acceptanceDateTime: ['2026-12-28T20:05:00.000Z'], reportDate: ['2026-09-30'], primaryDocument: ['a.htm'], primaryDocDescription: ['10-Q'] });
  const over: Over = {
    'sec.submissions': url => Response.json({ filings: { recent: report(Number(/CIK0*(\d+)/.exec(url.pathname)![1])) } }),
    'sec.concept': url => (/\/us-gaap\/(Revenues|GrossProfit|OperatingIncomeLoss)\.json$/.test(url.pathname) ? Response.json({ units: { USD: [{ start: '2026-07-01', end: '2026-09-30', val: 5, filed: '2026-12-28', form: '10-Q', fp: 'Q3', accn: 'x' }] } }) : new Response('', { status: 404 })),
  };
  // SEC's list and two lists of filings are three calls. The next three bring a figure of AAA, and then the day is over.
  await DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < ?) SELECT 'used' || n, 'sec', 'x', 'x', 200, 0, '2026-12-28T06:30:00.000Z' FROM k").bind(sec.per_day - 6).run();
  const facts = async (): Promise<unknown[]> => (await DB.prepare('SELECT DISTINCT symbol, fact_key AS key FROM company_facts ORDER BY symbol, key').all()).results.map(r => Object.values(r).join(' '));
  const got = await evening('2026-12-28', { over });
  expect([got.status, got.events, await facts()]).toEqual(['degraded', ['running', 'degraded'], []]);
  expect(got.asked.filter(a => a.url.hostname.endsWith('sec.gov'))).toHaveLength(6);
  expect(got.jobs['facts of AAA']).toMatchObject({ ok: 0, note: 'the facts of AAA did not all come, so none is kept' });
  expect(got.jobs['facts of BBB: dropped']!.note).toBe('sec.concept allowance');
  expect(got.jobs).toHaveProperty('technicals');
  expect([(await evening('2026-12-29', { over })).status, await facts()]).toEqual(['complete', ['AAA', 'BBB'].flatMap(s => ['gross_profit', 'operating_income', 'revenue'].map(k => `${s} ${k}`))]);
});

/** AAA has a new report. What the file for gross profit answers is up to the test; the others are there. */
const oneBad = (bad: () => Response): Over => ({
  'sec.submissions': url => Response.json({ filings: { recent: url.pathname.includes('0000000001') ? { form: ['10-Q'], accessionNumber: ['0000000001-26-000010'], acceptanceDateTime: ['2026-12-28T20:05:00.000Z'], reportDate: ['2026-09-30'], primaryDocument: ['a.htm'], primaryDocDescription: ['10-Q'] } : NOTHING_NEW } }),
  'sec.concept': url => (url.pathname.endsWith('/us-gaap/GrossProfit.json') ? bad() : url.pathname.endsWith('/us-gaap/Revenues.json') ? Response.json({ units: { USD: [{ start: '2026-07-01', end: '2026-09-30', val: 5, filed: '2026-12-28', form: '10-Q', fp: 'Q3', accn: 'x' }] } }) : new Response('', { status: 404 })),
});
const held = async (): Promise<unknown[]> => (await DB.prepare('SELECT DISTINCT fact_key AS key FROM company_facts ORDER BY key').all()).results.map(r => r.key);
test.each<[string, () => Response]>([['is no JSON', () => new Response('<html>')], ['breaks SEC', () => new Response('', { status: 500 })], ['is refused', () => new Response('', { status: 400 })]])('one file that %s costs the company all its figures for two evenings, and from the third on only its own', async (_, bad) => {
  const over = oneBad(bad), kept: unknown[] = [];
  for (const day of ['2026-12-28', '2026-12-29', '2026-12-30']) { const got = await evening(day, { over }); kept.push([await held(), got.jobs['facts of AAA']!.note, got.status]); }
  const none = [[], 'the facts of AAA did not all come, so none is kept', 'degraded'];
  expect(kept).toEqual([none, none, [['revenue'], 'AAA without GrossProfit, which failed on 3 evenings running', 'degraded']]);
  expect((await evening('2026-12-31', { over })).names).not.toContain('facts of AAA'); // held now, and the evening is whole again
});
test('a file that fails each evening in another way, or was read well on one of them, is not given up', async () => {
  for (const [day, status] of [['2026-12-28', 500], ['2026-12-29', 503], ['2026-12-30', 500]] as const) await evening(day, { over: oneBad(() => new Response('', { status })) });
  expect(await held()).toEqual([]);
  expect((await evening('2026-12-31', { over: oneBad(() => new Response('', { status: 404 })) })).status).toBe('complete');
  expect(await held()).toEqual(['revenue']);
});

// ---- when a provider is down (DAT-005) ----
const PROVIDERS: Record<string, RegExp> = { alpaca: /^alpaca\./, finnhub: /^finnhub\./, sec: /^sec\./, coingecko: /^coingecko\./ };
test.each(Object.keys(PROVIDERS))('%s is down: the run goes on, says what is missing, and is degraded', async provider => {
  await evening('2026-12-28');
  const down = Object.fromEntries(Object.keys(world({}, () => 0)).filter(e => PROVIDERS[provider]!.test(e)).map(e => [e, () => new Response('', { status: 503 })])) as Over;
  const got = await evening('2026-12-29', { over: down });
  expect([got.status, got.events]).toEqual(['degraded', ['running', 'degraded']]);
  expect(got.jobs).toHaveProperty('technicals'); // the steps after it still run
  expect(Object.entries(got.jobs).filter(([step]) => step.endsWith(': dropped')).every(([, j]) => new RegExp(`^${provider}\\.`).test(j.note!))).toBe(true);
  expect(Object.values(got.jobs).some(j => j.ok === 0)).toBe(true);
  if (provider !== 'alpaca') expect(await closes('AAA', '2026-12-29', '2026-12-29')).toHaveLength(1);
});

test('a step that breaks for good: its row says so without the message, and the later steps run', async () => {
  const got = await evening('2026-12-28', {}, { thinking: [{ name: 'technicals', work: async () => { throw new TypeError('secret detail'); } }, { name: 'candidates', work: async () => ({ items: 1, dropped: 0, costMicroUsd: 0, note: null }) }] });
  expect(got.status).toBe('degraded');
  expect(got.jobs.technicals).toMatchObject({ ok: 0, note: 'gave up after its retries (TypeError)' });
  expect(got.jobs.candidates).toMatchObject({ ok: 1 });
});

test('a step that says it is not whole degrades the run, and its own note stays', async () => {
  const got = await evening('2026-12-28', {}, { thinking: [{ name: 'research', work: async () => ({ items: 0, dropped: 3, costMicroUsd: 0, note: 'nobody was asked', whole: false }) }] });
  expect([got.status, got.jobs.research]).toEqual(['degraded', { ok: 0, dropped: 3, note: 'nobody was asked' }]);
});

const twice = (s: Steps): Steps => ({ ...s, do: (name, work) => s.do(name, async () => { await work(); return work(); }) });
test('every step can run twice: the rows are the same', async () => {
  const once = await evening('2026-12-28');
  const count = async (): Promise<unknown[]> => (await DB.batch(['bars_daily', 'news_items', 'sec_filings', 'company_facts', 'earnings_events', 'coin_stats'].map(t => DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`)))).map(r => r.results[0]);
  const rows = await count();
  await DB.batch(['bars_daily', 'coin_stats'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  account += 1000; await DB.prepare('UPDATE accounts SET id = ?').bind(`acc${account}`).run();
  const again = await evening('2026-12-28', {}, { wrap: twice });
  // What is read once for each name is not read again, whichever test came first; its own test runs it twice.
  const steps = (r: Ran): string[] => Object.keys(r.jobs).filter(step => !step.startsWith('older news'));
  expect([again.status, steps(again)]).toEqual([once.status, steps(once)]);
  // A history is stored whole each time it is fetched, so only that one may hold more rows; it reads the same.
  expect((await count()).slice(1)).toEqual(rows.slice(1));
  expect(await closes('AAA', '2026-12-24', '2026-12-28')).toEqual(['2026-12-24 100', '2026-12-28 100']);
});

test('a held name that left the universe is still collected; positions that cannot be read are "not known"', async () => {
  await DB.prepare("UPDATE universe_members SET valid_to = '2026-12-01' WHERE symbol = 'BBB'").run();
  expect((await evening('2026-12-28', {}, { positions: async () => [{ symbol: 'BBB', assetClass: 'us_equity' }] })).asked.find(a => a.url.pathname === '/v2/stocks/bars')!.url.searchParams.get('symbols')).toBe('AAA,BBB');
  account += 1000; await DB.prepare('UPDATE accounts SET id = ?').bind(`acc${account}`).run();
  const got = await evening('2026-12-28', {}, { positions: async () => null });
  expect([got.status, got.jobs.positions]).toEqual(['degraded', { ok: 0, dropped: 0, note: 'not known' }]);
});

test('a holding that was never in the universe gets its price, and the run goes on', async () => {
  const got = await evening('2026-12-28', {}, { positions: async () => [{ symbol: 'ODD', assetClass: 'us_equity' }, { symbol: 'ODD/USD', assetClass: 'crypto' }] });
  expect(got.status).toBe('complete');
  expect([await closes('ODD', '2026-12-28', '2026-12-28'), await closes('ODD/USD', '2026-12-28', '2026-12-28')]).toEqual([['2026-12-28 100'], ['2026-12-28 100']]);
});

test('an evening over 20 minutes says so, with the wait for prices apart', async () => {
  const note = (): Promise<string | null> => DB.prepare("SELECT note FROM run_events WHERE run_id = ? AND status <> 'running'").bind(`daily-acc${account}-2026-12-28`).first<string>('note');
  const waited = (): Promise<number | null> => DB.prepare("SELECT items FROM job_runs WHERE run_id = ? AND step = 'waiting for prices'").bind(`daily-acc${account}-2026-12-28`).first<number>('items');
  await evening('2026-12-28');
  expect([await waited(), await note()]).toEqual([5, null]);
  account += 1000; await DB.prepare('UPDATE accounts SET id = ?').bind(`acc${account}`).run();
  await DB.batch(['bars_daily', 'raw_fetches'].map(t => DB.prepare(`DELETE FROM ${t}`))); // the clock goes back, so what was asked must go too
  await evening('2026-12-28', { has: (s, d, feed) => !(s === 'BBB' && d === '2026-12-28' && feed === 'sip') });
  expect(await waited()).toBe(25);
  expect(await note()).toMatch(/^not whole: prices 5; over 20 minutes \(\d\d\), waited 25 minutes for prices$/);
});

test('a run for any day but today and yesterday is refused, and leaves nothing behind', async () => {
  for (const startAt of ['2026-12-30T21:15:00Z', '2026-12-27T21:15:00Z', '2027-01-10T21:15:00Z']) {
    const got = await evening('2026-12-28', {}, { startAt });
    expect([got.status, got.asked.length, got.events]).toEqual(['refused', 0, []]);
  }
  expect((await evening('2026-12-28', {}, { startAt: '2026-12-29T09:00:00Z' })).status).toBe('complete'); // the morning after
  expect([mayRunFor('2026-07-02', Date.parse('2026-07-01T23:30:00Z')), mayRunFor('2026-07-03', Date.parse('2026-07-01T23:30:00Z'))]).toEqual([true, false]);
});

test("a share's bar stored before the close is replaced by the same figures after it, and is no changed past", async () => {
  await evening('2026-12-28');
  const bar = (fetchedAt: string, close: string): Parameters<typeof addBars>[1][number] => ({ symbol: 'AAA', sessionDate: '2026-12-29', open: '100', high: '100', low: close, close, volume: '1', source: 'sip', rawId: 'r', fetchedAt });
  await addBars(DB, [bar('2026-12-29T18:00:00.000Z', '100')]);
  await addBars(DB, [bar('2026-12-29T18:30:00.000Z', '90')]);
  const got = await evening('2026-12-29');
  expect(got.names.some(n => n.startsWith('history'))).toBe(false);
  const [now] = await barsAsOf(DB, ['AAA'], '2026-12-29', '2026-12-29', '2026-12-30T00:00:00Z');
  expect(now).toMatchObject({ close: '100' });
  expect(now!.fetchedAt >= '2026-12-29T21:00:00.000Z').toBe(true);
  // Equal figures alone: stored again once after the close, and not a third time.
  const same = (at: string): ReturnType<typeof addBars> => addBars(DB, [{ ...bar(at, '100'), symbol: 'ZZZ' }]);
  expect([(await same('2026-12-29T20:59:59.999Z')).added, (await same('2026-12-29T20:59:59.999Z')).added, (await same('2026-12-29T21:00:00.000Z')).added, (await same('2026-12-29T21:30:00.000Z')).added]).toEqual([1, 0, 1, 0]);
});

test('without a universe the run fails and says why', async () => {
  await DB.prepare('DELETE FROM universe_members').run();
  const got = await evening('2026-12-28');
  expect([got.status, got.events, got.asked.length]).toEqual(['failed', ['running', 'failed'], 1]);
});

// ---- the clock (ARC-002, ARC-003) ----
test('of the two crons one counts, in winter and in summer, and on the days the clocks change', () => {
  const both = (d: string): (string | null)[] => ['20:15', '21:15'].map(t => runDate(Date.parse(`${d}T${t}:00Z`), '21:15'));
  expect(both('2026-12-29')).toEqual([null, '2026-12-29']);
  expect(both('2026-07-01')).toEqual(['2026-07-01', null]);
  expect(both('2027-03-28')).toEqual(['2027-03-28', null]);
  expect(both('2026-10-25')).toEqual([null, '2026-10-25']);
  expect(london(Date.parse('2026-07-01T23:30:00Z'))).toEqual({ date: '2026-07-02', time: '00:30' });
});

test('a day has one run however often it is started, and none on sample data', async () => {
  const ids = new Set<string>();
  const DAILY_RUN = { create: async ({ id }: { id: string }) => { if (ids.has(id)) throw new Error('taken'); ids.add(id); }, get: async (id: string) => { if (!ids.has(id)) throw new Error('none'); return {}; } } as unknown as NonNullable<Env['DAILY_RUN']>;
  const at = Date.parse('2026-12-29T21:15:00Z');
  const live = makeEnv({ DATA_SOURCE: 'live', DAILY_RUN });
  expect([await startDaily(live, at), await startDaily(live, at), await startDaily(live, at - 3_600_000)]).toEqual(['started', 'exists', 'not now']);
  expect([...ids]).toEqual(['daily-2026-12-29']);
  expect(await startDaily(makeEnv({ DAILY_RUN }), at)).toBe('off');
  const broken = { create: async () => { throw new Error('down'); }, get: async () => { throw new Error('none'); } } as unknown as NonNullable<Env['DAILY_RUN']>;
  await expect(startDaily(makeEnv({ DATA_SOURCE: 'live', DAILY_RUN: broken }), at)).rejects.toThrow('down');
});

// ---- the figures in the requirements' own words ----
const starts = (r: Ran, path: string, coin = false): string[] => r.asked.filter(a => a.url.pathname === path && a.url.searchParams.get('symbols')!.includes('/') === coin).map(a => a.url.searchParams.get('start')!.slice(0, 10)).sort();
test('the first history is 500 sessions of a share and 700 days of a coin', async () => {
  const got = await evening('2026-12-28', { from: '2024-01-01' });
  const sessions = days('2024-01-01', '2026-12-28').filter(isSession);
  expect(starts(got, '/v2/stocks/bars')[0]).toBe(sessions.at(-500));
  expect((await closes('AAA', '2024-01-01', '2026-12-28')).length).toBe(500);
  expect(starts(got, '/v1beta3/crypto/us/bars', true)[0]).toBe(days('2024-01-01', '2026-12-27').at(-700));
  expect((await closes('BTC/USD', '2024-01-01', '2026-12-27')).length).toBe(700);
});
test('the prices end 16 minutes ago; when the plan refuses the full feed, the other one is used after 20 minutes', async () => {
  const bars = world({}, () => 0)['alpaca.stock_bars']!;
  await evening('2026-12-28');
  const got = await evening('2026-12-29', { over: { 'alpaca.stock_bars': url => (url.searchParams.get('feed') === 'sip' ? new Response('', { status: 403 }) : bars(url)) } });
  const asked = got.asked.filter(a => a.url.pathname === '/v2/stocks/bars');
  // The fund's call waits its turn behind another, which moves it by a moment.
  expect(new Set(asked.filter(a => a.url.searchParams.get('feed') === 'sip' && a.url.searchParams.get('symbols') !== 'SPY').map(a => a.at - Date.parse(a.url.searchParams.get('end')!)))).toEqual(new Set([16 * 60_000]));
  const other = asked.find(a => a.url.searchParams.get('feed') === 'iex')!;
  expect(other.at - asked[0]!.at).toBeGreaterThanOrEqual(20 * 60_000);
  expect((await barsAsOf(DB, ['AAA'], '2026-12-29', '2026-12-29', '2027-01-01T00:00:00Z')).map(b => b.source)).toEqual(['iex']);
});
test('a stored row points back to the answer it came from, and that to the file', async () => {
  await evening('2026-12-28', { over: {
    'alpaca.news': () => Response.json({ next_page_token: null, news: [{ id: 7, headline: 'AAA opens a site', summary: 'It opened.', author: 'A Writer', source: 'benzinga', created_at: '2026-12-28T12:00:00Z', updated_at: '2026-12-28T12:30:00Z', symbols: ['AAA'], url: 'https://news.example/7', images: [{ size: 'thumb', url: 'https://news.example/7.jpg' }] }] }),
  } });
  for (const [table, endpoint] of [['bars_daily', 'alpaca.stock_bars'], ['news_items', 'alpaca.news'], ['coin_stats', 'coingecko.markets']] as const) {
    const raw = await DB.prepare(`SELECT r.provider, r.endpoint, r.params_hash AS hash, r.status, r.r2_key AS key FROM ${table} t JOIN raw_fetches r ON r.id = t.raw_id ORDER BY r.endpoint DESC LIMIT 1`).first<{ provider: string; endpoint: string; hash: string; status: number; key: string }>();
    expect([`${raw!.provider}.${raw!.endpoint.replace(/^.*\./, '')}`, raw!.status], table).toEqual([endpoint, 200]);
    expect(raw!.hash).toMatch(/^[0-9a-f]{16,}$/);
    expect(await bindings.RAW.head(raw!.key), table).not.toBeNull();
  }
  expect(await DB.prepare("SELECT provider_id, headline, summary, author, source, url, image_url, published_at FROM news_items WHERE provider = 'alpaca'").first()).toEqual({ provider_id: '7', headline: 'AAA opens a site', summary: 'It opened.', author: 'A Writer', source: 'benzinga', url: 'https://news.example/7', image_url: 'https://news.example/7.jpg', published_at: '2026-12-28T12:00:00.000Z' });
});
test('an evening without a story about any coin says so on record, and one with a story, or whose news did not come, does not', async () => {
  const with_ = (symbols: string[]): Over => ({ 'alpaca.news': () => Response.json({ next_page_token: null, news: [{ id: 9, headline: 'Something happened', summary: 'It did.', author: 'A Writer', source: 'benzinga', created_at: '2026-12-28T12:00:00Z', updated_at: '2026-12-28T12:00:00Z', url: 'https://news.example/9', images: [], symbols }] }) });
  const says = 'NO NEWS OF ANY COIN in 3 days, out of 1';
  expect((await evening('2026-12-27', { over: { 'alpaca.news': () => new Response('', { status: 403 }) } })).jobs['news']!.note).not.toContain(says);
  const silent = await evening('2026-12-28', { over: with_(['AAA']) });
  expect(silent.jobs['news']).toMatchObject({ ok: 1, note: `${says}; stories: 1, about 1 of 2 shares` });
  expect((await evening('2026-12-29', { over: with_(['BTCUSD']) })).jobs['news']!.note ?? '').not.toContain(says);
});
test('a name with a story two days ago is not asked about elsewhere; one whose last was four days ago is, for three days', async () => {
  const story = (id: number, symbol: string, at: string): object => ({ id, headline: `${symbol} opens a site`, summary: '', author: '', source: 'benzinga', created_at: at, updated_at: at, symbols: [symbol], url: `https://news.example/${id}`, images: [] });
  const got = await evening('2026-12-28', { over: { 'alpaca.news': () => Response.json({ next_page_token: null, news: [story(1, 'AAA', '2026-12-26T21:30:00Z'), story(2, 'BBB', '2026-12-24T21:00:00Z')] }) } });
  const asked = got.asked.filter(a => a.url.pathname.endsWith('/company-news'));
  expect(asked.map(a => [a.url.searchParams.get('symbol'), a.url.searchParams.get('from'), a.url.searchParams.get('to')])).toEqual([['BBB', '2026-12-25', '2026-12-28']]);
});
const filed = (forms: string[]): Over => ({
  'sec.submissions': url => Response.json({ filings: { recent: url.pathname.includes('0000000001') ? { form: forms, accessionNumber: forms.map((_, k) => `0000000001-26-0000${10 + k}`), acceptanceDateTime: forms.map((_, k) => `2026-12-28T1${k}:05:00.000Z`), reportDate: forms.map(() => '2026-09-30'), primaryDocument: forms.map(() => 'a.htm'), primaryDocDescription: forms } : NOTHING_NEW } }),
});
test('each of the six forms becomes a news item with its form as the kind and a link', async () => {
  const forms = ['8-K', '10-Q', '10-K', '6-K', '20-F', '40-F'];
  await evening('2026-12-28', { over: filed([...forms, 'S-1']) });
  const items = await newsAsOf(DB, ['AAA'], '2026-12-28T00:00:00Z', '2026-12-29T00:00:00Z');
  expect(items.map(n => n.kind).sort()).toEqual([...forms].sort());
  expect(items.every(n => /^https:\/\/www\.sec\.gov\/Archives\//.test(n.url))).toBe(true);
});
test('ADR-024: the evening keeps an 8-K\'s numbers, and that a list was read, also of a company with nothing new; one that did not answer is not read', async () => {
  const reads = async (): Promise<unknown[]> => (await DB.prepare("SELECT symbol, files FROM list_reads WHERE list = 'filings' ORDER BY symbol").all()).results.map(r => Object.values(r));
  const one = filed(['8-K'])['sec.submissions']!, items: FakeAnswer = async url => { const all = await (await one(url)).json<{ filings: { recent: Record<string, unknown> } }>(); if ((all.filings.recent.form as unknown[]).length) all.filings.recent.items = ['1.03,9.01']; return Response.json(all); };
  await evening('2026-12-28', { over: { 'sec.submissions': items } });
  expect([await reads(), await DB.prepare('SELECT items FROM sec_filings').first('items')]).toEqual([[['AAA', '8-K'], ['BBB', '8-K']], '1.03,9.01']);
  await evening('2026-12-29', { over: { 'sec.submissions': url => (url.pathname.includes('0000000001') ? new Response('', { status: 404 }) : one(url)) } });
  expect(await reads()).toEqual([['AAA', '8-K'], ['BBB', '8-K'], ['BBB', '8-K']]);
});
test('ADR-024: when it is not known of many shares whether they told the SEC of something grave, the evening says so to the Owner and on record', async () => {
  await DB.batch(['CCC', 'DDD'].map(s => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, 'us_equity', 'us', 1, '1', '2026-01-01')").bind(s)));
  const tickers: FakeAnswer = () => Response.json(Object.fromEntries(['AAA', 'BBB', 'CCC', 'DDD'].map((ticker, k) => [k, { cik_str: k + 1, ticker }])));
  // Each has an 8-K, and not one has a number: as if the field stood elsewhere.
  const one = (url: URL): object => ({ form: ['8-K'], accessionNumber: [`${/\d{10}/.exec(url.pathname)![0]}-26-000010`], acceptanceDateTime: ['2026-12-28T10:05:00.000Z'], reportDate: [''], primaryDocument: ['a.htm'], primaryDocDescription: ['8-K'] });
  const got = await evening('2026-12-28', { over: { 'sec.tickers': tickers, 'sec.submissions': url => Response.json({ filings: { recent: one(url) } }) } });
  expect([got.status, got.jobs['event numbers']]).toEqual(['degraded', { ok: 0, dropped: 4, note: 'not known whether they told the SEC of something grave, so not bought: AAA, BBB, CCC, DDD' }]);
  expect(await DB.prepare("SELECT body FROM notifications WHERE kind = 'run_problem' AND body LIKE '%reviewed%' AND account_id = ?").bind(`acc${account}`).first('body')).toContain("Not whole: the SEC's event numbers, so the shares without them are not bought");
  const well = await evening('2026-12-29', { over: { 'sec.tickers': tickers, 'sec.submissions': url => Response.json({ filings: { recent: url.pathname.endsWith('4.json') ? { form: [] } : NOTHING_NEW } }) } });
  expect(well.jobs['event numbers']).toMatchObject({ ok: 1, dropped: 1 }); // read again, and the numbers are there; one has a list that doesn't say
});
test('ADR-024: a name is known while its newest answer is whole and at most three days old', async () => {
  const at = Date.parse('2026-12-29T21:30:00Z'), DAY = 86_400_000, read = (ms: number): { rawId: string; fetchedAt: string } => ({ rawId: 'r', fetchedAt: new Date(at - ms).toISOString() });
  const missing = async (): Promise<number> => (await eventNumbers({ db: DB, client: null as never, now: () => at }, ['AAA', 'BBB', 'CCC'])).dropped;
  await addFilingRead(DB, 'AAA', '8-K', read(3 * DAY)); await addFilingRead(DB, 'BBB', '6-K', read(0));
  expect(await missing()).toBe(1); // CCC was never read
  await addFilingRead(DB, 'CCC', '8-K', read(3 * DAY + 1));
  expect(await missing()).toBe(1); // too long ago
  await addFilingRead(DB, 'AAA', null, read(1000)); // an 8-K in it could not be read
  expect(await missing()).toBe(2);
  await addFilingRead(DB, 'AAA', '8-K', read(0)); await addFilingRead(DB, 'CCC', '8-K', read(0));
  expect(await missing()).toBe(0);
});
test.each([['10-K', true], ['10-Q', true], ['20-F', true], ['40-F', true], ['8-K', false], ['6-K', false]])('a new %s asks for the company\'s facts: %s', async (form, asks) => {
  const got = await evening('2026-12-28', { over: filed([form]) });
  expect(got.names.includes('facts of AAA')).toBe(asks);
  expect(got.asked.some(a => a.url.pathname.includes('companyfacts'))).toBe(false); // never the whole company's file
});
test("SEC's list of companies is read again on the first of the month, and on no other day once every id is known", async () => {
  const of = (cik: string): object => ({ form: ['8-K'], items: ['8.01'], accessionNumber: [`${cik}-26-000010`], acceptanceDateTime: ['2026-12-28T10:05:00.000Z'], reportDate: ['2026-09-30'], primaryDocument: ['a.htm'], primaryDocDescription: ['8-K'] });
  const over: Over = { 'sec.submissions': url => Response.json({ filings: { recent: of(/\d{10}/.exec(url.pathname)![0]) } }) };
  const lists = async (d: string): Promise<number> => (await evening(d, { over })).asked.filter(a => a.url.pathname.includes('company_tickers')).length;
  expect([await lists('2026-12-31'), await lists('2027-01-01'), await lists('2027-01-02')]).toEqual([1, 1, 0]);
});
test('earnings dates are asked for the next 30 days in one call, and coin figures once', async () => {
  const got = await evening('2026-12-28');
  const calls = got.asked.filter(a => a.url.pathname.endsWith('/calendar/earnings'));
  expect(calls.map(a => a.url.searchParams.get('to'))).toEqual(['2027-01-27']);
  expect(got.asked.filter(a => a.url.hostname.includes('coingecko'))).toHaveLength(1);
});
test('every name gets its weekly look once in seven days, and one that has just reported at once', async () => {
  const names = Array.from({ length: 20 }, (_, k) => `N${k}`), week = days('2027-01-04', '2027-01-10');
  const on = (d: string): Promise<string[]> => sweepToday({ db: DB, client: null as never, now: () => Date.parse(`${d}T21:30:00Z`) }, names, d);
  const all = (await Promise.all(week.map(on))).flat();
  expect(all.sort()).toEqual([...names].sort());
  const other = 'N3', quiet = (await Promise.all(week.map(async d => [d, (await on(d)).includes(other)] as const))).find(([, has]) => !has)![0];
  await DB.prepare("INSERT INTO earnings_events (id, symbol, event_date, hour, raw_id, fetched_at) VALUES ('e', ?, ?, 'amc', 'r', ?)").bind(other, quiet, `${quiet}T20:00:00.000Z`).run();
  expect(await on(quiet)).toContain(other);
});
test("a step's row holds when it began and ended, how many, and what it cost", async () => {
  const got = await evening('2026-12-28', {}, { thinking: [{ name: 'technicals', work: async () => ({ items: 3, dropped: 2, costMicroUsd: 7, note: 'two had no price' }) }] });
  const row = await DB.prepare("SELECT started_at, finished_at, ok, items, dropped, cost_micro_usd, note FROM job_runs WHERE run_id = ? AND step = 'technicals'").bind(`daily-acc${account}-2026-12-28`).first<{ started_at: string; finished_at: string }>();
  expect(row).toMatchObject({ ok: 1, items: 3, dropped: 2, cost_micro_usd: 7, note: 'two had no price' });
  expect(row!.started_at <= row!.finished_at && Date.parse(row!.started_at) >= got.asked.at(-1)!.at).toBe(true);
});
test('a run that was cut off goes on where it stopped: what is done is not done again, and it is one run', async () => {
  const kept = new Map<string, unknown>(), again: string[] = [];
  let stuck = (): void => undefined;
  const reached = new Promise<void>(done => { stuck = done; });
  // The machine goes away in the middle of "news": that step never answers.
  void evening('2026-12-28', {}, { wrap: s => ({ ...s, do: async (name, work) => { if (name === 'news') { stuck(); return new Promise(() => undefined); } const v = await s.do(name, work); kept.set(name, v); return v; } }) });
  await reached;
  const got = await evening('2026-12-28', {}, { wrap: s => ({ ...s, do: async <T>(name: string, work: () => Promise<T>) => { if (kept.has(name)) return kept.get(name) as T; again.push(name); return s.do(name, work); } }) });
  expect(again[0]).toBe('news');
  expect(got.asked.some(a => /\/(calendar|bars)$/.test(a.url.pathname) && a.url.hostname === 'data.alpaca.markets' && a.url.pathname.includes('stocks'))).toBe(false);
  expect([got.status, got.events]).toEqual(['complete', ['running', 'complete']]);
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM runs WHERE account_id = ?').bind(`acc${account}`).first('n')).toBe(1);
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM (SELECT step FROM job_runs WHERE run_id = ? GROUP BY step HAVING COUNT(*) > 1)").bind(`daily-acc${account}-2026-12-28`).first('n')).toBe(0);
});

test('INT-071: a whole evening reads none of the official notices: it is the same when their table is not there', async () => {
  await DB.exec('DROP TABLE intel_notices');
  await evening('2026-12-28');
  const got = await evening('2026-12-29'), { note } = await endOf('2026-12-29');
  expect([got.status, note]).toEqual(['complete', null]);
});
test('INT-077: a whole evening reads none of the newsroom\'s tables and makes none of its calls: it is the same when they are not there', async () => {
  for (const t of (await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'intel\\_news\\_%' ESCAPE '\\'").all<{ name: string }>()).results) await DB.exec(`DROP TABLE ${t.name}`);
  await evening('2026-12-28');
  const got = await evening('2026-12-29'), { note } = await endOf('2026-12-29');
  expect([got.status, note]).toEqual(['complete', null]);
  expect((await DB.prepare("SELECT id FROM ai_spend WHERE id LIKE 'intel:newsroom:%'").all()).results).toEqual([]);
});
