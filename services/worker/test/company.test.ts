// DAT-021, DAT-022, DAT-030 to 034, DAT-040: SEC's filings and facts, Finnhub's events and news. Every answer is written by hand.
import { expect, test } from 'vitest';
import { ProviderClient } from '../src/providers/client.ts';
import type { Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { FinnhubEvents, FinnhubNews } from '../src/providers/finnhub.ts';
import { SecFacts } from '../src/providers/sec.ts';
import { shareOf, yearOverYear, type FactFigure } from '../src/run/derived.ts';
import { makeEnv } from './helpers.ts';

const using = (over: Partial<Record<Endpoint, FakeAnswer>> = {}): { client: ProviderClient; asked: Request[] } => {
  const asked: Request[] = [];
  const fake = fakeProviders(over);
  let now = Date.parse('2026-12-29T21:15:00Z');
  return { asked, client: new ProviderClient(makeEnv(), { transport: r => { asked.push(r); return fake(r); }, clock: { now: () => now, sleep: async ms => { now += ms; } } }) };
};
const CIK = '0000000001';

test('tickers become ten-digit company ids, share classes included, and SEC is told who asks', async () => {
  const { client, asked } = using({ 'sec.tickers': () => Response.json({ 0: { cik_str: 320, ticker: 'AAA' }, 1: { cik_str: 7, ticker: 'BRK-B' }, 2: { cik_str: 'x', ticker: 'BAD' }, 3: null }) });
  expect([...(await new SecFacts(client).companies(['AAA', 'BRK.B', 'BAD', 'NONE']))!]).toEqual([['AAA', '0000000320'], ['BRK.B', '0000000007']]);
  expect(asked[0]!.headers.get('user-agent')).toBe('Pentad sentinel-SEC_CONTACT_EMAIL');
  expect(await new SecFacts(using({ 'sec.tickers': () => new Response('', { status: 403 }) }).client).companies(['AAA'])).toBeNull();
});

const recent = (rows: Record<string, unknown>[]): FakeAnswer => () => {
  const all: Record<string, unknown> = { accessionNumber: '0000000001-26-000010', form: '10-Q', acceptanceDateTime: '2026-10-30T20:05:00.000Z', reportDate: '2026-09-30', primaryDocument: 'a.htm', primaryDocDescription: '10-Q' };
  return Response.json({ filings: { recent: Object.fromEntries(Object.keys(all).map(name => [name, rows.map(r => ({ ...all, ...r })[name])])) } });
};
test('only the six forms become filings, each with a link; a bad row is counted', async () => {
  const { client } = using({ 'sec.submissions': recent([{}, { form: '4' }, { form: '10-K/A' }, { form: '8-K', reportDate: '' }, { accessionNumber: '../x' }, { primaryDocument: '../../x' }, { acceptanceDateTime: 'yesterday' }, { acceptanceDateTime: '2031-01-01T00:00:00.000Z' }]) });
  const got = await new SecFacts(client).filings('AAA', CIK);
  expect(got.rows.map(f => [f.form, f.period])).toEqual([['10-Q', '2026-09-30'], ['8-K', null]]);
  expect(got.rows[0]!.url).toBe('https://www.sec.gov/Archives/edgar/data/1/000000000126000010/a.htm');
  expect([got.bad, got.complete]).toEqual([4, true]);
});

const PERIOD = '2026-09-30';
const figure = (end: string, val: unknown, over: object = {}): object => ({ start: '2026-07-01', end, val, accn: '0000000001-26-000010', fy: 2026, fp: 'Q3', form: '10-Q', filed: '2026-10-30', ...over });
const concept = (known: Record<string, Record<string, object[]>>): Partial<Record<Endpoint, FakeAnswer>> => ({
  'sec.concept': url => { const units = known[url.pathname.split('/').slice(-2).join('/').replace('.json', '')]; return units ? Response.json({ units }) : new Response('', { status: 404 }); },
});

test('the first tag with a figure for the period is used; an old tag is passed over; a fact nobody reports is left out and is no drop', async () => {
  const { client } = using(concept({
    'us-gaap/RevenueFromContractWithCustomerExcludingAssessedTax': { USD: [figure('2024-09-30', 1, { start: '2024-07-01' })] },
    'us-gaap/Revenues': { USD: [figure(PERIOD, 4_800_000_000), figure('2025-09-30', 4e9, { start: '2025-07-01' }), figure('2020-09-30', 1, { start: '2020-07-01' }), figure('2026-12-31', 1), figure(PERIOD, 'x'), figure(PERIOD, 9, { filed: '2031-01-01' }), figure(PERIOD, 9, { filed: '2026-09-01' })] },
    'us-gaap/SalesRevenueNet': { USD: [figure(PERIOD, 7)] },
  }));
  const got = await new SecFacts(client).facts('AAA', CIK, PERIOD);
  expect(got.rows.map(f => [f.key, f.tag, f.periodEnd, f.value])).toEqual([['revenue', 'Revenues', PERIOD, '4800000000'], ['revenue', 'Revenues', '2025-09-30', '4000000000']]);
  expect([got.bad, got.complete, client.drops]).toEqual([4, true, []]); // not a number, and three whose filing date cannot be
});

test('a foreign filer is read from the IFRS tags, in its own currency, with its period and filing date', async () => {
  const { client } = using(concept({ 'ifrs-full/Revenue': { EUR: [figure('2025-12-31', 100, { start: '2025-01-01', fp: 'FY', form: '20-F', filed: '2026-03-01' })] }, 'ifrs-full/DilutedEarningsLossPerShare': { 'EUR/shares': [figure('2025-12-31', 1.23, { start: '2025-01-01' })] } }));
  const got = await new SecFacts(client).facts('AAA', CIK, '2025-12-31');
  expect(got.rows.map(f => [f.key, f.taxonomy, f.unit, f.value])).toEqual([['revenue', 'ifrs-full', 'EUR', '100'], ['eps_diluted', 'ifrs-full', 'EUR/shares', '1.23']]);
  expect(got.rows[0]).toMatchObject({ periodStart: '2025-01-01', periodEnd: '2025-12-31', filedAt: '2026-03-01', form: '20-F' });
});

test('SEC refusing us is a drop and the facts are not complete', async () => {
  const { client, asked } = using({ 'sec.concept': () => new Response('', { status: 403 }) });
  expect(await new SecFacts(client).facts('AAA', CIK, PERIOD)).toMatchObject({ rows: [], complete: false });
  expect(asked).toHaveLength(1);
  expect(client.drops[0]).toMatchObject({ reason: 'refused', status: 403 });
});

test('the whole-company file is never an address we know', async () => {
  const { ENDPOINTS } = await import('../src/providers/endpoints.ts');
  expect(Object.values(ENDPOINTS).filter(a => a.includes('companyfacts'))).toEqual([]);
});

// ---- derived figures (DAT-033) ----
const f = (value: string, periodStart: string | null, periodEnd: string, over: Partial<FactFigure> = {}): FactFigure => ({ key: 'revenue', unit: 'USD', value, periodStart, periodEnd, ...over });
const q = f('112.34', '2026-07-01', '2026-09-30');
test.each<[string, FactFigure[], number | null]>([
  ['a year earlier', [f('100', '2025-07-01', '2025-09-30')], 1234], ['a 52-week year, days apart', [f('100', '2025-06-29', '2025-09-27')], 1234], ['a fall', [f('224.68', '2025-07-01', '2025-09-30')], -5000],
  ['the quarter before', [f('100', '2026-04-01', '2026-06-30')], null], ['nine months, not three', [f('100', '2025-01-01', '2025-09-30')], null], ['another currency', [f('100', '2025-07-01', '2025-09-30', { unit: 'EUR' })], null],
  ['another fact', [f('100', '2025-07-01', '2025-09-30', { key: 'net_income' })], null], ['a loss then', [f('-100', '2025-07-01', '2025-09-30')], null], ['nothing then', [f('0', '2025-07-01', '2025-09-30')], null],
  ['two figures for that period', [f('100', '2025-07-01', '2025-09-30'), f('101', '2025-07-01', '2025-09-30')], null], ['no history', [], null],
])('year over year with %s', (_, facts, bps) => { expect(yearOverYear([q, ...facts], q)?.bps ?? null).toBe(bps); });

test('a margin needs the same period and unit, and names both facts', () => {
  const part = f('33.335', '2026-07-01', '2026-09-30', { key: 'gross_profit' }), whole = f('100', '2026-07-01', '2026-09-30');
  expect(shareOf(part, whole)).toEqual({ bps: 3334, from: [part, whole] });
  expect(shareOf({ ...part, value: '-33.335' }, whole)?.bps).toBe(-3334);
  for (const other of [{ periodEnd: '2026-06-30' }, { periodStart: '2026-01-01' }, { unit: 'EUR' }, { value: '0' }]) expect(shareOf(part, { ...whole, ...other })).toBeNull();
});

// ---- Finnhub ----
test('earnings dates: one call for the market, our names only', async () => {
  const e = { date: '2027-01-21', epsActual: null, epsEstimate: 1.25, hour: 'amc', revenueActual: null, revenueEstimate: 5e9, symbol: 'AAA' };
  const { client, asked } = using({ 'finnhub.earnings_calendar': () => Response.json({ earningsCalendar: [e, { ...e, symbol: 'ZZZ' }, { ...e, date: 'soon' }, { ...e, hour: '' }, { ...e, date: '2026-12-28' }, { ...e, date: '2027-01-29' }] }) });
  const got = await new FinnhubEvents(client).earnings(['AAA'], '2026-12-29', '2027-01-28');
  expect(got.rows.map(r => [r.symbol, r.hour, r.epsEstimate, r.epsActual, r.revenueEstimate])).toEqual([['AAA', 'amc', '1.25', null, '5000000000'], ['AAA', null, '1.25', null, '5000000000']]);
  expect([got.bad, asked.length]).toEqual([3, 1]);
});

test('surprises and recommendation counts', async () => {
  const { client } = using();
  const events = new FinnhubEvents(client);
  expect((await events.surprises('AAA')).rows[0]).toMatchObject({ period: '2026-09-30', epsActual: '1.2', epsEstimate: '1.1' });
  expect((await events.recommendations('AAA')).rows[0]).toMatchObject({ period: '2026-12-01', strongBuy: 12, buy: 20, hold: 7, sell: 1, strongSell: 0 });
  const bad = using({ 'finnhub.recommendations': () => Response.json([{ period: '2026-12-01', strongBuy: -1, buy: 0, hold: 0, sell: 0, strongSell: 0 }]) });
  expect(await new FinnhubEvents(bad.client).recommendations('AAA')).toMatchObject({ rows: [], bad: 1 });
});

test('results and counts for a period still to come are refused', async () => {
  const { client } = using({ 'finnhub.earnings': () => Response.json([{ actual: 1, estimate: 1, period: '2027-03-31' }]), 'finnhub.recommendations': () => Response.json([{ period: '2027-01-01', strongBuy: 1, buy: 1, hold: 1, sell: 1, strongSell: 1 }]) });
  const events = new FinnhubEvents(client);
  expect([await events.surprises('AAA'), await events.recommendations('AAA')]).toMatchObject([{ rows: [], bad: 1 }, { rows: [], bad: 1 }]);
});

test('a story with a bad picture link stays, without the picture', async () => {
  const n = { id: 5, headline: 'News', datetime: Date.parse('2026-12-28T12:00:00Z') / 1000, summary: '', source: 'Wire', url: 'https://news.example/5' };
  const { client } = using({ 'finnhub.company_news': () => Response.json(['https://', `https://i.example/${'x'.repeat(2000)}`, 'https://a:b@i.example/', null].map((image, k) => ({ ...n, id: k + 1, image }))) });
  expect(await new FinnhubNews(client).since(['AAA'], '2026-12-28T06:00:00Z', '2026-12-29T21:15:00Z')).toMatchObject({ bad: 0, rows: [{ imageUrl: null }, { imageUrl: null }, { imageUrl: null }, { imageUrl: null }] });
});

test('backup news: one call a name, from the time asked for, cleaned like the rest', async () => {
  const at = (iso: string): number => Date.parse(iso) / 1000;
  const n = { id: 5, headline: '<b>News</b>', datetime: at('2026-12-28T12:00:00Z'), summary: '', source: 'Wire', url: 'https://news.example/5', image: 'http://i.example/x.jpg' };
  const { client, asked } = using({ 'finnhub.company_news': () => Response.json([n, { ...n, id: 6, datetime: at('2026-12-28T01:00:00Z') }, { ...n, id: 7, datetime: at('2026-12-29T22:00:00Z') }, { ...n, id: 8, url: 'http://news.example/8' }]) });
  const got = await new FinnhubNews(client).since(['AAA', 'BBB'], '2026-12-28T06:00:00Z', '2026-12-29T21:15:00Z');
  expect(got.rows.map(r => [r.providerId, r.headline, r.summary, r.imageUrl, r.symbols])).toEqual([['5:AAA', 'News', null, null, ['AAA']], ['5:BBB', 'News', null, null, ['BBB']]]);
  expect([got.bad, asked.length]).toEqual([4, 2]);
  expect(new URL(asked[0]!.url).search).toBe('?symbol=AAA&from=2026-12-28&to=2026-12-29');
});
