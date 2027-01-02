// DAT-003, DBS-003, the Phase 1 gate: one row that was there in time and one that came a millisecond too late, in front of every
// reader of provider data. Not one of them may show the late one.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import * as bars from '../src/storage/bars.ts';
import * as events from '../src/storage/events.ts';
import * as company from '../src/storage/company.ts';
import * as news from '../src/storage/news.ts';
import * as articles from '../src/storage/articles.ts';
import * as splits from '../src/storage/splits.ts';
import * as discover from '../src/storage/discover.ts';

const DB = bindings.DB;
const AS_OF = '2026-12-29T21:40:00.000Z', LATE = '2026-12-29T21:40:00.001Z';
const both = <T extends object>(row: T, late: Partial<T>): (T & { rawId: string; fetchedAt: string })[] => [{ ...row, rawId: 'r', fetchedAt: AS_OF }, { ...row, ...late, rawId: 'r', fetchedAt: LATE }];

/** Each reader, what it is given to find, and what it may answer. */
const READERS: Record<string, { plant: () => Promise<unknown>; read: () => Promise<unknown[]>; sees: object }> = {
  barsAsOf: {
    plant: async () => { await DB.prepare('DELETE FROM bars_daily').run(); for (const b of both({ symbol: 'AAA', sessionDate: '2026-12-29', open: '1', high: '1', low: '1', close: '1', volume: '1', source: 'sip' as const }, { close: '9', high: '9' })) await bars.addBars(DB, [b]); },
    read: () => bars.barsAsOf(DB, ['AAA'], '2026-12-01', '2026-12-31', AS_OF), sees: { close: '1' },
  },
  shareDaysAsOf: {
    plant: async () => { await DB.prepare('DELETE FROM bars_daily').run(); for (const b of both({ symbol: 'AAA', sessionDate: '2026-12-28', open: '1', high: '1', low: '1', close: '1', volume: '1', source: 'sip' as const }, { sessionDate: '2026-12-29' })) await bars.addBars(DB, [b]); },
    read: async () => [{ ...await bars.shareDaysAsOf(DB, AS_OF), fetchedAt: AS_OF }], sees: { first: '2026-12-28', last: '2026-12-28' }, // two days, not rows
  },
  firstOpen: {
    plant: async () => { await DB.prepare('DELETE FROM bars_daily').run(); for (const b of both({ symbol: 'AAA', sessionDate: '2026-12-29', open: '2', high: '9', low: '1', close: '2', volume: '1', source: 'sip' as const }, { open: '9' }).reverse()) await bars.addBars(DB, [b]); },
    read: async () => { const got = await bars.firstOpen(DB, 'AAA', '2026-12-29', AS_OF); return got ? [got] : []; }, sees: { open: '2' },
  },
  listedEventsAsOf: {
    plant: async () => { for (const e of both({ id: 'e1', symbol: 'AAA', kind: 'cash_dividend', exDate: '2027-01-11', factor: null, amount: '0.25' }, { amount: '9' })) await events.addEvents(DB, ['AAA'], { rows: [e], bad: 0, complete: true }, '2026-12-29', e.fetchedAt); },
    read: () => events.listedEventsAsOf(DB, ['AAA'], AS_OF), sees: { amount: '0.25' },
  },
  splitsAsOf: {
    plant: async () => { for (const s of both({ symbol: 'AAA', kind: 'forward_split', exDate: '2027-01-11', factor: 2, rates: ['2', '1'] as [string, string] }, { rates: ['9', '1'] })) await splits.addSplits(DB, ['AAA'], { rows: [s], bad: 0, complete: true }, '2026-12-29', s.fetchedAt); },
    read: () => splits.splitsAsOf(DB, ['AAA'], AS_OF), sees: { newRate: '2', oldRate: '1' },
  },
  newsAsOf: {
    plant: async () => { for (const n of both({ provider: 'alpaca', providerId: '1', kind: 'news', headline: 'Early', summary: null, source: null, author: null, url: 'https://n.example/1', imageUrl: null, publishedAt: '2026-12-29T12:00:00.000Z', updatedAt: null, symbols: ['AAA'] }, { headline: 'Late' })) await news.addNews(DB, [n]); },
    read: () => news.newsAsOf(DB, ['AAA'], '2026-12-01T00:00:00Z', AS_OF), sees: { headline: 'Early' },
  },
  articlesAsOf: {
    plant: async () => { for (const n of both({ provider: 'alpaca', providerId: 'b1', kind: 'news', headline: 'Early', summary: null, source: 'Benzinga', author: null, url: 'https://n.example/1', imageUrl: null, publishedAt: '2026-12-29T12:00:00.000Z', updatedAt: null, symbols: ['ART'] }, { headline: 'Late', symbols: ['ART', 'BBB'] })) await news.addNews(DB, [n]); },
    read: () => articles.articlesAsOf(DB, 'ART', '2026-12-01T00:00:00Z', AS_OF), sees: { headline: 'Early', names: 1 },
  },
  newsAskedAsOf: {
    plant: async () => {
      await DB.prepare("INSERT OR IGNORE INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('asked', 'asked', 'ART', 'Art', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
      for (const [day, ended] of [['2026-12-28', AS_OF], ['2026-12-29', LATE]] as const) await DB.batch([DB.prepare("INSERT OR IGNORE INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('asked-' || ?1, 'asked', ?1, 'asked', 'r', 'p', 'x')").bind(day), DB.prepare("INSERT OR IGNORE INTO job_runs (id, run_id, step, started_at, finished_at, ok, created_at) VALUES ('asked-' || ?1 || ':news', 'asked-' || ?1, 'news', ?1 || 'T21:15:00.000Z', ?2, 1, 'x')").bind(day, ended)]);
    },
    read: async () => (await articles.newsAskedAsOf(DB, 'asked', 'ART', AS_OF)).map(a => ({ ...a, fetchedAt: AS_OF })), sees: { from: '2026-12-25T21:15:00.000Z', to: '2026-12-28T21:15:00.000Z' },
  },
  filingsAsOf: {
    plant: async () => { for (const f of both({ symbol: 'AAA', cik: '1', accession: 'a1', form: '10-Q', filedAt: '2026-12-29T12:00:00.000Z', period: null, title: null, url: 'https://s.example/1' }, { accession: 'a2' })) await company.addFilings(DB, [f]); },
    read: () => company.filingsAsOf(DB, ['AAA'], '2026-12-01T00:00:00Z', AS_OF), sees: { accession: 'a1' },
  },
  eventFilingsAsOf: {
    plant: async () => {
      for (const f of both({ symbol: 'EV', cik: '1', accession: 'ev1', form: '8-K', filedAt: '2026-12-29T12:00:00.000Z', period: null, title: null, url: 'https://s.example/1', items: '8.01' }, { accession: 'ev2', items: '4.02' })) { await company.addFilings(DB, [f]); await company.addFilingRead(DB, 'EV', f.fetchedAt === LATE ? '6-K' : '8-K', f); }
    },
    read: async () => [...(await company.eventFilingsAsOf(DB, ['EV'], '2026-12-01T00:00:00Z', AS_OF)).values()].map(e => ({ ...e, fetchedAt: e.readAt })), sees: { files: '8-K', readAt: AS_OF, filings: [{ items: ['8.01'] }] },
  },
  factsAsOf: {
    plant: async () => { for (const f of both({ symbol: 'AAA', key: 'revenue', taxonomy: 'us-gaap', tag: 'Revenues', unit: 'USD', value: '1', periodStart: '2026-07-01', periodEnd: '2026-09-30', fiscalPeriod: 'Q3', form: '10-Q', filedAt: '2026-10-30', accession: 'a1' }, { value: '9', accession: 'a2', filedAt: '2026-12-29' })) await company.addFacts(DB, [f]); },
    read: () => company.factsAsOf(DB, ['AAA'], AS_OF), sees: { value: '1' },
  },
  nextEarningsAsOf: {
    plant: async () => { for (const e of both({ symbol: 'AAA', date: '2027-01-21', hour: null, epsEstimate: null, epsActual: null, revenueEstimate: null, revenueActual: null }, { date: '2027-01-10' })) await company.addEarnings(DB, [e]); },
    read: () => company.nextEarningsAsOf(DB, ['AAA'], '2026-12-29', AS_OF), sees: { date: '2027-01-21' },
  },
  recommendationsAsOf: {
    plant: async () => { for (const r of both({ symbol: 'AAA', period: '2026-12-01', strongBuy: 1, buy: 1, hold: 1, sell: 1, strongSell: 1 }, { buy: 9 })) await company.addRecommendations(DB, [r]); },
    read: () => company.recommendationsAsOf(DB, ['AAA'], AS_OF), sees: { buy: 1 },
  },
  coinFiguresAsOf: {
    plant: async () => { for (const c of both({ symbol: 'AAA', marketCapUsd: 1, supply: '1', change7d: null, change30d: null }, { marketCapUsd: 9 })) await company.addCoinFigures(DB, [c]); },
    read: () => company.coinFiguresAsOf(DB, ['AAA'], AS_OF), sees: { marketCapUsd: 1 },
  },
};

test.each(Object.keys(READERS))('%s never shows what came later', async name => {
  const { plant, read, sees } = READERS[name]!;
  await plant();
  const got = await read();
  expect(got).toHaveLength(1);
  expect(got[0]).toMatchObject({ ...sees, fetchedAt: AS_OF });
});

/** Tested by itself, because it answers with a whole screen. */
test('the Discover screen of a moment has no price that came later', async () => {
  await DB.batch(['bars_daily', 'universe_members'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) VALUES ('m', 'v', 'AAA', 'Alpha', 'us_equity', 'us', 'Technology', 1, '1', '2026-01-01')").run();
  const bar = { symbol: 'AAA', open: '1', high: '9', low: '1', close: '1', volume: '1', source: 'sip' as const, rawId: 'r' };
  await bars.addBars(DB, [{ ...bar, sessionDate: '2026-12-28', fetchedAt: '2026-12-28T21:30:00.000Z' }, { ...bar, sessionDate: '2026-12-29', close: '2', fetchedAt: AS_OF }]);
  await bars.addBars(DB, [{ ...bar, sessionDate: '2026-12-29', close: '9', fetchedAt: LATE }]);
  expect(JSON.stringify((await discover.discoverAsOf(DB, 'a', 'today', AS_OF))!.names)).toContain('"2"');
  expect(JSON.stringify((await discover.discoverAsOf(DB, 'a', 'today', AS_OF))!.names)).not.toContain('"9"');
  expect(JSON.stringify(await discover.moversAsOf(DB, 'a', 'today', AS_OF))).not.toContain('"9"');
});

/** Tested by itself, because it answers with the credit and not with rows. */
test("CoinGecko's credit of a moment knows nothing of figures that came later", async () => {
  await DB.prepare('DELETE FROM coin_stats').run();
  const [now, late] = both({ symbol: 'BTC/USD', marketCapUsd: 1, supply: '1', change7d: null, change30d: null }, { marketCapUsd: 9 }), credit = (): Promise<unknown> => company.coinCredit({ DB, DATA_SOURCE: 'recorded' }, ['BTC/USD'], AS_OF);
  await company.addCoinFigures(DB, [late!]);
  expect(await credit()).toBeNull();
  await company.addCoinFigures(DB, [now!]);
  expect(await credit()).toMatchObject({ text: 'Powered by CoinGecko API' });
});

/** These take a universe version or a day, which says as well what was known. */
const PINNED = ['membersOfVersion', 'versionOn', 'companyNames', 'cameLater', 'tradingTerms', 'hadUniverse', 'countOf', 'namesOn', 'busiestDays', 'callsBetween'];
/** These answer with a screen as it was at a moment: notices.test.ts. */
const SCREENS = ['storedStories', 'readCalendar', 'economyOf', 'setReminder', 'tellReminders'];
/** These want the newest on purpose. Nothing that feeds a fact sheet, a check, a proposal, a grade, the line or the replay may be here. */
const NEWEST: Record<string, string> = {
  sameAnswerFor: 'the evening run: whether a file failed in the same way on the last evenings; it gives a yes or a no and no figure',
  releasesHeard: 'the evening run: when each economic release was last asked about, so that it asks once a week',
  pictureOf: 'the address of one story\'s picture, by the id of that version of it',
  openMembers: 'the monthly build compares its result with the list in force; the Saturday cron asks whether there is one',
  joinedSince: "the Intelligence Engine, collecting: whose earlier filings are still to be asked for. What it stores of one has its own time",
  companyIds: 'collecting: which company a ticker is, to ask SEC about it. An id never changes what a fact says',
  callsTo: 'the budgeter: calls made to a provider so far',
  usageOf: 'the budgeter: what is left of the day and the minute',
  callsToAny: "the Intelligence Engine's share of SEC's day: calls made so far",
  isListBeingBuilt: "the Intelligence Engine, collecting: whether to wait with the SEC while a list is being built; a yes or a no and no figure",
  eventsStored: 'the Intelligence Engine, collecting: which filings to open. What it stores of one has its own time',
  releasesAhead: 'the Intelligence Engine, collecting: the days of releases, stored again under the time they were read',
  goodAnswers: 'the waiting list: how many companies the build that runs now has read',
  nameOf: 'screens: what a company is called',
  aboutOf: 'the money screens: what a company is called and the sector it is shown under',
  nameRow: "screens: one name's heading, and whether it is covered now",
  anyName: 'screens: whether there is any list yet',
  silentProviders: 'the watchdog: which providers did not answer between the start and the end of a run that is over',
  lastChange: 'the card on Agents and the notice of a new list: which one is in force, and what it changed',
  coveredOf: 'the watchlist: only a name that is covered now can be pinned',
  watchedNames: "screens, the news sections and the alerts: the whole watchlist as it is now. The evening has pinsOfRun",
  star: 'the watchlist: whether a name is on it already, and whether it is full',
  shownNames: 'screens: what the names of stories, events and notices are called; and collecting: whom a story is kept for, which is everybody who was ever on the list',
  firstUniverseDay: 'the schedule: since which day a run can have been missed',
  hasAny: 'screens: whether there is anything real to show yet',
};
/** These look at what is there before they write. */
const WRITERS = ['saveUniverse', 'addSplits', 'addBars', 'addHistory', 'addFilings', 'addFilingRead', 'addFacts', 'addEarnings', 'addReleases', 'addRecommendations', 'addCoinFigures', 'addNews', 'addEvents', 'saveNews'];
/** The exports of storage/ whose SQL, or that of something they use in the same file, selects from a provider table. */
function readersIn(code: string): string[] {
  const tables = 'universe_members|raw_fetches|bars_daily|news_items|news_symbols|sec_filings|company_facts|earnings_events|analyst_recs|economic_events|coin_stats|list_reads|listed_splits|listed_events';
  const plain = code.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, ''), later = [...plain.matchAll(/export\s*\{([^}]*)\}/g)].flatMap(m => m[1]!.split(',').map(n => n.trim().split(/\s+as\s+/)[0]!));
  const start = '(?:export (?:default )?)?(?:const|let|async function\\*?|function\\*?)\\s*';
  const blocks = plain.split(new RegExp(`^(?=${start}\\w)`, 'm')).flatMap(text => { const name = new RegExp(`^${start}(\\w+)`).exec(text)?.[1]; return name ? [{ name, text, exported: text.startsWith('export') || later.includes(name) }] : []; });
  const table = `(?:main\\s*\\.\\s*)?["'\`\\[]?(?:${tables})\\b`, selects = new RegExp(`\\b(?:from|join)\\s+(?:${table}|\\$\\{)|\\bfrom\\s[^;()]*,\\s*${table}`, 'i');
  const reads = new Set(blocks.filter(b => selects.test(b.text)).map(b => b.name));
  for (let before = -1; before !== reads.size;) { before = reads.size; for (const b of blocks) if ([...reads].some(r => r !== b.name && new RegExp(`\\b${r}\\b`).test(b.text))) reads.add(b.name); }
  return blocks.filter(b => b.exported && reads.has(b.name)).map(b => b.name);
}
test('every reader of provider data takes a moment and is tested above, or is on a list with its reason', () => {
  const files = import.meta.glob<string>('../src/storage/*.ts', { query: '?raw', import: 'default', eager: true });
  // The export copies whole tables, and the journal's own files read the journal.
  const found = Object.entries(files).filter(([name]) => !/\/(?:export|manifest|journal)\.ts$/.test(name)).flatMap(([, code]) => readersIn(code));
  const known = [...Object.keys(READERS), 'discoverAsOf', 'moversAsOf', 'coinCredit', ...SCREENS, ...PINNED, ...Object.keys(NEWEST), ...WRITERS];
  expect(found.filter(name => !known.includes(name))).toEqual([]);
  expect(known.filter(name => !found.includes(name))).toEqual([]);
});
test.each([
  ['through another name', 'const Q = `SELECT 1 FROM bars_daily`;\nconst one = () => Q;\nexport const planted = () => one();\nexport const other = () => 1;'],
  ['in small letters', "export const planted = 'select 1 from bars_daily';"],
  ['in quotes', "export const planted = 'SELECT 1 FROM \"bars_daily\"';"],
  ['with the database in front', "export const planted = 'SELECT 1 FROM main.bars_daily';"],
  ['after a comma', "export const planted = 'SELECT 1 FROM runs r, bars_daily b';"],
  ['exported at the end', "const planted = 'SELECT 1 FROM bars_daily';\nexport { planted };"],
  ['as a generator', "export async function* planted() { yield 'SELECT 1 FROM bars_daily'; }"],
])('a planted reader is found: %s', (_, code) => { expect(readersIn(code)).toEqual(['planted']); });
test('nothing that thinks, decides or trades imports a reader that wants the newest', () => {
  const files = import.meta.glob<string>('../src/{pipeline,agents,broker}/**/*.ts', { query: '?raw', import: 'default', eager: true });
  const uses = (code: string): string[] => Object.keys(NEWEST).filter(name => [...code.matchAll(/import\s+(?:type\s+)?([\s\S]*?)\s+from\s+'[^']*\/storage\/[^']*'/g)].some(m => new RegExp(`\\b${name}\\b|\\*\\s+as\\b`).test(m[1]!)));
  expect(Object.keys(files).length).toBeGreaterThan(20);
  expect(Object.entries(files).flatMap(([name, code]) => uses(code).map(u => `${name}: ${u}`))).toEqual([]);
  expect(uses("import { barsAsOf, openMembers } from '../storage/universe.ts';")).toEqual(['openMembers']);
  expect(uses("import * as all from '../storage/universe.ts';").length).toBeGreaterThan(1);
});
