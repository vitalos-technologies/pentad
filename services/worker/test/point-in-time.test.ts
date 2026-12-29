// DAT-003, DBS-003, the Phase 1 gate: one row that was there in time and one that came a millisecond too late, in front of every
// reader of provider data. Not one of them may show the late one.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import * as bars from '../src/storage/bars.ts';
import * as events from '../src/storage/events.ts';
import * as company from '../src/storage/company.ts';
import * as news from '../src/storage/news.ts';
import * as splits from '../src/storage/splits.ts';

const DB = bindings.DB;
const AS_OF = '2026-12-29T21:40:00.000Z', LATE = '2026-12-29T21:40:00.001Z';
const both = <T extends object>(row: T, late: Partial<T>): (T & { rawId: string; fetchedAt: string })[] => [{ ...row, rawId: 'r', fetchedAt: AS_OF }, { ...row, ...late, rawId: 'r', fetchedAt: LATE }];

/** Each reader, what it is given to find, and what it may answer. */
const READERS: Record<string, { plant: () => Promise<unknown>; read: () => Promise<unknown[]>; sees: object }> = {
  barsAsOf: {
    plant: async () => { for (const b of both({ symbol: 'AAA', sessionDate: '2026-12-29', open: '1', high: '1', low: '1', close: '1', volume: '1', source: 'sip' as const }, { close: '9', high: '9' })) await bars.addBars(DB, [b]); },
    read: () => bars.barsAsOf(DB, ['AAA'], '2026-12-01', '2026-12-31', AS_OF), sees: { close: '1' },
  },
  shareDaysAsOf: {
    plant: async () => { await DB.prepare('DELETE FROM bars_daily').run(); for (const b of both({ symbol: 'AAA', sessionDate: '2026-12-28', open: '1', high: '1', low: '1', close: '1', volume: '1', source: 'sip' as const }, { sessionDate: '2026-12-29' })) await bars.addBars(DB, [b]); },
    read: async () => [{ ...await bars.shareDaysAsOf(DB, AS_OF), fetchedAt: AS_OF }], sees: { first: '2026-12-28', last: '2026-12-28' }, // two days, not rows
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
  filingsAsOf: {
    plant: async () => { for (const f of both({ symbol: 'AAA', cik: '1', accession: 'a1', form: '10-Q', filedAt: '2026-12-29T12:00:00.000Z', period: null, title: null, url: 'https://s.example/1' }, { accession: 'a2' })) await company.addFilings(DB, [f]); },
    read: () => company.filingsAsOf(DB, ['AAA'], '2026-12-01T00:00:00Z', AS_OF), sees: { accession: 'a1' },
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

test('every reader that takes a moment is in the list above', () => {
  const all = Object.keys({ ...bars, ...company, ...news, ...splits, ...events }).filter(name => name.endsWith('AsOf'));
  expect(all.sort()).toEqual(Object.keys(READERS).sort());
});
