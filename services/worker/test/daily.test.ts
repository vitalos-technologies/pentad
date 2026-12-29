// ARC-001 to 004, ENG-070, DAT-004, DAT-005, DAT-011 to 013, DAT-021, DAT-022: the evening run on fakes, from the clock to the last row.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import type { Env } from '../src/env.ts';
import type { Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { mergeStories, pricesReadyAt } from '../src/run/collect.ts';
import type { Run } from '../src/pipeline/run.ts';
import { dailyRun, type DailyDeps, type Steps } from '../src/run/daily.ts';
import { london, mayRunFor, runDate } from '../src/run/schedule.ts';
import { startDaily } from '../src/run/workflow.ts';
import { addBars, barsAsOf } from '../src/storage/bars.ts';
import { newsAsOf } from '../src/storage/news.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB;
/** Journal rows cannot be removed, so each test runs under an account of its own. */
let account = 0;
const TABLES = ['universe_members', 'raw_fetches', 'bars_daily', 'news_items', 'news_symbols', 'sec_filings', 'company_facts', 'earnings_events', 'analyst_recs', 'coin_stats', 'accounts'];
beforeEach(async () => {
  await DB.batch(TABLES.map(t => DB.prepare(`DELETE FROM ${t}`)));
  account++;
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
interface World { price?: (symbol: string, d: string) => number; closed?: string[]; over?: Over; has?: (symbol: string, d: string, feed: string | null, now: number) => boolean }

const world = ({ price = () => 100, closed = [], over = {}, has = () => true }: World, now: () => number): Over => {
  const bars = (coins: boolean): FakeAnswer => url => {
    const q = url.searchParams;
    const [from, to] = [q.get('start')!.slice(0, 10), q.get('end')!.slice(0, 10)];
    const listed = days(from < '2026-10-01' ? '2026-10-01' : from, to).filter(d => coins || (isSession(d) && !closed.includes(d)));
    return Response.json({ next_page_token: null, bars: Object.fromEntries(q.get('symbols')!.split(',').map(s => [s, listed.filter(d => has(s, d, q.get('feed'), now())).map(d => { const c = price(s, d); return { t: `${d}T${coins ? '00' : d < '2026-11-01' ? '04' : '05'}:00:00Z`, o: c, h: c, l: c, c, v: 1 }; })])) });
  };
  return {
    'alpaca.calendar': url => Response.json(days('2026-10-01', url.searchParams.get('end')!).filter(d => isSession(d) && !closed.includes(d)).map(date => ({ date, open: '09:30', close: '16:00' }))),
    'alpaca.stock_bars': bars(false), 'alpaca.coin_bars': bars(true),
    'alpaca.corporate_actions': () => Response.json({ corporate_actions: {}, next_page_token: null }),
    'alpaca.news': () => Response.json({ news: [], next_page_token: null }),
    'finnhub.company_news': () => Response.json([]), 'finnhub.earnings_calendar': () => Response.json({ earningsCalendar: [] }), 'finnhub.earnings': () => Response.json([]), 'finnhub.recommendations': () => Response.json([]),
    'coingecko.markets': () => Response.json([{ symbol: 'btc', market_cap: 9e11, circulating_supply: 1 }]),
    'sec.tickers': () => Response.json({ 0: { cik_str: 1, ticker: 'AAA' }, 1: { cik_str: 2, ticker: 'BBB' } }),
    'sec.submissions': () => Response.json({ filings: { recent: { form: [] } } }), 'sec.concept': () => new Response('', { status: 404 }),
    ...over,
  };
};

interface Ran { status: string; names: string[]; slept: string[]; asked: { url: URL; at: number }[]; run: Run | null; jobs: Record<string, { ok: number; dropped: number; note: string | null }>; events: string[] }
const evening = async (londonDate: string, w: World = {}, more: Partial<DailyDeps> & { startAt?: string; wrap?: (s: Steps) => Steps } = {}): Promise<Ran> => {
  let now = Date.parse(more.startAt ?? `${londonDate}T21:15:00Z`);
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const names: string[] = [], slept: string[] = [], asked: Ran['asked'] = [];
  const fake = fakeProviders(world(w, () => now));
  const kept = new Map<string, unknown>();
  let steps: Steps = {
    do: async (name, work) => { expect(kept.has(name), `two steps are called ${name}`).toBe(false); names.push(name); const got = structuredClone(await work()); expect(JSON.stringify(got ?? null).length).toBeLessThan(500_000); kept.set(name, got); now += 1000; return got; },
    sleepUntil: async (name, at) => { slept.push(`${name} ${at}`); now = Math.max(now, Date.parse(at)); },
  };
  if (more.wrap) steps = more.wrap(steps);
  let run: Run | null = null;
  const { runId, status } = await dailyRun({ env: makeEnv(), londonDate, positions: async () => [], options: { clock, random: () => 0, transport: r => { asked.push({ url: new URL(r.url), at: now }); return fake(r); } }, ...more, steps, thinking: more.thinking ?? [{ name: 'technicals', work: async r => { run = r; return { items: 1, dropped: 0, costMicroUsd: 7, note: null }; } }] });
  const rows = (await DB.prepare('SELECT step, ok, dropped, note FROM job_runs WHERE run_id = ? ORDER BY rowid').bind(runId).all<{ step: string; ok: number; dropped: number; note: string | null }>()).results;
  const events = (await DB.prepare('SELECT status FROM run_events WHERE run_id = ? ORDER BY rowid').bind(runId).all<{ status: string }>()).results.map(e => e.status);
  return { status, names, slept, asked, run, events, jobs: Object.fromEntries(rows.map(({ step, ...r }) => [step, r])) };
};
const closes = async (symbol: string, from: string, to: string): Promise<string[]> => (await barsAsOf(DB, [symbol], from, to, '2027-12-31T00:00:00Z')).map(b => `${b.sessionDate} ${b.close}`);

test('a first evening: everything is fetched, every step has its row, and the run is complete', async () => {
  const got = await evening('2026-12-28');
  expect([got.status, got.events]).toEqual(['complete', ['running', 'complete']]);
  expect(Object.values(got.jobs).every(j => j.ok === 1)).toBe(true);
  for (const step of ['calendar', 'prices 1', 'price changes', 'coin days', 'history of shares 1', 'history of coins 1', 'gaps in shares', 'news', 'backup news 1', 'company ids', 'filings 1', 'events', 'coin prices', 'technicals']) expect(got.jobs, step).toHaveProperty([step]);
  expect(await DB.prepare('SELECT us_session_date, universe_version, account_id FROM runs WHERE id = ?').bind(`daily-acc${account}-2026-12-28`).first()).toEqual({ us_session_date: '2026-12-28', universe_version: 'v1', account_id: `acc${account}` });
  expect(got.run).toMatchObject({ londonDate: '2026-12-28', usSession: '2026-12-28', coinSession: '2026-12-27', universeVersion: 'v1' });
  expect((await closes('AAA', '2026-10-01', '2026-12-28')).length).toBe(days('2026-10-01', '2026-12-28').filter(isSession).length);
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
  expect(got.slept[0]).toBe('wait for the close 2026-12-28T21:20:00.000Z');
  const first = got.asked.find(a => a.url.pathname === '/v2/stocks/bars')!;
  expect(Date.parse(first.url.searchParams.get('end')!)).toBeGreaterThan(Date.parse('2026-12-28T21:00:00Z'));
  expect(first.at - Date.parse(first.url.searchParams.get('end')!)).toBeGreaterThanOrEqual(15 * 60_000);
  expect(pricesReadyAt('2026-12-24T18:00:00.000Z')).toBe('2026-12-24T18:20:00.000Z');
});

test("today's bar is late for one name: it is asked for again for 20 minutes, then taken from the other feed", async () => {
  const late: World = { has: (s, d, feed) => !(s === 'BBB' && d === '2026-12-28' && feed === 'sip') };
  const got = await evening('2026-12-28', late);
  expect(got.names.filter(n => /^prices /.test(n))).toEqual(['prices 1', 'prices 2', 'prices 3', 'prices 4', 'prices 5', 'prices from one exchange']);
  const today = async (symbol: string, d: string): Promise<(string | undefined)[]> => (await barsAsOf(DB, [symbol], d, d, '2027-01-01T00:00:00Z')).map(b => b.source);
  expect([await today('AAA', '2026-12-28'), await today('BBB', '2026-12-28')]).toEqual([['sip'], ['iex']]);
  expect(got.asked.filter(a => a.url.searchParams.get('feed') === 'iex').map(a => a.url.searchParams.get('symbols'))).toEqual(['BBB']);
  expect(Date.parse(got.slept.at(-1)!.split(' ').at(-1)!) - Date.parse('2026-12-28T21:20:00Z')).toBeGreaterThanOrEqual(20 * 60_000);
  // The consolidated bar takes its place the evening after, and that is not taken for a changed past.
  const next = await evening('2026-12-29');
  expect(next.names.some(n => n.startsWith('history'))).toBe(false);
  expect(await today('BBB', '2026-12-28')).toEqual(['sip']);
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
  // Two shares' new day, the coin's running one, and its day that has ended since: the same figures, but now they are a close.
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM bars_daily').first<number>('n') as number - before!).toBe(4);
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

test('a dividend on its ex-date fetches the history again, once', async () => {
  await evening('2026-12-28');
  const dividend: World = { over: { 'alpaca.corporate_actions': () => Response.json({ corporate_actions: { cash_dividends: [{ symbol: 'BBB', ex_date: '2026-12-29', process_date: '2027-01-14' }] }, next_page_token: null }) } };
  expect((await evening('2026-12-29', dividend)).names).toContain('history of shares 1');
  expect((await evening('2026-12-30', dividend)).names).not.toContain('history of shares 1');
});

test("a coin's bar from a day that was still running is replaced, and is not taken for a changed past", async () => {
  await evening('2026-12-28', { price: (s, d) => (s === 'BTC/USD' && d === '2026-12-28' ? 90 : 100) });
  const got = await evening('2026-12-29', { price: (s, d) => (s === 'BTC/USD' && d === '2026-12-28' ? 95 : 100) });
  expect(got.names).not.toContain('history of coins 1');
  expect(await closes('BTC/USD', '2026-12-27', '2026-12-29')).toEqual(['2026-12-27 100', '2026-12-28 95', '2026-12-29 100']);
});

test('the US market is closed: coins only, the shares keep their last bar, and the run says so', async () => {
  const got = await evening('2026-12-27');
  expect(got.run).toMatchObject({ usSession: null, coinSession: '2026-12-26' });
  expect(got.names.some(n => /^prices/.test(n))).toBe(false);
  expect(got.jobs.calendar!.note).toBe('the US market is closed today');
  expect((await DB.prepare('SELECT us_session_date FROM runs WHERE id = ?').bind(`daily-acc${account}-2026-12-27`).first())).toEqual({ us_session_date: null });
  expect(got.status).toBe('complete');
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
  const at = await DB.prepare("SELECT MAX(started_at) AS at FROM job_runs WHERE step = 'news' AND run_id LIKE ?").bind(`daily-acc${account}-%`).first<string>('at');
  expect(Date.parse(from(await evening('2026-12-29')))).toBeGreaterThanOrEqual(Date.parse(at!) - 3_600_000);
});

test('a new report becomes a filing, a news item and facts; the next evening does not ask for its facts again', async () => {
  const over: Over = {
    'sec.submissions': url => Response.json({ filings: { recent: url.pathname.includes('0000000001') ? { form: ['10-Q'], accessionNumber: ['0000000001-26-000010'], acceptanceDateTime: ['2026-12-28T20:05:00.000Z'], reportDate: ['2026-09-30'], primaryDocument: ['a.htm'], primaryDocDescription: ['10-Q'] } : { form: [] } } }),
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

test('every step can run twice: the rows are the same', async () => {
  const twice = (s: Steps): Steps => ({ ...s, do: (name, work) => s.do(name, async () => { await work(); return work(); }) });
  const once = await evening('2026-12-28');
  const count = async (): Promise<unknown[]> => (await DB.batch(['bars_daily', 'news_items', 'sec_filings', 'company_facts', 'earnings_events', 'coin_stats'].map(t => DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`)))).map(r => r.results[0]);
  const rows = await count();
  await DB.batch(['bars_daily', 'coin_stats'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  account += 1000; await DB.prepare('UPDATE accounts SET id = ?').bind(`acc${account}`).run();
  const again = await evening('2026-12-28', {}, { wrap: twice });
  expect([again.status, Object.keys(again.jobs)]).toEqual([once.status, Object.keys(once.jobs)]);
  // A history is stored whole each time it is fetched, so only that one may hold more rows; it reads the same.
  expect((await count()).slice(1)).toEqual(rows.slice(1));
  expect(await closes('AAA', '2026-12-24', '2026-12-28')).toEqual(['2026-12-24 100', '2026-12-28 100']);
});

test('a held name that left the universe is still collected; positions that cannot be read are "not known"', async () => {
  await DB.prepare("UPDATE universe_members SET valid_to = '2026-12-01' WHERE symbol = 'BBB'").run();
  expect((await evening('2026-12-28', {}, { positions: async () => [{ symbol: 'BBB', assetClass: 'us_equity' }] })).asked.find(a => a.url.pathname === '/v2/stocks/bars')!.url.searchParams.get('symbols')).toBe('AAA,BBB');
  account += 1000; await DB.prepare('UPDATE accounts SET id = ?').bind(`acc${account}`).run();
  for (const positions of [async () => null, undefined]) {
    account += 1000; await DB.prepare('UPDATE accounts SET id = ?').bind(`acc${account}`).run();
    const got = await evening('2026-12-28', {}, { positions } as Partial<DailyDeps>);
    expect(got.jobs.positions).toMatchObject({ ok: 0, note: 'not known' });
    expect(got.status).toBe('degraded');
  }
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
  await DB.prepare('DELETE FROM bars_daily').run();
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
