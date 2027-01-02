// DAT-062, CMP-015, APP-305: Market news fetches Alpaca's headlines by day for itself, and nobody else has anything of it. Every story is invented: no test asks anybody.
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { News } from '@pentad/shared/schemas';
import { byDay, KEPT_BY_DAY, type ByDay } from '../src/news/by-day.ts';
import { frontPage } from '../src/news/front-page.ts';
import { KEPT, OUTLETS } from '../src/news/kept.ts';
import type { Transport } from '../src/providers/client.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { addBars } from '../src/storage/bars.ts';
import { addNews } from '../src/storage/news.ts';
import { newsOf } from '../src/storage/read-news.ts';
import { clearScreenFiles } from '../src/storage/screen-files.ts';
import { alpacaSays, ask, cameFrom, makeEnv, rewrite, serveKeys, story } from './helpers.ts';
import { Watch, WORD } from './news-watch.ts';

const DB = bindings.DB, NOW = '2026-12-29T12:00:00.000Z', ms = Date.parse(NOW), MINUTE = 60_000;
let watch: Watch;
let env = makeEnv({ DATA_SOURCE: 'recorded' });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: ms }); serveKeys();
  await clearScreenFiles(bindings.RAW, ms + 9e11);
  await DB.batch(['raw_fetches', 'universe_members', 'watchlist_items', 'news_items', 'news_symbols', 'saved_news'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  watch = new Watch(bindings.RAW); env = makeEnv({ DATA_SOURCE: 'recorded', RAW: watch.RAW });
});
afterEach(() => { vi.useRealTimers(); });

// ---- the page ----
const coin = (): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('b', 'v', 'BTC/USD', 'Bitcoin', 'crypto', 'crypto', 1, '1', '2026-01-01'), ('a', 'v', 'AAA', 'Alpha Inc.', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
test('APP-305: the page has Alpaca\'s newest when it is opened, leads with it, and asks nobody but Alpaca and the outlets in the register', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: ms, shouldAdvanceTime: true }); // the outlets are asked one after another, a moment apart
  await coin();
  const live = makeEnv({ DATA_SOURCE: 'live', RAW: watch.RAW }), asked = alpacaSays(() => Response.json({ news: [wire(1, 'Alpha opens a second site')], next_page_token: null }));
  const page = News.parse(await (await ask('/api/news', { env: live })).json());
  expect([page.outlets.map(o => o.id), page.alpaca]).toEqual([[], { at: expect.stringMatching(/^2026-12-29T12:00:0/), state: 'ok' }]);
  expect([asked.length, page.edition!.lead!.headline]).toEqual([1, 'Alpha opens a second site']);
  const others = vi.mocked(globalThis.fetch).mock.calls.map(([to]) => (to instanceof Request ? to.url : String(to))).filter(u => !u.includes('alpaca') && !u.includes('cloudflareaccess'));
  expect([...new Set(others)].sort()).toEqual(OUTLETS.filter(o => o.on).map(o => o.feed).sort());
  expect(watch.seen.filter(s => !s.endsWith('.asking')).sort()).toEqual([`get ${KEPT_BY_DAY}`, `get ${KEPT}`, `put ${KEPT_BY_DAY}`, `put ${KEPT}`]);
});

// ---- what Pentad has itself ----
test('APP-305: beside a stock stands its move of today and once the engine\'s reading of it, as they are stored, and a stock with a proposal that waits is among Your stocks', async () => {
  const account = await ensureAccount(env), late = '2026-12-29T22:30:00.000Z';
  // Names of its own: a reading can't be taken away again.
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('a', 'v', 'NWSA', 'Alpha Inc.', 'us_equity', 'us', 1, '1', '2026-01-01'), ('b', 'v', 'NWSB', 'Beta Inc.', 'us_equity', 'us', 2, '1', '2026-01-01'), ('c', 'v', 'NWS/USD', 'A coin', 'crypto', 'crypto', 1, '1', '2026-01-01')").run();
  await cameFrom(DB, 'news-p', account);
  await DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES ('news-p', 'news-p', ?, 'c', 'NWSA', 'buy', '1', 'limit', '1', 'awaiting_approval', 'paper', '2026-12-29T21:20:00.000Z')").bind(account).run();
  const bar = (symbol: string, day: string, close: string) => ({ symbol, sessionDate: day, open: close, high: close, low: close, close, volume: '1', source: 'sip' as const, rawId: 'raw', fetchedAt: `${day}T21:30:00.000Z` });
  await addBars(DB, [bar('NWSA', '2026-12-28', '100'), bar('NWSA', '2026-12-29', '101.5'), bar('NWSB', '2026-12-24', '50'), bar('NWSB', '2026-12-28', '60')]); // NWSB has no close of today
  const reading = (symbol: string, value: number | null, at: string): Promise<unknown> => DB.prepare("INSERT INTO intel_readings (id, subject, reading, value, freshness, why, parts, evidence, sum_version, as_of, created_at) VALUES (?1 || ?3, ?1, 'overall', ?2, 'recent', 'Too few stories.', '[]', '[]', 'v', ?3, ?3)").bind(symbol, value, at).run();
  await reading('NWSA', 30, '2026-12-29T09:00:00.000Z'); await reading('NWSA', 12.4, '2026-12-29T21:50:00.000Z'); await reading('NWSB', 40, '2026-12-26T22:00:00.000Z'); await reading('NWS/USD', null, '2026-12-29T21:50:00.000Z');
  await story(DB, ['NWSA'], 'Alpha opens a site', '2026-12-29T21:00:00Z'); await story(DB, ['NWSA'], 'Workers praise the canteen', '2026-12-29T19:00:00Z'); await story(DB, ['NWSB'], 'Beta names a chairman', '2026-12-29T20:00:00Z'); await story(DB, ['NWS/USD'], 'Miners move north', '2026-12-29T18:00:00Z');
  const page = await frontPage(env, account, 'all', late, { alpaca: false }), e = page.edition!, beside = (n: News['list'][number]): unknown => [n.headline, n.names[0]!.change_bps, n.reading];
  expect([e.lead!, ...e.yours, ...e.subjects.flatMap(s => [s.first, ...s.next])].map(beside)).toEqual([
    ['Alpha opens a site', 150, { value: 12.4, at: '2026-12-29T21:50:00.000Z' }], ['Workers praise the canteen', 150, null], // once for each stock
    ['Beta names a chairman', null, null], ['Miners move north', null, null], // of an earlier day, older than three days, and none
  ]);
  expect([e.yours.length, page.credit?.url, page.sections]).toEqual([1, 'https://www.gdeltproject.org/', ['names', 'companies', 'crypto']]);
  expect((await frontPage(env, account, 'crypto', late, { alpaca: false })).credit).toBeNull();
  // The next day the same close is yesterday's.
  expect((await frontPage(env, account, 'names', '2026-12-30T12:00:00.000Z', { alpaca: false })).list.map(beside)).toEqual([['Alpha opens a site', null, { value: 12.4, at: '2026-12-29T21:50:00.000Z' }], ['Workers praise the canteen', null, null]]);
  expect((await DB.prepare('SELECT COUNT(*) AS n FROM raw_fetches').first<number>('n'))).toBe(0);
  await DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES ('news-p:s', 'news-p', 'skipped', 'x')").run();
  await rewrite(DB, 'bars_daily', "DELETE FROM bars_daily WHERE symbol LIKE 'NWS%'");
});

test('APP-305: a wire\'s story stands under a stock only where its headline names it; it stays on the page without, and on the stock\'s own page its first lines are enough', async () => {
  const account = await ensureAccount(env), at = (hour: number): string => `2026-12-29T0${hour}:00:00Z`;
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('a', 'v', 'NVDA', 'NVIDIA Corporation', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
  await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, 1, 'NVDA', 'x')").bind(account).run();
  await story(DB, ['NVDA'], 'Ferry builder lifts its dividend', at(8)); await story(DB, ['NVDA'], 'NVIDIA opens a plant', at(7)); await story(DB, ['NVDA'], 'A maker of chips hires', at(6));
  await rewrite(DB, 'news_items', "UPDATE news_items SET summary = 'NVIDIA looks for 300 people.' WHERE headline = 'A maker of chips hires'");
  const page = (tab: string): ReturnType<typeof frontPage> => frontPage(env, account, tab, NOW, { alpaca: false }), e = (await page('all')).edition!;
  expect([e.lead, ...e.yours].map(s => s?.headline)).toEqual(['NVIDIA opens a plant']);
  expect(e.subjects.flatMap(s => [s.first, ...s.next]).map(s => [s.headline, s.names])).toEqual([['Ferry builder lifts its dividend', []], ['A maker of chips hires', []]]);
  expect((await page('names')).list.map(s => s.headline)).toEqual(['NVIDIA opens a plant']);
  expect((await newsOf(DB, 'NVDA', NOW)).map(s => s.headline)).toEqual(['NVIDIA opens a plant', 'A maker of chips hires']);
});
test('APP-305: a wire\'s story about a coin stands under that coin, in Crypto and on its own page, whatever everyday word its name is', async () => {
  const account = await ensureAccount(env), told = [['ETH/USD', 'Ether slides 5% as traders sell'], ['AVAX/USD', 'Avalanche jumps after an upgrade'], ['SUI/USD', 'Sui drops to a new low'], ['LINK/USD', 'LINK rallies'], ['SOL/USD', 'Solana jumps']] as const;
  for (const [i, [symbol, headline]] of told.entries()) {
    await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, 'v', ?1, ?1, 'crypto', 'crypto', ?2, '1', '2026-01-01')").bind(symbol, i + 1).run();
    await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, ?, ?, 'x')").bind(account, i + 1, symbol).run();
    await story(DB, [symbol], headline, `2026-12-29T0${i + 1}:00:00Z`);
  }
  await story(DB, ['LINK/USD'], 'Judges see a link between two lenders', '2026-12-29T00:30:00Z');
  const page = (tab: string): ReturnType<typeof frontPage> => frontPage(env, account, tab, NOW, { alpaca: false }), e = (await page('all')).edition!, named = (of: { headline: string; names: { symbol: string }[] }[]): string[] => of.map(s => `${s.names.map(n => n.symbol).join()} ${s.headline}`).sort();
  const own = told.map(([symbol, headline]) => `${symbol} ${headline}`).sort();
  expect(named([...(e.lead ? [e.lead] : []), ...e.yours])).toEqual(own);
  expect([named((await page('crypto')).list), named((await page('names')).list)]).toEqual([own, own]);
  for (const [symbol, headline] of told) expect((await newsOf(DB, symbol, NOW)).map(s => s.headline), symbol).toEqual([headline]);
});

// ---- Alpaca's headlines by day ----
const wire = (id: number, headline: string, over: object = {}): object => ({ id, headline, summary: 'Its summary.', author: 'A Writer', source: 'benzinga', url: `https://news.example/${id}`, images: [], symbols: ['AAA'], created_at: '2026-12-29T11:30:00Z', updated_at: '2026-12-29T11:30:00Z', ...over });
const alpacaGives = (say: () => Response) => { const asked: URL[] = [], clock = { at: ms, now: () => clock.at, sleep: async (wait: number) => { clock.at += wait; } }; return { asked, client: { clock, transport: (async r => { asked.push(new URL(r.url)); return say(); }) satisfies Transport } }; };
const gave = (d: ByDay | null): unknown => d && [d.state, d.at, d.stories.map(s => s.headline)];
test('DAT-062: between two evenings Alpaca is asked for the newest headlines, all names in one question and once in a quarter of an hour; what came before stays for a day', async () => {
  let news = [wire(1, 'First')], up = true;
  const { asked, client } = alpacaGives(() => (up ? Response.json({ news, next_page_token: 'more' }) : new Response('', { status: 403 }))), look = (minutes: number): Promise<unknown> => byDay(env, ['AAA', 'BTC/USD'], ms + minutes * MINUTE, { client, alpaca: true }).then(gave);
  expect(await look(0)).toEqual(['ok', NOW, ['First']]); await look(14);
  expect(asked.map(u => [u.pathname, Object.fromEntries(u.searchParams)])).toEqual([['/v1beta1/news', { symbols: 'AAA,BTCUSD', start: '2026-12-28T12:00:00.000Z', end: NOW, sort: 'desc', limit: '50', include_content: 'false' }]]);
  news = [wire(2, 'Second'), wire(1, 'First, put right')];
  expect(await look(15)).toEqual(['ok', '2026-12-29T12:15:00.000Z', ['Second', 'First, put right']]);
  up = false;
  expect(await look(31)).toEqual(['old', '2026-12-29T12:15:00.000Z', ['Second', 'First, put right']]);
  expect(await look(60 * 24)).toEqual(['old', '2026-12-29T12:15:00.000Z', []]);
  expect(await byDay(env, ['AAA'], ms, { client, alpaca: false })).toBeNull();
});
test('a name that Alpaca doesn\'t know is left out of the question, a few times and no more', async () => {
  const no = (symbol: string) => (): Response => Response.json({ message: `invalid symbol: ${symbol}` }, { status: 400 });
  const turns = [no('GONE'), (): Response => Response.json({ news: [wire(1, 'First')] })], { asked, client } = alpacaGives(() => turns.shift()!());
  expect(gave(await byDay(env, ['AAA', 'GONE'], ms, { client, alpaca: true }))).toEqual(['ok', NOW, ['First']]);
  expect(asked.map(u => u.searchParams.get('symbols'))).toEqual(['AAA,GONE', 'AAA']);
});
test('Alpaca isn\'t asked in the evening run\'s time, nor past a hundred and fifty such questions in a day, nor when the rest of its day is needed elsewhere', async () => {
  const { asked, client } = alpacaGives(() => Response.json({ news: [wire(1, 'First', { created_at: '2026-12-29T11:00:00Z' })] })), look = (time: string) => byDay(env, ['AAA'], Date.parse(time), { client, alpaca: true });
  const used = (n: number, endpoint: string): Promise<unknown> => DB.prepare("WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < ?1) INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT ?2 || n, 'alpaca', ?2, 'h', 200, 0, '2026-12-29T01:00:00.000Z' FROM k").bind(n, endpoint).run();
  expect(await look('2026-12-29T20:50:00Z')).toMatchObject({ waits: true, state: 'silent' });
  await used(150, 'alpaca.news_now');
  expect(await look(NOW)).toMatchObject({ waits: false, state: 'silent' });
  await DB.prepare('DELETE FROM raw_fetches').run(); await clearScreenFiles(bindings.RAW, ms + 9e11); await used(4800, 'alpaca.stock_bars');
  expect(await look(NOW)).toMatchObject({ waits: false, state: 'silent' });
  expect(asked).toHaveLength(0);
  await DB.prepare('DELETE FROM raw_fetches').run();
  expect(await look(NOW)).toMatchObject({ state: 'ok' });
});
test('a headline of the day stands beside the evening\'s, each once: one that is stored as well can be saved, one that is not has no bookmark and no picture', async () => {
  const account = await ensureAccount(env);
  await coin();
  await addNews(DB, [{ provider: 'alpaca', providerId: '1', kind: 'news', headline: 'Alpha opens a site', summary: '', source: 'benzinga', author: '', url: 'https://news.example/1', imageUrl: 'https://cdn.benzinga.com/a.jpg', publishedAt: '2026-12-28T20:00:00.000Z', updatedAt: null, symbols: ['AAA'], rawId: 'r', fetchedAt: '2026-12-28T21:20:00.000Z' }]);
  const { client } = alpacaGives(() => Response.json({ news: [wire(3, 'Beta and Alpha part ways', { images: [{ size: 'small', url: 'https://cdn.benzinga.com/b.jpg' }] }), wire(1, 'Alpha opens a site, and more', { created_at: '2026-12-28T20:00:00Z' }), wire(4, 'Alpha: opens a site!', { created_at: '2026-12-28T23:00:00Z' }), wire(5, 'We say so ourselves', { source: 'Pentad' })] }));
  await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES (?, 1, 'AAA', 'x')").bind(account).run();
  const { list } = (await frontPage(env, account, 'names', NOW, { outlets: [], client, alpaca: true }));
  expect(list.map(s => [s.headline, s.source, s.saved, s.image === null])).toEqual([['Beta and Alpha part ways', 'benzinga', null, true], ['Alpha opens a site', 'benzinga', false, false]]);
});

// ---- what may never happen ----
test('CMP-015: no table holds a headline that Alpaca gave by day, which the evening has to find for itself, and only that it was asked is counted', async () => {
  const account = await ensureAccount(env), { client } = alpacaGives(() => Response.json({ news: [wire(1, `${WORD} shares fall`)] }));
  await coin();
  expect((await frontPage(env, account, 'all', NOW, { outlets: [], client, alpaca: true })).edition!.lead!.headline).toBe(`${WORD} shares fall`);
  expect((await watch.found(DB)).filter(s => !s.endsWith('.asking'))).toEqual([`get ${KEPT_BY_DAY}`, `put ${KEPT_BY_DAY}`, 'called alpaca.news_now']);
  expect((await DB.prepare('SELECT endpoint, r2_key FROM raw_fetches').all()).results).toEqual([{ endpoint: 'alpaca.news_now', r2_key: null }]);
});
test('CMP-015: nothing that researches, decides, reads the market or trades can reach what the news page fetches for itself', () => {
  const files = { ...import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }), ...import.meta.glob<string>('../../../packages/core/src/**/*.ts', { query: '?raw', import: 'default', eager: true }) };
  const code = (path: string): string => files[path]!.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, '');
  const NAMES = /news-(?:outlets|by-day)|feeds\.outlet|alpaca\.(?:news_now|day_)|storage\/screen-files|routes\/lines|providers\/(?:feeds|news-now)|news\/(?:kept|standing|by-day|beside|front-page|edition)|news\/(?:outlets|alpaca)\.json|\b(?:outletsNow|byDay|newsNow|frontPage|askOutlet|storiesIn|editionOf)\b/;
  const closed = Object.keys(files).filter(f => /\/src\/(?:run|pipeline|agents|intel|broker)\//.test(f) || (f.includes('/packages/core/') && !f.endsWith('/news/edition.ts')));
  expect(closed.length).toBeGreaterThan(120);
  expect(closed.filter(f => NAMES.test(code(f)))).toEqual([]);
  // And through no other file: what each of them uses, and what that uses.
  const uses = (from: string): string[] => [...code(from).matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+\.ts)'/g)].map(m => { const parts = from.split('/').slice(0, -1); for (const p of m[1]!.split('/')) if (p === '..') { if (parts.length && parts.at(-1) !== '..') parts.pop(); else parts.push('..'); } else if (p !== '.') parts.push(p); return parts.join('/'); });
  const reached = new Set(closed);
  for (const f of reached) for (const next of uses(f)) if (files[next] !== undefined) reached.add(next);
  expect(reached.size).toBeGreaterThan(closed.length);
  expect([...reached].filter(f => /\/src\/news\/|\/providers\/(?:feeds|news-now)\.ts$/.test(f))).toEqual([]);
  expect(Object.keys(files).filter(f => uses(f).some(u => u.endsWith('/news/front-page.ts')))).toEqual(['../src/routes/notices.ts']);
});
