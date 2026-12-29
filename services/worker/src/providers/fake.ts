// Stands in for every provider (ARC-008, TST-001). The answers are written by hand from the providers' own documentation:
// the names, prices and figures are invented, and nothing here was recorded from a live account.
import { ENDPOINTS, type Endpoint } from './endpoints.ts';
import type { Transport } from './client.ts';

export type FakeAnswer = (url: URL) => Response | Promise<Response>;

const SAMPLES: Record<Endpoint, unknown> = {
  'alpaca.assets': [
    { id: '00000000-0000-4000-8000-000000000001', class: 'us_equity', exchange: 'NASDAQ', symbol: 'AAA', name: 'Alpha Example Inc. Common Stock', status: 'active', tradable: true, marginable: true, shortable: true, fractionable: true },
    { id: '00000000-0000-4000-8000-000000000002', class: 'crypto', exchange: 'CRYPTO', symbol: 'BTC/USD', name: 'Bitcoin / US Dollar', status: 'active', tradable: true, marginable: false, shortable: false, fractionable: true, min_order_size: '0.0001', min_trade_increment: '0.0001', price_increment: '1' },
  ],
  'alpaca.calendar': [
    { date: '2026-12-23', open: '09:30', close: '16:00', session_open: '0400', session_close: '2000', settlement_date: '2026-12-24' },
    { date: '2026-12-24', open: '09:30', close: '13:00', session_open: '0400', session_close: '1700', settlement_date: '2026-12-28' },
    { date: '2026-12-28', open: '09:30', close: '16:00', session_open: '0400', session_close: '2000', settlement_date: '2026-12-29' },
  ],
  'alpaca.stock_bars': { bars: { AAA: [
    { t: '2026-12-24T05:00:00Z', o: 101.5, h: 103, l: 101.25, c: 102.75, v: 1200345, n: 9001, vw: 102.31 },
    { t: '2026-12-28T05:00:00Z', o: 102.8, h: 104.1, l: 102.2, c: 103.9, v: 1500678, n: 10020, vw: 103.2 },
  ] }, next_page_token: null },
  'alpaca.coin_bars': { bars: { 'BTC/USD': [{ t: '2026-12-28T00:00:00Z', o: 90000, h: 91250.5, l: 89500.25, c: 91000.75, v: 12.345678901, n: 420, vw: 90500.1 }] }, next_page_token: null },
  'alpaca.corporate_actions': { corporate_actions: { cash_dividends: [{ id: '00000000-0000-4000-8000-000000000003', symbol: 'AAA', cusip: '000000000', rate: 0.25, special: false, foreign: false, ex_date: '2026-12-28', record_date: '2026-12-28', payable_date: '2027-01-12', process_date: '2027-01-12' }] }, next_page_token: null },
  'alpaca.stock_snapshots': { AAA: { latestTrade: { t: '2026-12-29T15:00:00.123456789Z', p: 103.95, s: 100, x: 'V' }, minuteBar: { t: '2026-12-29T14:59:00Z', o: 103.9, h: 104, l: 103.9, c: 103.94, v: 900 } } },
  'alpaca.coin_snapshots': { snapshots: { 'BTC/USD': { latestTrade: { t: '2026-12-29T14:52:32.044437162Z', p: 91010.5, s: 0.0002, tks: 'B' }, minuteBar: { t: '2026-12-29T14:59:00Z', o: 91000, h: 91001, l: 90999, c: 91000.25, v: 0 } } } },
  'alpaca.news': { news: [{ id: 1001, headline: 'Alpha Example reports a larger order book', author: 'A Writer', created_at: '2026-12-28T14:00:00Z', updated_at: '2026-12-28T14:05:00Z', summary: 'The company said orders rose.', content: '', url: 'https://news.example/1001', images: [{ size: 'thumb', url: 'https://news.example/1001-thumb.jpg' }], symbols: ['AAA'], source: 'benzinga' }], next_page_token: null },
  'finnhub.company_news': [{ category: 'company', datetime: 1798466400, headline: 'Alpha Example opens a new site', id: 2001, image: '', related: 'AAA', source: 'Example Wire', summary: 'A new site opened.', url: 'https://news.example/2001' }],
  'finnhub.profile': { country: 'US', currency: 'USD', exchange: 'NASDAQ NMS - GLOBAL MARKET', finnhubIndustry: 'Technology', ipo: '2001-01-02', marketCapitalization: 250000.5, name: 'Alpha Example Inc', shareOutstanding: 2400.1, ticker: 'AAA', weburl: 'https://alpha.example/' },
  'finnhub.earnings_calendar': { earningsCalendar: [{ date: '2027-01-21', epsActual: null, epsEstimate: 1.25, hour: 'amc', quarter: 4, revenueActual: null, revenueEstimate: 5000000000, symbol: 'AAA', year: 2026 }] },
  'finnhub.earnings': [{ actual: 1.2, estimate: 1.1, period: '2026-09-30', quarter: 3, surprise: 0.1, surprisePercent: 9.0909, symbol: 'AAA', year: 2026 }],
  'finnhub.recommendations': [{ buy: 20, hold: 7, period: '2026-12-01', sell: 1, strongBuy: 12, strongSell: 0, symbol: 'AAA' }],
  'sec.tickers': { 0: { cik_str: 1, ticker: 'AAA', title: 'Alpha Example Inc' } },
  'sec.submissions': { cik: '0000000001', name: 'Alpha Example Inc', tickers: ['AAA'], filings: { recent: { accessionNumber: ['0000000001-26-000010'], filingDate: ['2026-10-30'], reportDate: ['2026-09-30'], acceptanceDateTime: ['2026-10-30T20:05:00.000Z'], form: ['10-Q'], primaryDocument: ['aaa-20260930.htm'], primaryDocDescription: ['10-Q'] }, files: [] } },
  'sec.concept': { cik: 1, taxonomy: 'us-gaap', tag: 'Revenues', label: 'Revenues', units: { USD: [{ start: '2026-07-01', end: '2026-09-30', val: 4800000000, accn: '0000000001-26-000010', fy: 2026, fp: 'Q3', form: '10-Q', filed: '2026-10-30', frame: 'CY2026Q3' }] } },
  'fred.release_dates': { release_dates: [{ release_id: 10, date: '2027-01-13' }] },
  'coingecko.markets': [{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', current_price: 91000, market_cap: 1820000000000, market_cap_rank: 1, circulating_supply: 20050000, price_change_percentage_7d_in_currency: 1.5, price_change_percentage_30d_in_currency: -3.25, last_updated: '2026-12-28T20:59:00.000Z' }],
  'coingecko.rates': { rates: { btc: { name: 'Bitcoin', unit: 'BTC', value: 1, type: 'crypto' }, usd: { name: 'US Dollar', unit: '$', value: 91000, type: 'fiat' }, twd: { name: 'New Taiwan Dollar', unit: 'NT$', value: 2912000, type: 'fiat' } } },
};

const ROUTES = (Object.keys(ENDPOINTS) as Endpoint[]).map(endpoint => ({
  endpoint,
  address: new RegExp(`^${ENDPOINTS[endpoint].replace(/[.]/g, '\\.').replace(/\{\w+\}/g, '[A-Za-z0-9-]+')}$`),
}));

/** Every endpoint answers with its sample unless `over` says otherwise. An address not on the list is an error. */
export const fakeProviders = (over: Partial<Record<Endpoint, FakeAnswer>> = {}): Transport => async request => {
  const url = new URL(request.url);
  const route = ROUTES.find(r => r.address.test(url.origin + url.pathname));
  if (!route) throw new Error('not an address in the list of endpoints');
  return over[route.endpoint]?.(url) ?? Response.json(SAMPLES[route.endpoint]);
};
