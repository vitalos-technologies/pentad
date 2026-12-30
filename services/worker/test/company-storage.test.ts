// DAT-003, DAT-022, DAT-031, DAT-034, DAT-040, DAT-043: filings, facts, events and coin figures, stored once and read as of a moment.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import type { CoinFigures, Earnings, Fact, Filing, Recommendations, Stored } from '../src/providers/types.ts';
import { addCoinFigures, addEarnings, addFacts, addFilings, addRecommendations, coinFiguresAsOf, factsAsOf, filingNews, filingsAsOf, nextEarningsAsOf, recommendationsAsOf, surpriseFacts } from '../src/storage/company.ts';
import { addNews, newsAsOf } from '../src/storage/news.ts';

const DB = bindings.DB;
beforeEach(async () => { await DB.batch(['sec_filings', 'company_facts', 'earnings_events', 'analyst_recs', 'coin_stats', 'news_items', 'news_symbols'].map(t => DB.prepare(`DELETE FROM ${t}`))); });
const T = (day: number): string => `2026-12-${String(day).padStart(2, '0')}T21:20:00.000Z`;
const from = (day: number): Stored => ({ rawId: 'raw', fetchedAt: T(day) });
const ONE = { added: 1, lost: 0 }, NONE = { added: 0, lost: 0 };

const earnings = (day: number, date: string, over: Partial<Earnings> = {}): Earnings & Stored => ({ symbol: 'AAA', date, hour: null, epsEstimate: '1.2', epsActual: null, revenueEstimate: null, revenueActual: null, ...from(day), ...over });
test('an earnings date that moves, and moves back, is right at every moment; the same answer again adds nothing', async () => {
  expect(await addEarnings(DB, [earnings(1, '2027-01-21')])).toEqual(ONE);
  expect(await addEarnings(DB, [earnings(2, '2027-01-21')])).toEqual(NONE);
  expect(await addEarnings(DB, [earnings(3, '2027-01-25')])).toEqual(ONE);
  expect(await addEarnings(DB, [earnings(4, '2027-01-21')])).toEqual(ONE);
  const at = async (day: number, today = '2026-12-29'): Promise<string[]> => (await nextEarningsAsOf(DB, ['AAA'], today, T(day))).map(e => e.date);
  expect([await at(1), await at(2), await at(3), await at(4)]).toEqual([['2027-01-21'], ['2027-01-21'], ['2027-01-25'], ['2027-01-21']]);
  expect(await nextEarningsAsOf(DB, ['AAA'], '2026-12-01', '2026-12-01T21:19:59.999Z')).toEqual([]);
  expect(await at(4, '2027-01-22')).toEqual([]); // past
});

test('a name that vanishes from the calendar loses its date within days; one that stays unchanged keeps it', async () => {
  for (const d of [1, 2, 7, 8, 14]) await addEarnings(DB, [earnings(d, '2027-01-21'), ...(d === 1 ? [earnings(d, '2027-01-20', { symbol: 'BBB' })] : [])]);
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM earnings_events WHERE symbol = 'AAA'").first('n')).toBe(3); // the 1st, the 7th and the 14th
  const at = async (day: number): Promise<string[]> => (await nextEarningsAsOf(DB, ['AAA', 'BBB'], '2026-12-29', T(day))).map(e => e.symbol);
  expect([await at(9), await at(11), await at(20)]).toEqual([['BBB', 'AAA'], ['AAA'], ['AAA']]);
});

test('of two dates the nearer one is the next, also after only the farther one changes; a date taken away is gone', async () => {
  const near = '2027-01-10', far = '2027-01-28';
  const at = async (day: number, today = '2026-12-29'): Promise<string[]> => (await nextEarningsAsOf(DB, ['AAA', 'BBB'], today, T(day))).map(e => `${e.symbol} ${e.date} ${e.epsEstimate!}`);
  expect(await addEarnings(DB, [earnings(1, far), earnings(1, near), earnings(1, near, { symbol: 'BBB' })])).toEqual({ added: 3, lost: 0 });
  expect(await at(1)).toEqual([`AAA ${near} 1.2`, `BBB ${near} 1.2`]);
  expect(await addEarnings(DB, [earnings(2, near), earnings(2, far, { epsEstimate: '1.3' }), earnings(2, near, { symbol: 'BBB' })])).toEqual({ added: 2, lost: 0 }); // both of AAA's, none of BBB's
  expect(await at(2)).toEqual([`AAA ${near} 1.2`, `BBB ${near} 1.2`]);
  expect(await at(2, '2027-01-11')).toEqual([`AAA ${far} 1.3`]);
  await addEarnings(DB, [earnings(3, far, { epsEstimate: '1.3' })]);
  expect(await at(3)).toEqual([`BBB ${near} 1.2`, `AAA ${far} 1.3`]);
  expect(await at(2)).toEqual([`AAA ${near} 1.2`, `BBB ${near} 1.2`]);
});

test('facts of several names come together, each with its own', async () => {
  await addFacts(DB, [fact(1, '1'), fact(1, '2', { symbol: 'BBB' }), fact(1, '3', { symbol: 'CCC' })]);
  expect((await factsAsOf(DB, ['BBB', 'AAA'], T(1))).map(f => [f.symbol, f.value])).toEqual([['AAA', '1'], ['BBB', '2']]);
});

const fact = (day: number, value: string, over: Partial<Fact> = {}): Fact & Stored => ({ symbol: 'AAA', key: 'revenue', taxonomy: 'us-gaap', tag: 'Revenues', unit: 'USD', value, periodStart: '2026-07-01', periodEnd: '2026-09-30', fiscalPeriod: 'Q3', form: '10-Q', filedAt: '2026-10-30', accession: 'a1', ...from(day), ...over });
test('a restated figure replaces the first from the day we had it, and says when it was filed', async () => {
  expect(await addFacts(DB, [fact(1, '100')])).toEqual(ONE);
  expect(await addFacts(DB, [fact(2, '100'), fact(2, '90', { accession: 'a2', filedAt: '2026-12-02' })])).toEqual(ONE);
  const at = async (day: number): Promise<string[][]> => (await factsAsOf(DB, ['AAA'], T(day))).map(f => [f.value, f.filedAt, f.periodEnd]);
  expect(await at(1)).toEqual([['100', '2026-10-30', '2026-09-30']]);
  expect(await at(2)).toEqual([['90', '2026-12-02', '2026-09-30']]);
});
test('three months and nine months ending the same day, and a balance on that day, are three figures', async () => {
  expect(await addFacts(DB, [fact(1, '1'), fact(1, '2', { periodStart: '2026-01-01' }), fact(1, '3', { periodStart: null })])).toEqual({ added: 3, lost: 0 });
  expect(await addFacts(DB, [fact(2, '3', { periodStart: null })])).toEqual(NONE); // nothing equals nothing here
  expect(await factsAsOf(DB, ['AAA'], T(2))).toHaveLength(3);
});
test('earnings against what was expected are kept as facts under their own names', async () => {
  const rows = surpriseFacts([{ symbol: 'AAA', period: '2026-09-30', epsActual: '1.2', epsEstimate: null, ...from(1) }, { symbol: 'AAA', period: '2026-06-30', epsActual: '1.1', epsEstimate: '1', ...from(1) }]);
  expect(await addFacts(DB, rows)).toEqual({ added: 3, lost: 0 });
  expect((await factsAsOf(DB, ['AAA'], T(1))).map(f => [f.key, f.periodEnd, f.value])).toEqual([['eps_expected', '2026-06-30', '1'], ['eps_reported', '2026-09-30', '1.2'], ['eps_reported', '2026-06-30', '1.1']]);
});

const filing = (day: number, over: Partial<Filing> = {}): Filing & Stored => ({ symbol: 'AAA', cik: '0000000001', accession: '0000000001-26-000010', form: '10-Q', filedAt: '2026-12-01T20:05:00.000Z', period: '2026-09-30', title: '10-Q', url: 'https://www.sec.gov/a.htm', ...from(day), ...over });
test('one filing twice in one answer is one row, and the others are stored', async () => {
  expect(await addFilings(DB, [filing(1), filing(1), filing(1, { accession: 'b' }), filing(1, { accession: 'b', form: '10-K' })])).toEqual({ added: 2, lost: 1 });
});
test('a filing is stored once, read as of a moment, and becomes one news item with its form as the kind', async () => {
  expect(await addFilings(DB, [filing(1)])).toEqual(ONE);
  expect(await addFilings(DB, [filing(2)])).toEqual(NONE);
  expect(await filingsAsOf(DB, ['AAA'], '2026-12-01T00:00:00Z', '2026-12-01T21:00:00Z')).toEqual([]);
  expect(await filingsAsOf(DB, ['AAA'], '2026-12-01T00:00:00Z', T(1))).toMatchObject([{ form: '10-Q', filedAt: '2026-12-01T20:05:00.000Z' }]);
  expect(await addFilings(DB, [filing(3, { form: '10-K' })])).toEqual({ added: 0, lost: 1 }); // one row for each filing number: a change is counted, not hidden
  await addNews(DB, [filingNews(filing(1), 'Alpha Example Inc')]);
  expect(await newsAsOf(DB, ['AAA'], '2026-12-01T00:00:00Z', T(1))).toMatchObject([{ kind: '10-Q', headline: 'Alpha Example Inc filed a form 10-Q with the SEC', summary: null, source: 'SEC EDGAR', url: 'https://www.sec.gov/a.htm' }]);
});

test('recommendation counts: the latest month, as last heard', async () => {
  const r = (day: number, period: string, buy: number): Recommendations & Stored => ({ symbol: 'AAA', period, strongBuy: 1, buy, hold: 0, sell: 0, strongSell: 0, ...from(day) });
  await addRecommendations(DB, [r(1, '2026-11-01', 5), r(1, '2026-12-01', 6)]);
  expect(await addRecommendations(DB, [r(2, '2026-11-01', 5), r(2, '2026-12-01', 7)])).toEqual(ONE);
  const at = async (day: number): Promise<unknown[]> => (await recommendationsAsOf(DB, ['AAA'], T(day))).map(x => [x.period, x.buy]);
  expect([await at(1), await at(2)]).toEqual([[['2026-12-01', 6]], [['2026-12-01', 7]]]);
});

test('coin figures: the newest by then, whole dollars', async () => {
  const c = (day: number, marketCapUsd: number): CoinFigures & Stored => ({ symbol: 'BTC/USD', marketCapUsd, supply: '20000000', change7d: '-1.25', change30d: null, ...from(day) });
  await addCoinFigures(DB, [c(1, 985_264_282_144)]);
  await addCoinFigures(DB, [c(2, 5)]);
  expect(await coinFiguresAsOf(DB, ['BTC/USD'], T(1))).toEqual([{ symbol: 'BTC/USD', marketCapUsd: 985_264_282_144, supply: '20000000', change7d: '-1.25', change30d: null, fetchedAt: T(1) }]);
});

test('DAT-035: the numbers of an 8-K are numbers or not known; an empty text, words, or numbers on another form are refused', async () => {
  const add = async (k: number, form: string, items: string | null): Promise<boolean> => (await DB.prepare(`INSERT INTO sec_filings (id, accession, symbol, cik, form, filed_at, url, items, fetched_at)
    VALUES (?1, ?1, 'AAA', '1', ?2, '2026-12-29T12:00:00.000Z', 'https://www.sec.gov/x', ?3, '2026-12-29T21:00:00.000Z')`).bind(`numbers-${k}`, form, items).run().catch(() => null)) !== null;
  const cases: [string, string | null, boolean][] = [['8-K', '4.02,9.01', true], ['8-K/A', '4.02', true], ['8-K', null, true], ['10-Q', null, true], ['8-K', '', false], ['8-K', 'none', false], ['8-K', ' 4.02', false], ['8-K', '4.02 and more', false], ['10-Q', '', false], ['10-Q', '4.02', false]];
  for (const [k, [form, items, goesIn]] of cases.entries()) expect(await add(k, form, items), `${form} ${items}`).toBe(goesIn);
});
