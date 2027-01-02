// Stands in for every provider (ARC-008, TST-001). The answers are written by hand from the providers' own documentation:
// the names, prices and figures are invented, and nothing here was recorded from a live account.
import { ENDPOINTS, type Endpoint } from './endpoints.ts';
import type { Transport } from './client.ts';

/** The outlets' feeds have no sample here: nothing of Pentad's own runs reads one, and the news page's tests bring theirs (ADR-040). */
type Listed = keyof typeof ENDPOINTS;
export type FakeAnswer = (url: URL) => Response | Promise<Response>;

/** An official body's feed with one invented notice in it. */
const feed = (page: string): string => `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Notices</title><item><title>An example notice</title><link>https://${page}</link><description>The office published an example of a notice, with an example of a second line.</description><pubDate>Mon, 28 Dec 2026 15:00:00 +0000</pubDate></item></channel></rss>`;
/** Text and bytes are sent as they are, everything else as JSON. */
export const SAMPLES: Record<Listed, unknown> = {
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
  'alpaca.news_now': { news: [], next_page_token: null },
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
  'sec.recent': { cik: '0000000001', name: 'Alpha Example Inc', filings: { recent: { accessionNumber: ['0000000001-26-000020', '0000000001-26-000019'], filingDate: ['2026-12-30', '2026-12-30'], reportDate: ['2026-12-29', '2026-12-30'], acceptanceDateTime: ['2026-12-30T21:30:05.000Z', '2026-12-30T21:05:00.000Z'], form: ['4', '8-K'], items: ['', '2.02,9.01'], primaryDocument: ['xslF345X05/form4.xml', 'aaa-20261230.htm'], primaryDocDescription: ['', '8-K'] }, files: [] } },
  'sec.index_days': { directory: { item: [{ 'last-modified': '12/30/2026 10:05:11 PM', name: 'master.20261230.idx', type: 'text.gif', href: 'master.20261230.idx', size: '512 KB' }], name: 'daily-index/2026/QTR4/', 'parent-dir': '../' } },
  'sec.index': `Description:           Daily Index of EDGAR Dissemination Feed by CIK
Last Data Received:    December 30, 2026

CIK|Company Name|Form Type|Date Filed|File Name
--------------------------------------------------------------------------------
1|ALPHA EXAMPLE INC|4|20261230|edgar/data/1/0000000001-26-000020.txt
1|ALPHA EXAMPLE INC|8-K|20261230|edgar/data/1/0000000001-26-000019.txt
99|EXAMPLE PERSON A|4|20261230|edgar/data/99/0000000001-26-000020.txt
`,
  'sec.filing': `<SEC-DOCUMENT>0000000001-26-000020.txt : 20261230
<SEC-HEADER>0000000001-26-000020.hdr.sgml : 20261230
<ACCEPTANCE-DATETIME>20261230163005
ACCESSION NUMBER:\t\t0000000001-26-000020
</SEC-HEADER>
<DOCUMENT>
<TYPE>4
<SEQUENCE>1
<FILENAME>form4.xml
<TEXT>
<XML>
<?xml version="1.0"?>
<ownershipDocument><documentType>4</documentType><issuer><issuerCik>0000000001</issuerCik><issuerTradingSymbol>AAA</issuerTradingSymbol></issuer>
<reportingOwner><reportingOwnerId><rptOwnerCik>0000000099</rptOwnerCik><rptOwnerName>EXAMPLE PERSON A</rptOwnerName></reportingOwnerId><reportingOwnerRelationship><isDirector>0</isDirector><isOfficer>1</isOfficer><officerTitle>Chief Executive Officer</officerTitle></reportingOwnerRelationship></reportingOwner>
<aff10b5One>0</aff10b5One>
<nonDerivativeTable><nonDerivativeTransaction><securityTitle><value>Common Stock</value></securityTitle><transactionDate><value>2026-12-29</value></transactionDate><transactionCoding><transactionFormType>4</transactionFormType><transactionCode>P</transactionCode><equitySwapInvolved>0</equitySwapInvolved></transactionCoding>
<transactionAmounts><transactionShares><value>1000</value></transactionShares><transactionPricePerShare><value>101.25</value></transactionPricePerShare><transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode></transactionAmounts>
<postTransactionAmounts><sharesOwnedFollowingTransaction><value>11000</value></sharesOwnedFollowingTransaction></postTransactionAmounts></nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>
</XML>
</TEXT>
</DOCUMENT>
</SEC-DOCUMENT>
`,
  // A zip as GDELT makes one, with a row in the format of its Global Knowledge Graph 2.1.
  'gdelt.gkg': Uint8Array.from(atob('UEsDBBQAAAAIAIBgn12JLAnI1AAAAFUBAAAWAAAAMjAyNjEyMzExMjE1MDAuZ2tnLmNzdm1P7QqCQBD8vT2FD6B5d2VEhnAdV4hpkhf0Tw65MvqS7qAeP1H7ghZ22V1mhhmCyAiTAcYEewg5CMjPAzBc1F331UOeq5OC0phKT1z3++nKU1VK5yYPWmlnd72pQmoDAJytkjwTKxbFdB1x4Qu6zecJo0z40FTDtDodX5trcayvopSXvaohpO/ZQxvX06ubIBvZQ0zgU9OULni+DJMoC6bu99Hs6ZqzMOPpZibCmGeCxmnwzoe9MUId6R+wlRChWPKANj5569Nqk1oHo61X2k6nRfeeUEsBAhQDFAAAAAgAgGCfXYksCcjUAAAAVQEAABYAAAAAAAAAAAAAAIABAAAAADIwMjYxMjMxMTIxNTAwLmdrZy5jc3ZQSwUGAAAAAAEAAQBEAAAACAEAAAAA'), c => c.charCodeAt(0)),
  'alternative.fear_greed': { name: 'Fear and Greed Index', data: [{ value: '30', value_classification: 'Fear', timestamp: '1798675200', time_until_update: '41000' }, { value: '24', value_classification: 'Extreme Fear', timestamp: '1798588800' }], metadata: { error: null } },
  'treasury.yields': 'Date,"1 Mo","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"\n12/30/2026,3.71,3.70,3.65,3.63,3.60,3.50,3.46,3.52,3.68,3.89,4.12,4.75,4.81\n12/29/2026,3.72,3.70,3.66,3.64,3.61,3.51,3.45,3.51,3.67,3.88,4.11,4.74,4.80\n',
  'fed.releases': `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Press Releases</title><item><title><![CDATA[An example statement]]></title><link><![CDATA[https://www.federalreserve.gov/newsevents/pressreleases/example.htm]]></link><pubDate><![CDATA[Wed, 9 Dec 2026 19:00:00 GMT]]></pubDate></item></channel></rss>`,
  'bls.series': { status: 'REQUEST_SUCCEEDED', responseTime: 100, message: [], Results: { series: [{ seriesID: 'LNS14000000', data: [{ year: '2026', period: 'M11', periodName: 'November', latest: 'true', value: '4.6', footnotes: [{}] }, { year: '2026', period: 'M10', periodName: 'October', value: '-', footnotes: [{ code: 'X' }] }] }] } },
  'alpaca.account': { id: '00000000-0000-4000-8000-00000000000a', account_number: 'PA0EXAMPLE', status: 'ACTIVE', currency: 'USD', cash: '84442.2', equity: '102420.005', buying_power: '168884.4' },
  'bea.releases': `<?xml version="1.0"?><rss version="2.0"><channel><item name="GDP"><dbId>101</dbId><title>GDP (Example Estimate), 3rd Quarter 2026</title><link>https://www.bea.gov/news/2026/example</link><data><main><current><infoDate>Q3 2026</infoDate><percentChange>+2.1</percentChange></current></main></data><NextReleaseDate>January 28, 2027</NextReleaseDate><pubDate>Wed, 23 Dec 2026 08:30:00 EST</pubDate></item></channel></rss>`,
  'alpaca.day_stock_bars': { bars: { AAA: [{ t: '2026-12-28T14:30:00Z', o: 102, h: 102.9, l: 101.8, c: 102.5, v: 51234, n: 410, vw: 102.4 }, { t: '2026-12-28T14:40:00Z', o: 102.5, h: 103.1, l: 102.4, c: 103, v: 40321, n: 388, vw: 102.8 }] }, next_page_token: null },
  'alpaca.day_coin_bars': { bars: { 'BTC/USD': [{ t: '2026-12-28T14:30:00Z', o: 90000, h: 90400, l: 89900, c: 90250.5, v: 0.5, n: 12, vw: 90100 }] }, next_page_token: null },
  'sec.press': feed('www.sec.gov/example'),
  'sec.litigation': feed('www.sec.gov/example'),
  'notices.european_commission': feed('ec.europa.eu/example'),
  'notices.uk_cma': feed('www.gov.uk/example'),
  'notices.uk_treasury': feed('www.gov.uk/example'),
  'notices.cftc': feed('www.cftc.gov/example'),
  'notices.cftc_enforcement': feed('www.cftc.gov/example'),
  'notices.justice': feed('www.justice.gov/example'),
  'notices.ftc': feed('www.ftc.gov/example'),
  'notices.esma': feed('www.esma.europa.eu/example'),
  'notices.fda': feed('www.fda.gov/example'),
  'notices.fda_recalls': feed('www.fda.gov/example'),
  'notices.eia': feed('www.eia.gov/example'),
  'notices.white_house': feed('www.whitehouse.gov/example'),
  'notices.web3': feed('www.web3isgoinggreat.com/example'),
};

const ROUTES = (Object.keys(ENDPOINTS) as Listed[]).map(endpoint => ({
  endpoint,
  address: new RegExp(`^${ENDPOINTS[endpoint].split('?')[0]!.replace(/[.]/g, '\\.').replace(/\{\w+\}/g, '[A-Za-z0-9-]+').replace('publicAPI/v1', 'publicAPI/v[12]')}$`), // the BLS's second version is for those with a key
}));

/** Every endpoint answers with its sample unless `over` says otherwise. An address not on the list is an error. */
export const fakeProviders = (over: Partial<Record<Endpoint, FakeAnswer>> = {}): Transport => async request => {
  const url = new URL(request.url);
  // Two endpoints can have one address (sec.submissions, sec.recent; alpaca.news, alpaca.news_now): the one a test speaks for answers, and otherwise the first.
  const routes = ROUTES.filter(r => r.address.test(url.origin + url.pathname)), route = routes.find(r => over[r.endpoint]) ?? routes[0];
  if (!route) throw new Error('not an address in the list of endpoints');
  const sample = SAMPLES[route.endpoint];
  return over[route.endpoint]?.(url) ?? (typeof sample === 'string' || sample instanceof Uint8Array ? new Response(sample) : Response.json(sample));
};
