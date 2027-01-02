// DAT-003, DAT-007, DAT-010 to 013, DAT-015, DAT-020, DBS-003, DBS-004: Alpaca's prices, calendar and news, and how they are stored.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { AlpacaNews, AlpacaPrices } from '../src/providers/alpaca.ts';
import { clip, date, decimal, link, plain, time } from '../src/providers/check.ts';
import { ProviderClient } from '../src/providers/client.ts';
import type { Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import type { Bar, NewsItem, Stored } from '../src/providers/types.ts';
import { fromNewYork, newYorkClock } from '../src/providers/zones.ts';
import { addBars, addHistory, barsAsOf } from '../src/storage/bars.ts';
import { news } from '../src/run/collect.ts';
import { addNews, headlineKey, newsAsOf } from '../src/storage/news.ts';
import { noteSlow, writeRows } from '../src/storage/write.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB;
beforeEach(async () => { await DB.batch(['raw_fetches', 'bars_daily', 'news_items', 'news_symbols'].map(t => DB.prepare(`DELETE FROM ${t}`))); });

const NOW = Date.parse('2026-12-29T21:15:00.000Z');
const using = (over: Partial<Record<Endpoint, FakeAnswer>> = {}): { client: ProviderClient; asked: URL[] } => {
  const asked: URL[] = [];
  let now = NOW;
  const fake = fakeProviders(over);
  return { asked, client: new ProviderClient(makeEnv(), { clock: { now: () => now, sleep: async ms => { now += ms; } }, transport: r => { asked.push(new URL(r.url)); return fake(r); } }) };
};
const query = (url: URL): Record<string, string> => Object.fromEntries(url.searchParams);
const b = (t: string, c: unknown = 10, over: object = {}): object => ({ t, o: c, h: c, l: c, c, v: 1, ...over });

// ---- bars ----
test('shares: adjusted daily bars of the asked feed, by New York day in winter and in summer', async () => {
  const { client, asked } = using({ 'alpaca.stock_bars': () => Response.json({ bars: { AAA: [b('2026-07-01T04:00:00Z', 178.21), b('2026-12-28T05:00:00Z', 103.9)] }, next_page_token: null }) });
  const got = await new AlpacaPrices(client).shares(['AAA', 'BRK.B'], '2026-07-01', '2026-12-29T20:59:00Z', 'sip');
  expect(query(asked[0]!)).toEqual({ symbols: 'AAA,BRK.B', timeframe: '1Day', limit: '10000', start: '2026-07-01', end: '2026-12-29T20:59:00Z', feed: 'sip', adjustment: 'all' });
  expect(got.rows.map(r => [r.sessionDate, r.close, r.source])).toEqual([['2026-07-01', '178.21', 'sip'], ['2026-12-28', '103.9', 'sip']]);
  expect([got.bad, got.complete]).toEqual([0, true]);
});

test('coins: UTC days, and tiny prices with more decimals than we keep', async () => {
  const { client, asked } = using({ 'alpaca.coin_bars': () => new Response('{"bars":{"SHIB/USD":[{"t":"2026-12-28T00:00:00Z","o":2.33e-06,"h":2.5e-06,"l":2.3e-06,"c":2.33000049e-06,"v":0}]},"next_page_token":null}') });
  const got = await new AlpacaPrices(client).coins(['SHIB/USD'], '2026-12-28', '2026-12-28');
  expect(asked[0]!.pathname).toBe('/v1beta3/crypto/us/bars');
  expect(got.rows[0]).toMatchObject({ symbol: 'SHIB/USD', sessionDate: '2026-12-28', open: '0.00000233', close: '0.00000233', volume: '0', source: 'alpaca_us' });
});

test.each<[string, unknown]>([
  ['a price of zero', b('2026-12-28T05:00:00Z', 0)], ['a negative price', b('2026-12-28T05:00:00Z', -1)], ['no close', b('2026-12-28T05:00:00Z', 10, { c: null })],
  ['text for a price', b('2026-12-28T05:00:00Z', 10, { c: 'ten' })], ['a negative volume', b('2026-12-28T05:00:00Z', 10, { v: -1 })], ['a high under the close', b('2026-12-28T05:00:00Z', 10, { h: 9.99 })],
  ['a low over the open', b('2026-12-28T05:00:00Z', 10, { l: 10.01 })], ['a day that is not there', b('2026-02-30T05:00:00Z')], ['not the start of a New York day', b('2026-12-28T04:00:00Z')], ['no time', b('')], ['nothing', null],
])('a bar with %s is counted and left out, and the good one beside it stays', async (_, item) => {
  const { client } = using({ 'alpaca.stock_bars': () => Response.json({ bars: { AAA: [item, b('2026-12-24T05:00:00Z')] }, next_page_token: null }) });
  const got = await new AlpacaPrices(client).shares(['AAA'], '2026-12-01', '2026-12-28', 'sip');
  expect([got.rows.length, got.bad]).toEqual([1, 1]);
});

test('a coin bar that does not start at midnight UTC, and a name nobody asked for, are left out', async () => {
  const { client } = using({ 'alpaca.coin_bars': () => Response.json({ bars: { 'BTC/USD': [b('2026-12-28T05:00:00Z')], 'ETH/USD': [b('2026-12-28T00:00:00Z')] } }) });
  expect(await new AlpacaPrices(client).coins(['BTC/USD'], '2026-12-28', '2026-12-28')).toMatchObject({ rows: [], bad: 2 });
});

test('a bar outside the days asked for is counted and left out', async () => {
  const days = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28'];
  const shares = using({ 'alpaca.stock_bars': () => Response.json({ bars: { AAA: days.map(d => b(`${d}T05:00:00Z`)) } }) });
  const got = await new AlpacaPrices(shares.client).shares(['AAA'], '2026-12-23', '2026-12-24', 'sip');
  expect([got.rows.map(r => r.sessionDate), got.bad]).toEqual([['2026-12-23', '2026-12-24'], 2]);
  // Three in the morning in London is still the day before in New York.
  expect((await new AlpacaPrices(shares.client).shares(['AAA'], '2026-12-23', '2026-12-28T03:00:00Z', 'sip')).rows.map(r => r.sessionDate)).toEqual(['2026-12-23', '2026-12-24']);
  const coins = using({ 'alpaca.coin_bars': () => Response.json({ bars: { 'BTC/USD': days.map(d => b(`${d}T00:00:00Z`)) } }) });
  expect((await new AlpacaPrices(coins.client).coins(['BTC/USD'], '2026-12-23', '2026-12-24')).rows.map(r => r.sessionDate)).toEqual(['2026-12-23', '2026-12-24']);
});

test('an answer without its part for the rows is not complete, and bars say which names are missing', async () => {
  for (const answer of [{}, { bars: null }, { bars: [] }]) {
    const { client } = using({ 'alpaca.stock_bars': () => Response.json(answer) });
    expect(await new AlpacaPrices(client).shares(['AAA', 'BBB'], '2026-12-01', '2026-12-28', 'sip')).toEqual({ rows: [], bad: 1, complete: false, unknown: [], missing: ['AAA', 'BBB'] });
  }
  const some = using({ 'alpaca.stock_bars': () => Response.json({ bars: { AAA: [b('2026-12-28T05:00:00Z')], BBB: [b('2026-12-28T05:00:00Z', 0)], CCC: [] } }) });
  expect(await new AlpacaPrices(some.client).shares(['AAA', 'BBB', 'CCC', 'DDD'], '2026-12-01', '2026-12-28', 'sip')).toMatchObject({ complete: true, missing: ['BBB', 'CCC', 'DDD'] });
  const others = using({ 'alpaca.corporate_actions': () => Response.json({}), 'alpaca.news': () => Response.json({}) });
  expect(await new AlpacaPrices(others.client).changes(['AAA'], '2026-12-01', '2026-12-28')).toMatchObject({ complete: false, bad: 1 });
  expect(await new AlpacaNews(others.client).since(['AAA'], '2026-12-27T21:15:00Z', '2026-12-28T21:15:00Z', ['AAA'])).toMatchObject({ complete: false, bad: 2, cut: ['AAA'] }); // asked twice
});

const paged = (...answers: (() => Response)[]): FakeAnswer => url => answers[Number(url.searchParams.get('page_token') ?? 0)]!();
const page = (day: string, next: string | null) => (): Response => Response.json({ bars: { AAA: [b(`${day}T05:00:00Z`)] }, next_page_token: next });
test('every page is read, each with its own raw file', async () => {
  const { client, asked } = using({ 'alpaca.stock_bars': paged(page('2026-12-23', '1'), page('2026-12-24', '2'), page('2026-12-28', null)) });
  const got = await new AlpacaPrices(client).shares(['AAA'], '2026-12-23', '2026-12-28', 'sip');
  expect(got.rows.map(r => r.sessionDate)).toEqual(['2026-12-23', '2026-12-24', '2026-12-28']);
  expect(new Set(got.rows.map(r => r.rawId)).size).toBe(3);
  expect(asked.map(u => u.searchParams.get('page_token'))).toEqual([null, '1', '2']);
  expect(got.complete).toBe(true);
});

test('a page that cannot be had keeps what came before and says it is not complete; so does a page that repeats', async () => {
  const cut = using({ 'alpaca.stock_bars': paged(page('2026-12-23', '1'), () => new Response('', { status: 403 })) });
  const got = await new AlpacaPrices(cut.client).shares(['AAA'], '2026-12-23', '2026-12-28', 'sip');
  expect([got.rows.length, got.complete, cut.client.drops.length]).toEqual([1, false, 1]);
  const loop = using({ 'alpaca.stock_bars': paged(page('2026-12-23', '1'), page('2026-12-24', '1')) });
  expect((await new AlpacaPrices(loop.client).shares(['AAA'], '2026-12-23', '2026-12-28', 'sip')).complete).toBe(false);
  expect(loop.asked).toHaveLength(2);
});

test('a name Alpaca refuses is left out on the pages that follow too', async () => {
  const { client, asked } = using({ 'alpaca.stock_bars': url => (url.searchParams.get('symbols')!.includes('GONE') ? new Response('invalid symbol: GONE', { status: 400 }) : Response.json({ bars: { AAA: [b(url.searchParams.get('page_token') ? '2026-12-28T05:00:00Z' : '2026-12-24T05:00:00Z')] }, next_page_token: url.searchParams.get('page_token') ? null : 'more' })) });
  expect(await new AlpacaPrices(client).shares(['AAA', 'GONE'], '2026-12-01', '2026-12-28', 'sip')).toMatchObject({ complete: true, missing: ['GONE'], unknown: ['GONE'], rows: [{ symbol: 'AAA' }, { symbol: 'AAA' }] });
  expect(asked.map(r => r.searchParams.get('symbols'))).toEqual(['AAA,GONE', 'AAA', 'AAA']);
});
test('no names, no call', async () => {
  const { client, asked } = using();
  const prices = new AlpacaPrices(client);
  expect(await prices.shares([], '2026-12-01', '2026-12-28', 'sip')).toEqual({ rows: [], bad: 0, complete: true, missing: [] });
  expect(await prices.changes([], '2026-12-01', '2026-12-28')).toEqual({ rows: [], bad: 0, complete: true, unknown: [] });
  expect(asked).toEqual([]);
});

// ---- the calendar (DAT-015) ----
test('sessions carry their open and close in UTC, short days included', async () => {
  const { client } = using();
  expect((await new AlpacaPrices(client).sessions('2026-12-23', '2026-12-28')).rows.map(s => [s.date, s.opensAt, s.closesAt])).toEqual([
    ['2026-12-23', '2026-12-23T14:30:00.000Z', '2026-12-23T21:00:00.000Z'],
    ['2026-12-24', '2026-12-24T14:30:00.000Z', '2026-12-24T18:00:00.000Z'],
    ['2026-12-28', '2026-12-28T14:30:00.000Z', '2026-12-28T21:00:00.000Z'],
  ]);
});

test('New York time on both sides of each clock change', () => {
  expect(fromNewYork('2026-03-06', '09:30')).toBe('2026-03-06T14:30:00.000Z');
  expect(fromNewYork('2026-03-09', '09:30')).toBe('2026-03-09T13:30:00.000Z');
  expect(fromNewYork('2026-10-30', '16:00')).toBe('2026-10-30T20:00:00.000Z');
  expect(fromNewYork('2026-11-02', '16:00')).toBe('2026-11-02T21:00:00.000Z');
  expect(newYorkClock(Date.parse('2026-12-29T05:00:00Z'))).toBe('2026-12-29T00:00:00');
});

test('a calendar with a bad day in it is not complete', async () => {
  const day = { date: '2026-12-28', open: '09:30', close: '16:00' };
  for (const wrong of [{ close: '09:30' }, { open: '9:30' }, { date: '2026-13-01' }, { close: '24:00' }]) {
    const { client } = using({ 'alpaca.calendar': () => Response.json([day, { ...day, ...wrong }]) });
    expect(await new AlpacaPrices(client).sessions('2026-12-28', '2026-12-28')).toMatchObject({ bad: 1, complete: false });
  }
});

// ---- changes to past prices (DAT-013) ----
test.each<[string, object, readonly [string, string] | null]>([
  ['5% more', { rate: 1.05, additional_rate: 0.05 }, ['1.05', '1']], ['a third more', { rate: 1.333333, additional_rate: 0.333333 }, ['1.333333', '1']], ['no second figure', { rate: 1.05 }, ['1.05', '1']], ['an empty one', { rate: 1.05, additional_rate: null }, ['1.05', '1']],
  ['the additional shares in place of all', { rate: 0.05 }, null], ['no change', { rate: 1 }, null], ['two that disagree', { rate: 1.05, additional_rate: 1.05 }, null], ['a second one that is no figure', { rate: 1.05, additional_rate: 'x' }, null], ['no rate', { additional_rate: 0.05 }, null],
])('a stock dividend with %s', async (_, figures, rates) => {
  const { client } = using({ 'alpaca.corporate_actions': () => Response.json({ next_page_token: null, corporate_actions: { stock_dividends: [{ symbol: 'AAA', ex_date: '2026-12-23', ...figures }] } }) });
  const got = await new AlpacaPrices(client).changes(['AAA'], '2026-11-29', '2027-03-29');
  expect([got.rows.map(r => r.rates), got.bad]).toEqual(rates ? [[rates], 0] : [[], 1]);
});
test('a dividend gives its amount and currency, and one that cannot be read has none and is still a change', async () => {
  const item = { id: 'e1', symbol: 'AAA', ex_date: '2026-12-28', rate: 0.125 };
  const { client } = using({ 'alpaca.corporate_actions': () => Response.json({ next_page_token: null, corporate_actions: { cash_dividends: [item, { ...item, currency: '' }, { ...item, currency: 'CAD' }, { ...item, currency: 'usd' }, { ...item, rate: 0 }, { ...item, id: undefined }] } }) });
  const got = await new AlpacaPrices(client).changes(['AAA'], '2026-11-29', '2027-03-29');
  expect([got.rows.map(r => [r.id, r.amount, r.currency]), got.bad]).toEqual([[['e1', '0.125', null], ['e1', '0.125', null], ['e1', '0.125', 'CAD'], ['e1', null, null], ['e1', null, null], [null, '0.125', null]], 0]);
});
test('a merger is told for the name that goes, not for the one that buys it', async () => {
  const item = { id: 'm1', acquiree_symbol: 'AAA', acquirer_symbol: 'BBB', effective_date: '2027-01-20', process_date: '2027-01-20' };
  const { client, asked } = using({ 'alpaca.corporate_actions': () => Response.json({ next_page_token: null, corporate_actions: { cash_mergers: [{ ...item, rate: 5.37 }], stock_mergers: [{ ...item, acquirer_rate: 0.9, acquiree_rate: 1 }], stock_and_cash_mergers: [item, { ...item, acquiree_symbol: 'ZZZ', acquirer_symbol: 'AAA' }] } }) });
  const got = await new AlpacaPrices(client).changes(['AAA', 'BBB'], '2026-11-29', '2027-03-29');
  expect(got.rows.map(r => [r.symbol, r.kind, r.exDate, r.amount, r.factor])).toEqual(['cash_merger', 'stock_merger', 'stock_and_cash_merger'].map(k => ['AAA', k, '2027-01-20', null, null]));
  expect(asked[0]!.searchParams.get('types')).toContain('cash_merger,stock_merger,stock_and_cash_merger');
});

test('each kind of change gives its name and the day its price moved, which for a dividend is not the day it is processed', async () => {
  const { client, asked } = using({ 'alpaca.corporate_actions': () => Response.json({ next_page_token: null, corporate_actions: {
    cash_dividends: [{ symbol: 'AAA', ex_date: '2026-12-28', process_date: '2027-01-12' }],
    reverse_splits: [{ symbol: 'AAA', ex_date: '2026-12-27', process_date: '2026-12-27', new_rate: 1, old_rate: 50 }],
    spin_offs: [{ source_symbol: 'AAA', new_symbol: 'NEW', ex_date: '2026-12-26' }, { source_symbol: 'ZZZ', new_symbol: 'AAA', ex_date: '2026-12-26' }],
    name_changes: [{ old_symbol: 'OLD', new_symbol: 'AAA', process_date: '2026-12-25' }],
    unit_splits: [{ old_symbol: 'AAA', new_symbol: 'X', alternate_symbol: 'Y', effective_date: '2026-12-24', new_rate: 1, old_rate: 1 }], stock_dividends: [{ symbol: 'AAA', ex_date: '2026-12-23', rate: 1.05 }],
    forward_splits: [{ symbol: 'AAA', ex_date: '2026-12-22' }], something_new: [{ symbol: 'AAA' }],
  } }) });
  const got = await new AlpacaPrices(client).changes(['AAA'], '2026-11-29', '2027-03-29');
  expect(got.rows.map(r => [r.symbol, r.kind, r.exDate])).toEqual([['AAA', 'cash_dividend', '2026-12-28'], ['AAA', 'reverse_split', '2026-12-27'], ['AAA', 'spin_off', '2026-12-26'], ['AAA', 'name_change', '2026-12-25'], ['AAA', 'unit_split', '2026-12-24'], ['AAA', 'stock_dividend', '2026-12-23']]);
  expect(got.rows.map(r => r.factor)).toEqual([null, 0.02, null, null, 1, 1.05]);
  expect(got.rows.map(r => r.rates)).toEqual([null, ['1', '50'], null, null, ['1', '1'], ['1.05', '1']]);
  expect(got.bad).toBe(2);
  expect(query(asked[0]!)).toMatchObject({ start: '2026-11-29', end: '2027-03-29', types: 'forward_split,reverse_split,unit_split,cash_dividend,stock_dividend,spin_off,cash_merger,stock_merger,stock_and_cash_merger,name_change' });
});

// ---- storing bars (DAT-003) ----
const bar = (close: string, fetchedAt: string, over: Partial<Bar> = {}): Bar & Stored => ({ symbol: 'AAA', sessionDate: '2026-12-28', open: close, high: close, low: close, close, volume: '1', source: 'sip', rawId: 'raw', fetchedAt, ...over });
const T = (hour: number): string => `2026-12-28T${String(hour).padStart(2, '0')}:00:00.000Z`;
const closes = async (asOf: string, symbols = ['AAA']): Promise<string[]> => (await barsAsOf(DB, symbols, '2026-01-01', '2026-12-31', asOf)).map(r => r.close);
const count = (table: string): Promise<number | null> => DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>('n');

test('a correction is a new row, and a reader sees only what was there at its moment', async () => {
  expect(await addBars(DB, [bar('10', T(10))])).toEqual({ added: 1, lost: 0 });
  expect(await addBars(DB, [bar('11', T(12))])).toEqual({ added: 1, lost: 0 });
  expect(await count('bars_daily')).toBe(2);
  expect(await closes('2026-12-28T09:59:59.999Z')).toEqual([]);
  expect(await closes(T(10))).toEqual(['10']);
  expect(await closes('2026-12-28T10:00:00Z')).toEqual(['10']); // the same moment written the short way
  expect(await closes(T(11))).toEqual(['10']);
  expect(await closes(T(12))).toEqual(['11']);
  await expect(barsAsOf(DB, ['AAA'], '2026-01-01', '2026-12-31', '2026-12-28')).rejects.toThrow('not a UTC time');
});

test('the same bar again adds nothing; the same bar from the other feed does; one that changes back does', async () => {
  await addBars(DB, [bar('10', T(10))]);
  expect(await addBars(DB, [bar('10', T(11))])).toEqual({ added: 0, lost: 0 });
  expect(await addBars(DB, [bar('10', T(12), { source: 'iex' })])).toEqual({ added: 1, lost: 0 });
  expect(await addBars(DB, [bar('10', T(13))])).toEqual({ added: 1, lost: 0 });
  expect(await closes(T(14))).toEqual(['10']);
});

test('a history fetched again is stored whole, unchanged bars included', async () => {
  await addHistory(DB, [bar('10', T(10)), bar('9', T(10), { sessionDate: '2026-12-24' })]);
  expect(await addHistory(DB, [bar('10', T(11)), bar('4.5', T(11), { sessionDate: '2026-12-24' })])).toEqual({ added: 2, lost: 0 });
  expect(await closes(T(10))).toEqual(['9', '10']);
  expect(await closes(T(11))).toEqual(['4.5', '10']);
});

test('a backfill of 20 names and 500 days is stored and read back whole', async () => {
  const names = Array.from({ length: 20 }, (_, k) => `N${k}`);
  const day = (k: number): string => new Date(Date.parse('2025-01-01') + k * 86_400_000).toISOString().slice(0, 10);
  const rows = names.flatMap(symbol => Array.from({ length: 500 }, (_, k) => bar(String(k + 1), T(10), { symbol, sessionDate: day(k) })));
  expect(await addHistory(DB, rows)).toEqual({ added: 10_000, lost: 0 });
  const back = await barsAsOf(DB, names, '2025-01-01', '2026-12-31', T(10));
  expect(back).toHaveLength(10_000);
  expect(back.slice(0, 500).map(r => r.close)).toEqual(Array.from({ length: 500 }, (_, k) => String(k + 1)));
});

test('writes go in groups of at most 50 statements, and a slow one is logged without its values', async () => {
  const sizes: number[] = [];
  const db = { prepare: () => ({ bind: (json: string) => json }), batch: async (s: string[]) => { sizes.push(s.length); return s.map(json => ({ meta: { changes: (JSON.parse(json) as unknown[]).length, duration: 201 } })); } } as unknown as D1Database;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  expect(await writeRows(db, 'INSERT  INTO\n x', Array.from({ length: 25_001 }, () => ({ secret: 'value' })))).toBe(25_001);
  expect(sizes).toEqual([50, 1]);
  expect(warn).toHaveBeenCalledTimes(51);
  expect(warn.mock.calls[0]).toEqual([JSON.stringify({ at: 'slow_query', ms: 201, sql: 'INSERT INTO x' })]);
  noteSlow('x', 200);
  expect(warn).toHaveBeenCalledTimes(51);
  warn.mockRestore();
});

// ---- news (DAT-020) ----
const item = (over: object = {}): object => ({ id: 1, headline: 'A headline', author: 'A', created_at: '2026-12-28T14:00:00Z', updated_at: '2026-12-28T14:00:00Z', summary: 'S', content: '', url: 'https://news.example/1', images: [], symbols: ['AAA'], source: 'benzinga', ...over });
const newsOf = (...items: unknown[]): Partial<Record<Endpoint, FakeAnswer>> => ({ 'alpaca.news': () => Response.json({ news: items, next_page_token: null }) });
const readNews = async (...items: unknown[]): Promise<Awaited<ReturnType<AlpacaNews['since']>>> => new AlpacaNews(using(newsOf(...items)).client).since(['AAA', 'BTC/USD'], '2026-12-27T21:15:00Z', '2026-12-28T21:15:00Z', ['AAA', 'BTC/USD']);

test('news is asked for in groups of 50 names, without the article, and an item in two groups comes once', async () => {
  const names = Array.from({ length: 101 }, (_, k) => `N${k}`);
  const { client, asked } = using(newsOf(item({ symbols: ['N0', 'N100', 'OTHER'] })));
  const got = await new AlpacaNews(client).since(names, '2026-12-27T21:15:00Z', '2026-12-28T21:15:00Z', names);
  expect(asked.map(u => u.searchParams.get('symbols')!.split(',').length)).toEqual([50, 50, 1]);
  expect(query(asked[0]!)).toMatchObject({ start: '2026-12-27T21:15:00Z', end: '2026-12-28T21:15:00Z', limit: '50', sort: 'desc', include_content: 'false' });
  expect(got.rows.map(r => r.symbols)).toEqual([['N0', 'N100']]);
});

test('over more than two days news is asked for in groups of 10; a refused name is told, also when it was the only one left', async () => {
  const names = [...Array.from({ length: 10 }, (_, k) => `N${k}`), 'GONE'];
  const { client, asked } = using({ 'alpaca.news': url => (url.searchParams.get('symbols')!.split(',').includes('GONE') ? new Response('{"message":"invalid symbol: GONE"}', { status: 400 }) : Response.json({ news: [], next_page_token: null })) });
  expect(await new AlpacaNews(client).since(names, '2026-12-18T21:15:00Z', '2026-12-28T21:15:00Z', names)).toEqual({ rows: [], bad: 0, complete: true, unknown: ['GONE'], cut: [], asked: 1 });
  expect(asked.map(u => u.searchParams.get('symbols')!.split(',').length)).toEqual([10, 1]);
});

test('a group whose news is cut off is asked about again in two halves, and only the names of a half that is cut too are told', async () => {
  const { client, asked } = using({ 'alpaca.news': url => (url.searchParams.get('symbols')!.includes('BUSY') ? Response.json({ news: [], next_page_token: 'again' }) : Response.json({ news: [], next_page_token: null })) });
  expect(await new AlpacaNews(client).since(['A', 'B', 'BUSY', 'D'], '2026-12-27T21:15:00Z', '2026-12-28T21:15:00Z', ['A', 'B', 'BUSY', 'D'])).toMatchObject({ complete: false, cut: ['BUSY', 'D'] });
  expect([...new Set(asked.map(u => u.searchParams.get('symbols')))]).toEqual(['A,B,BUSY,D', 'A,B', 'BUSY,D']);
});

test('a story that cannot be read is missing for the names it is filed under, or for its group when it says none; one about others is no loss', async () => {
  const cut = async (...items: unknown[]): Promise<string[]> => (await new AlpacaNews(using(newsOf(...items)).client).since(['AAA', 'BBB', 'BTC/USD'], '2026-12-27T21:15:00Z', '2026-12-28T21:15:00Z', ['AAA', 'BBB', 'BTC/USD'])).cut;
  expect(await cut(item(), item({ id: 2, headline: undefined, symbols: ['BBB', 'OTHER'] }))).toEqual(['BBB']);
  expect(await cut(item({ headline: undefined, symbols: ['BTCUSD'] }))).toEqual(['BTC/USD']);
  for (const symbols of [undefined, [], [7]]) expect(await cut(item({ headline: undefined, symbols }))).toEqual(['AAA', 'BBB', 'BTC/USD']);
  expect(await cut(item({ symbols: ['OTHER'] }), item({ headline: undefined, symbols: ['OTHER'] }))).toEqual([]);
});

test('not one story about fifty shares is a silent source, and everybody waits; about fewer it can be a quiet day, and one story is enough', async () => {
  const names = (n: number): string[] => [...Array.from({ length: n }, (_, k) => `Q${k}`), 'BTC/USD'], ask = async (n: number, ...items: unknown[]): Promise<{ left: number; note: string | null }> => {
    const got = await news({ db: DB, client: using(newsOf(...items)).client, now: () => Date.parse('2026-12-28T21:15:00Z') }, [{ since: '2026-12-27T21:15:00.000Z', names: names(n) }], names(n));
    return { left: got.value.left.length, note: got.note };
  };
  expect(await ask(50)).toEqual({ left: 51, note: 'not one story about any share; the news was not whole for 51 of 51 names; stories: 0, about 0 of 50 shares' });
  expect(await ask(50, item({ symbols: ['BTCUSD'] }))).toMatchObject({ left: 51 }); // a coin's story says nothing of the shares
  expect([(await ask(49)).left, (await ask(50, item({ symbols: ['Q7'] }))).left]).toEqual([0, 0]);
});

test('a story keeps every name of the evening it is filed under, whichever was asked about, and an unreadable one is missing only for those asked', async () => {
  const since = (given: object, asked: string[]): ReturnType<AlpacaNews['since']> => new AlpacaNews(using(newsOf(item(given))).client).since(asked, '2026-12-18T21:15:00Z', '2026-12-28T21:15:00Z', ['AAA', 'BBB', 'BTC/USD']);
  expect((await since({ symbols: ['AAA', 'BBB', 'BTCUSD', 'OTHER'] }, ['BBB'])).rows.map(r => r.symbols)).toEqual([['AAA', 'BBB', 'BTC/USD']]);
  expect((await since({ symbols: ['AAA', 'BBB'], headline: undefined }, ['BBB'])).cut).toEqual(['BBB']);
});

test('two questions of one reading keep a shared story for both, and only the shares asked about count as told of', async () => {
  const at = Date.parse('2026-12-28T21:15:00Z'), since = '2026-12-27T21:15:00.000Z', all = ['AAA', 'BBB'];
  const read = (asks: string[][]): ReturnType<typeof news> => news({ db: DB, client: using(newsOf(item({ symbols: all }))).client, now: () => at }, asks.map(names => ({ since, names })), all);
  expect((await read([['AAA']])).note).toBe('stories: 1, about 1 of 1 shares');
  await read([['AAA'], ['BBB']]); await read([['BBB'], ['AAA']]);
  expect([(await newsAsOf(DB, all, since, '2027-01-01T00:00:00Z')).map(n => n.symbol), await count('news_items')]).toEqual([all, 1]);
});

test('coins are asked for and answered the way the news writes them', async () => {
  const { client, asked } = using(newsOf(item({ symbols: ['BTCUSD', 'BTC/USD'] })));
  const got = await new AlpacaNews(client).since(['BTC/USD'], '2026-12-27T21:15:00Z', '2026-12-28T21:15:00Z', ['BTC/USD']);
  expect(asked[0]!.searchParams.get('symbols')).toBe('BTCUSD');
  expect(got.rows[0]!.symbols).toEqual(['BTC/USD']);
});

test('an item becomes plain text, short, with its own source and one picture', async () => {
  const { rows } = await readNews(item({ headline: ' Alpha&#39;s <b>big</b>\n day &amp; more ', summary: `<p>${'word '.repeat(100)}</p>`, content: 'the whole article', author: '', source: 'fiscal.ai', images: [{ size: 'thumb', url: 'https://i.example/t.jpg' }, { size: 'small', url: 'https://i.example/s.jpg' }] }));
  expect(rows[0]).toMatchObject({ headline: "Alpha's big day & more", author: null, source: 'fiscal.ai', imageUrl: 'https://i.example/s.jpg', publishedAt: '2026-12-28T14:00:00.000Z' });
  expect(rows[0]!.summary!.length).toBeLessThanOrEqual(300);
  expect(rows[0]!.summary).toMatch(/word…$/);
  expect(JSON.stringify(rows)).not.toContain('whole article');
});

test.each<[string, object]>([['no link', { url: null }], ['a link that is not https', { url: 'http://news.example/1' }], ['a time still to come', { created_at: '2026-12-28T21:15:01Z' }], ['a change still to come', { updated_at: '2026-12-28T21:15:01Z' }], ['a script for a link', { url: 'javascript:alert(1)' }], ['a link with a password', { url: 'https://a:b@news.example/' }], ['an empty headline', { headline: ' <i></i> ' }], ['no id', { id: '1' }], ['a time without a zone', { created_at: '2026-12-28T14:00:00' }], ['none of our names', { symbols: ['ZZZ'] }]])('news with %s is counted and left out', async (_, over) => {
  expect(await readNews(item(over), item({ id: 2 }))).toMatchObject({ rows: [{ providerId: '2' }], bad: 1 });
});

test('a story without a usable update time or picture link stays, without them', async () => {
  const picture = (url: string): object => ({ images: [{ size: 'small', url }] });
  const { rows, bad } = await readNews(item({ id: 1, updated_at: undefined }), item({ id: 2, updated_at: 'just now' }), item({ id: 3, ...picture(`https://i.example/${'x'.repeat(2000)}`) }), item({ id: 4, ...picture('https://a:b@i.example/s.jpg') }), item({ id: 5, ...picture('https://') }));
  expect(rows.map(r => [r.providerId, r.updatedAt === null, r.imageUrl])).toEqual([['1', true, null], ['2', true, null], ['3', false, null], ['4', false, null], ['5', false, null]]);
  expect(bad).toBe(0);
});

test('a picture that is not https is left off, and the item stays', async () => {
  expect((await readNews(item({ images: [{ size: 'small', url: 'http://i.example/s.jpg' }, 'x'] }))).rows[0]!.imageUrl).toBeNull();
});

const story = (over: Partial<NewsItem & Stored> = {}): NewsItem & Stored => ({ provider: 'alpaca', providerId: '1', kind: 'news', headline: 'A headline', summary: null, source: 'benzinga', author: null, url: 'https://news.example/1', imageUrl: null, publishedAt: T(9), updatedAt: T(9), symbols: ['AAA', 'BBB'], rawId: 'raw', fetchedAt: T(10), ...over });
test('one item twice in one answer, and one name twice in an item, are stored once', async () => {
  expect(await addNews(DB, [story({ symbols: ['AAA', 'AAA'] }), story({ symbols: ['AAA', 'AAA'] }), story({ providerId: '2' })])).toEqual({ added: 2, lost: 0 });
  expect(await addNews(DB, [story({ headline: 'Another version, fetched in the same moment' })])).toEqual({ added: 0, lost: 1 });
  expect([await count('news_items'), await count('news_symbols')]).toEqual([2, 3]);
});
test('news is stored once however often it is fetched, and read by name as of a moment', async () => {
  expect(await addNews(DB, [story()])).toEqual({ added: 1, lost: 0 });
  expect(await addNews(DB, [story({ fetchedAt: T(11) })])).toEqual({ added: 0, lost: 0 });
  expect([await count('news_items'), await count('news_symbols')]).toEqual([1, 2]);
  expect(await newsAsOf(DB, ['AAA', 'BBB'], T(0), '2026-12-28T09:59:59.999Z')).toEqual([]);
  expect((await newsAsOf(DB, ['AAA', 'BBB', 'CCC'], T(0), T(10))).map(n => n.symbol)).toEqual(['AAA', 'BBB']);
  expect(await newsAsOf(DB, ['AAA'], '2026-12-28T09:00:00.001Z', T(10))).toEqual([]);
});

test('an item cut off before its names were stored gets them when the step runs again', async () => {
  await addNews(DB, [story()]);
  await DB.prepare('DELETE FROM news_symbols').run();
  expect(await addNews(DB, [story({ fetchedAt: T(11) })])).toEqual({ added: 0, lost: 0 });
  expect(await newsAsOf(DB, ['AAA'], T(0), T(12))).toHaveLength(1);
});

test('two different bars for one day in one answer: the second cannot be kept, and that is counted', async () => {
  expect(await addHistory(DB, [bar('10', T(10)), bar('11', T(10))])).toEqual({ added: 1, lost: 1 });
});

test('a corrected story is a version of its own, and the first one is read until the correction came', async () => {
  await addNews(DB, [story({ headline: 'Profit doubled' })]);
  const got = await addNews(DB, [story({ headline: 'Profit halved', updatedAt: T(11), fetchedAt: T(12), symbols: ['AAA'] })]);
  const read = async (hour: number): Promise<string[]> => (await newsAsOf(DB, ['AAA', 'BBB'], T(0), T(hour))).map(n => `${n.symbol} ${n.headline}`);
  expect(await read(11)).toEqual(['AAA Profit doubled', 'BBB Profit doubled']);
  expect(got).toEqual({ added: 1, lost: 0 });
  expect(await read(12)).toEqual(['AAA Profit halved']);
});

test('characters nobody sees are taken out, and a cut never leaves half a character', () => {
  expect(plain('pay\u200bpal \u202egnp\u202c a\ufe0fb \u{e0101}c\u{e0041}')).toBe('paypal gnp ab c');
  expect(clip(`${'a'.repeat(8)}\u{1f600}bc`, 10)).toBe(`${'a'.repeat(8)}…`);
  expect(plain(`${'a'.repeat(4999)}\u{1f600}`)).toBe('a'.repeat(4999));
});

test('no text takes long to clean', () => {
  const started = performance.now();
  for (const piece of ['&lt;', '<', '&', '&#', ' ', '\u202e', '<a ']) expect(plain(piece.repeat(250_000)).length).toBeLessThanOrEqual(5000);
  expect(performance.now() - started).toBeLessThan(1000);
});

test('the same headline from two sources has one key', () => {
  expect(headlineKey('Alpha’s  Q3: Profit UP 5%!')).toBe(headlineKey("alpha's q3 profit up 5"));
  expect(headlineKey('Profit up 5')).not.toBe(headlineKey('Profit up 6'));
});

// ---- the checks themselves (DAT-007) ----
test('checks', () => {
  expect([decimal(1e-9), decimal('12.50'), decimal(0, 'zero or more'), decimal(1.0000000006)]).toEqual(['0.000000001', '12.5', '0', '1.000000001']);
  for (const v of [NaN, Infinity, null, '', '1,000', true]) expect(() => decimal(v)).toThrow();
  expect(() => decimal(4e-10, 'above zero')).toThrow('out of range'); // rounds to nothing
  for (const v of ['2026-02-29', '2026-1-1', 20260101]) expect(() => date(v)).toThrow();
  expect(time('2026-12-28T09:00:00-05:00')).toBe('2026-12-28T14:00:00.000Z');
  for (const v of ['2026-12-28', '2026-12-28T25:00:00Z', '2026-02-30T00:00:00Z']) expect(() => time(v)).toThrow();
  expect(link('https://a.example/x?y=1')).toBe('https://a.example/x?y=1');
  for (const v of ['http://a.example', 'ftp://a.example', '/x', 'data:text/html,x']) expect(() => link(v)).toThrow();
  expect(plain('&lt;script&gt; a&#x26;b &bogus; &#0; \u202eabc')).toBe('<script> a&b &bogus; abc'); // text, never markup: the app shows it as text
  expect([clip('abc', 3), clip('abcd', 3), clip('one two three', 9)]).toEqual(['abc', 'ab…', 'one two…']);
});

// ---- reading only as of a moment (DBS-003) ----
test('no code outside storage/ selects from the provider tables', () => {
  const files = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  const tables = 'universe_members|raw_fetches|bars_daily|news_items|news_symbols|sec_filings|company_facts|earnings_events|analyst_recs|economic_events|coin_stats|list_reads|listed_splits|listed_events';
  const found = Object.entries(files).filter(([, code]) => new RegExp(`\\b(FROM|JOIN)\\s+(${tables})\\b`).test(code)).map(([name]) => name.replace('../src/', ''));
  // The health check shows each provider's last answer: it is about now, and no run reads it.
  expect(found.filter(f => !f.startsWith('storage/'))).toEqual(['routes/health.ts']);
  expect(found).toContain('storage/bars.ts'); // the search does find things
  // Test databases have no guard against DELETE (setup.ts), so a DELETE in the product would pass here and fail live. A table whose
  // name is put in by code counts as well.
  const changes = (code: string): string[] => [...code.matchAll(new RegExp(`\\b(DELETE\\s+FROM|UPDATE(?:\\s+OR\\s+\\w+)?|(?<!OR\\s)REPLACE\\s+INTO|INSERT\\s+OR\\s+REPLACE\\s+INTO)\\s+(?:(?:${tables})\\b|\\$\\{)[^\\n]{0,24}`, 'gi'))].map(m => m[0].trim());
  expect(Object.entries(files).flatMap(([name, code]) => changes(code).map(what => `${name.replace('../src/', '')}: ${what}`))).toEqual(['storage/universe.ts: UPDATE universe_members SET valid_to = ?1 WHERE']);
  for (const planted of ["db.prepare('DELETE FROM bars_daily WHERE 1')", '`DELETE FROM ${table}`', '"update news_items set url = 1"', "'INSERT OR REPLACE INTO coin_stats'"]) expect(changes(planted), planted).toHaveLength(1);
});

test('a version that was stored before and has had another after it is the newest again when it is said anew; unchanged it is stored once', async () => {
  const of = (symbols: string[], h: number): ReturnType<typeof story> => story({ symbols, fetchedAt: T(h) }), both = ['AAA', 'BBB'], less = ['BBB'];
  const names = async (h: number): Promise<string[]> => (await newsAsOf(DB, both, '2026-01-01T00:00:00Z', T(h))).map(n => n.symbol);
  const got: unknown[] = [];
  for (const s of [of(both, 10), of(both, 11), of(less, 12), of(less, 13), of(both, 14), of(both, 15), of(less, 16)]) got.push(await addNews(DB, [s]));
  expect(got).toEqual([1, 0, 1, 0, 1, 0, 1].map(added => ({ added, lost: 0 })));
  expect([await names(11), await names(13), await names(15), await names(16)]).toEqual([both, less, both, less]);
});
