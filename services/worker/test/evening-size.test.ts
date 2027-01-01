// DAT-004, docs/60: what one whole evening asks of each provider over the full universe, and how long it waits for them. The
// fakes answer in pages as the providers do, and every call takes 300 ms on the run's own clock. Our own computing is not timed.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import allowances from '../../../config/providers.json';
import seed from '../../../config/universe.seed.json';
import { type Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { fromNewYork } from '../src/providers/zones.ts';
import { dailyRun } from '../src/run/daily.ts';
import concepts from '../../../config/sec-concepts.json';
import wranglerText from '../wrangler.jsonc?raw';
import { withoutCause } from './causes.ts';
import { makeEnv } from './helpers.ts';
import { Watch } from './news-watch.ts';

const unitOf = (path: string): string => concepts.facts.find(f => [...f['us-gaap'], ...f['ifrs-full']].some(tag => path.endsWith(`/${tag}.json`)))!.unit;

/** What each environment lets one run ask for: here, preview and production. */
const LIMITS = [...wranglerText.matchAll(/"limits": \{ "subrequests": (\d+) \}/g)].map(m => Number(m[1])), MAY = Math.min(...LIMITS);
const DB = bindings.DB, DAY = 86_400_000, CALL_MS = 300;
const SHARES = seed.stocks.slice(0, 130), COINS = seed.coins.slice(0, 20);
const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const days = (from: string, to: string): string[] => { const all: string[] = []; for (let ms = Date.parse(from); ms <= Date.parse(to); ms += DAY) all.push(day(ms)); return all; };
const isSession = (d: string): boolean => new Date(d).getUTCDay() % 6 !== 0 && d !== '2026-12-25';
/** The period a report of this day is about. */
const reported = (today: string): string => day(Date.parse(today) - 60 * DAY);
const cik = (s: string): number => 1000 + SHARES.indexOf(s);

/** `quiet` names have no news at Alpaca, `reporting` ones filed a new report today, `paying` ones have a dividend today. */
interface Shape { quiet: number; reporting: number; paying: number }
const market = (today: string, { quiet, reporting, paying }: Shape): Partial<Record<Endpoint, FakeAnswer>> => {
  const paged = (key: string, all: [string, unknown][], size: number, url: URL): Response => {
    const from = Number(url.searchParams.get('page_token') ?? 0), page = all.slice(from, from + size), by: Record<string, unknown[]> = {};
    for (const [s, item] of page) (by[s] ??= []).push(item);
    return Response.json({ [key]: key === 'news' ? page.map(([, item]) => item) : by, next_page_token: from + size < all.length ? String(from + size) : null });
  };
  // Prices since December only. A whole history of ten names fits on one page as well, so the calls are the same and the test is quick.
  const bars = (coins: boolean): FakeAnswer => url => {
    const q = url.searchParams, start = q.get('start')!.slice(0, 10), listed = days(start < '2026-12-01' ? '2026-12-01' : start, q.get('end')!.slice(0, 10)).filter(d => coins || isSession(d));
    return paged('bars', q.get('symbols')!.split(',').flatMap(s => listed.map((d): [string, unknown] => [s, { t: coins ? `${d}T00:00:00Z` : fromNewYork(d, '00:00'), o: 100, h: 100, l: 100, c: 100, v: 1 }])), 10_000, url);
  };
  return {
    'alpaca.calendar': url => Response.json(days(url.searchParams.get('start')!, today).filter(isSession).map(date => ({ date, open: '09:30', close: '16:00' }))),
    'alpaca.stock_bars': bars(false), 'alpaca.coin_bars': bars(true),
    'alpaca.corporate_actions': () => Response.json({ corporate_actions: { cash_dividends: SHARES.slice(0, paying).map(s => ({ id: `d-${s}-${today}`, symbol: s, rate: 0.25, ex_date: today, process_date: today })) }, next_page_token: null }),
    // Five items for each name that has any.
    'alpaca.news': url => paged('news', url.searchParams.get('symbols')!.split(',').filter(s => !SHARES.slice(0, quiet).includes(s)).flatMap(s => [1, 2, 3, 4, 5].map((k): [string, unknown] => [s, { id: Number(`${cik(s) + 100}${k}`), headline: `${s} ${k} ${today}`, author: '', created_at: `${today}T14:00:00Z`, updated_at: `${today}T14:00:00Z`, summary: '', content: '', url: `https://news.example/${k}`, images: [], symbols: [s], source: 'benzinga' }])), 50, url),
    'finnhub.company_news': () => Response.json([]), 'finnhub.earnings_calendar': () => Response.json({ earningsCalendar: [] }), 'finnhub.earnings': () => Response.json([]), 'finnhub.recommendations': () => Response.json([]),
    'coingecko.markets': () => Response.json(COINS.map(s => ({ symbol: s.split('/')[0]!.toLowerCase(), market_cap: 9e11, circulating_supply: 1 }))),
    'fred.release_dates': url => Response.json({ release_dates: [{ release_id: Number(url.searchParams.get('release_id')), date: '2027-01-29' }] }),
    'sec.tickers': () => Response.json(Object.fromEntries(SHARES.map((s, k) => [k, { cik_str: cik(s), ticker: s.replace('.', '-') }]))),
    'sec.submissions': url => {
      const k = Number(/CIK0*(\d+)/.exec(url.pathname)![1]) - 1000, one = (n: string, filed: string, period: string): string[] => [`${String(k + 1000).padStart(10, '0')}-26-${n}`, filed, period];
      const all = [...(k < reporting ? [one(today.slice(2).replaceAll('-', ''), today, reported(today))] : []), one('000001', '2026-10-30', '2026-09-30')];
      return Response.json({ filings: { recent: { form: all.map(() => '10-Q'), accessionNumber: all.map(a => a[0]), filingDate: all.map(a => a[1]), acceptanceDateTime: all.map(a => `${a[1]}T12:00:00.000Z`), reportDate: all.map(a => a[2]), primaryDocument: all.map(() => 'a.htm'), primaryDocDescription: all.map(() => '10-Q') } } });
    },
    'sec.concept': url => Response.json({ units: { [unitOf(url.pathname)]: ['2026-09-30', reported(today)].map(end => ({ start: day(Date.parse(end) - 91 * DAY), end, val: 5, accn: '0000001000-26-000001', fy: 2026, fp: 'Q3', form: '10-Q', filed: end === '2026-09-30' ? '2026-10-30' : today })) } }),
  };
};

/** Counts what Cloudflare counts as a request beside the providers' answers: each trip to D1, a batch being one, and each to R2. */
let trips = 0;
const REAL = Symbol('the statement itself');
const counted = (s: D1PreparedStatement): D1PreparedStatement => new Proxy(s, { get: (t, k) => {
  if (k === REAL) return t;
  if (k === 'bind') return (...values: unknown[]) => counted(t.bind(...values));
  const own = Reflect.get(t, k) as (...a: unknown[]) => unknown;
  return (...a: unknown[]) => { trips++; return own.apply(t, a); };
} });
const watchedDB = new Proxy(DB, { get: (t, k) => {
  if (k === 'prepare') return (sql: string) => counted(t.prepare(sql));
  if (k === 'batch') return (all: D1PreparedStatement[]) => { trips++; return t.batch(all.map(s => (s as unknown as Record<symbol, D1PreparedStatement>)[REAL]!)); };
  return (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t);
} });
/** And nothing of an evening goes near what the news page fetches for itself (CMP-015). */
const newsPage = new Watch(bindings.RAW);
const watchedRAW = new Proxy(newsPage.RAW, { get: (t, k) => (...a: unknown[]) => { trips++; return (Reflect.get(t, k) as (...a: unknown[]) => unknown).apply(t, a); } });

interface Size { status: string; calls: Record<string, number>; busiest: Record<string, number>; minutes: number; steps: number; /** Everything Cloudflare counts. */ requests: number }
async function evening(today: string, shape: Shape): Promise<Size> {
  const start = Date.parse(`${today}T21:15:00Z`), asked: { provider: string; at: number }[] = [], fake = fakeProviders(market(today, shape));
  let now = start, steps = 0; trips = 0;
  const { runId, status } = await dailyRun({
    env: makeEnv({ DB: watchedDB, RAW: watchedRAW }), londonDate: today, positions: async () => [], thinking: [],
    options: { off: new Set(), clock: { now: () => now, sleep: async ms => { now += ms; } }, random: () => 0, transport: r => { const host = new URL(r.url).hostname; asked.push({ provider: ['alpaca', 'finnhub', 'coingecko'].find(p => host.includes(p)) ?? 'sec', at: now }); now += CALL_MS; return fake(r); } },
    steps: { do: async (_, work) => { steps++; return work(); }, sleep: async (_, ms) => { now += ms; } },
  });
  const requests = trips + asked.length;
  const { results } = await DB.prepare('SELECT step, note FROM job_runs WHERE run_id = ? AND (ok = 0 OR dropped > 0)').bind(runId).all();
  expect(results).toEqual([]);
  const calls: Record<string, number> = {}, busiest: Record<string, number> = {};
  for (const { provider, at } of asked) {
    calls[provider] = (calls[provider] ?? 0) + 1;
    busiest[provider] = Math.max(busiest[provider] ?? 0, asked.filter(a => a.provider === provider && a.at <= at && a.at > at - 60_000).length);
  }
  return { status, calls, busiest, minutes: Math.round((now - start) / 6000) / 10, steps, requests };
}

test('the first evening, an ordinary one and a busy one stay inside every allowance, and none goes near what the news page fetches for itself (CMP-015)', async () => {
  await Watch.plant(bindings.RAW, '2026-12-28T20:40:00.000Z');
  await DB.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES ('size', 'owner@example.invalid', 'x')").run();
  await DB.batch([...SHARES, ...COINS].map((s, k) => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, price_step, valid_from) VALUES (?, 'v1', ?, ?, ?, ?, ?, '1', '0.01', '2026-01-01')").bind(`m-${s}`, s, s, s.includes('/') ? 'crypto' : 'us_equity', s.includes('/') ? 'crypto' : 'us', k)));
  expect(LIMITS).toHaveLength(3);
  const first = await evening('2026-12-28', { quiet: 40, reporting: 0, paying: 0 }), ordinary = await evening('2026-12-29', { quiet: 40, reporting: 3, paying: 2 });
  await DB.batch([DB.prepare('DELETE FROM news_symbols'), DB.prepare('DELETE FROM news_items')]); // no name has news left from the days before
  const sizes = { first, ordinary, busy: await evening('2026-12-30', { quiet: 129, reporting: 40, paying: 15 }) }; // with not one story about 130 shares the news would count as not read (ADR-023)
  for (const [name, { status, calls, busiest, requests }] of Object.entries(sizes)) {
    expect(status, name).toBe('complete');
    // Without the research, which adds about 2,000. SEC's worst case takes twice the calls of this one.
    expect(requests, `${name}: requests of one run`).toBeLessThan(MAY / 4);
    for (const p of ['alpaca', 'finnhub', 'sec', 'coingecko'] as const) {
      expect(busiest[p], `${name}: ${p} in a minute`).toBeLessThanOrEqual(allowances[p].per_minute);
      expect(calls[p], `${name}: ${p} in a day`).toBeLessThanOrEqual(allowances[p].per_day / 2); // the app, the stops and a second run need room
    }
  }
  // DAT-061: the bars within the day are the screens' alone. No evening asks for one.
  const asked = (await DB.prepare('SELECT DISTINCT endpoint FROM raw_fetches').all<{ endpoint: string }>()).results.map(r => r.endpoint);
  expect([asked.includes('alpaca.stock_bars'), asked.filter(e => e.startsWith('alpaca.day_'))]).toEqual([true, []]);
  expect(await newsPage.found(DB)).toEqual([]);
  // JRN-002: every row of it says what made it.
  const { lost, seen } = await withoutCause(DB);
  expect([lost, ['job_runs', 'run_events', 'runs'].filter(t => !seen.includes(t))]).toEqual([{}, []]);
}, 60_000);
