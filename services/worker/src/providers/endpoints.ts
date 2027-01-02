// Every address Pentad reads data from, in one list, and how each provider is told who is asking. Nothing else in the
// Worker builds a provider address (DAT-001).
import register from '../../../../config/news-outlets.json';
import type { Env } from '../env.ts';

export type Provider = 'alpaca' | 'finnhub' | 'sec' | 'fred' | 'coingecko' | 'gdelt' | 'alternative' | 'treasury' | 'fed' | 'bls' | 'bea' | 'feeds' | 'notices';

// Phase 10: assets and calendar are read from the paper host. Live keys do not work there, so both change with the switch.
/** `{name}` is filled from the call's parameters; every other parameter goes in the query. */
export const ENDPOINTS = {
  'alpaca.assets': 'https://paper-api.alpaca.markets/v2/assets',
  'alpaca.calendar': 'https://paper-api.alpaca.markets/v2/calendar',
  'alpaca.stock_bars': 'https://data.alpaca.markets/v2/stocks/bars',
  'alpaca.coin_bars': 'https://data.alpaca.markets/v1beta3/crypto/us/bars',
  'alpaca.corporate_actions': 'https://data.alpaca.markets/v1/corporate-actions',
  'alpaca.stock_snapshots': 'https://data.alpaca.markets/v2/stocks/snapshots',
  'alpaca.coin_snapshots': 'https://data.alpaca.markets/v1beta3/crypto/us/snapshots',
  'alpaca.news': 'https://data.alpaca.markets/v1beta1/news',
  // The same address for the news page between two evenings, which has a number of calls of its own (ADR-040). Nothing but that page asks it.
  'alpaca.news_now': 'https://data.alpaca.markets/v1beta1/news',
  'finnhub.company_news': 'https://finnhub.io/api/v1/company-news',
  'finnhub.profile': 'https://finnhub.io/api/v1/stock/profile2',
  'finnhub.earnings_calendar': 'https://finnhub.io/api/v1/calendar/earnings',
  'finnhub.earnings': 'https://finnhub.io/api/v1/stock/earnings',
  'finnhub.recommendations': 'https://finnhub.io/api/v1/stock/recommendation',
  'sec.tickers': 'https://www.sec.gov/files/company_tickers.json',
  'sec.submissions': 'https://data.sec.gov/submissions/CIK{cik}.json',
  'sec.concept': 'https://data.sec.gov/api/xbrl/companyconcept/CIK{cik}/{taxonomy}/{tag}.json',
  'fred.release_dates': 'https://api.stlouisfed.org/fred/release/dates',
  'coingecko.markets': 'https://api.coingecko.com/api/v3/coins/markets',
  'coingecko.rates': 'https://api.coingecko.com/api/v3/exchange_rates',
  // From here on for the Intelligence Engine alone (docs/36-intelligence.md). Its own name for SEC's list of a company's filings keeps its calls apart.
  'sec.recent': 'https://data.sec.gov/submissions/CIK{cik}.json',
  'sec.index_days': 'https://www.sec.gov/Archives/edgar/daily-index/{year}/{quarter}/index.json',
  'sec.index': 'https://www.sec.gov/Archives/edgar/daily-index/{year}/{quarter}/master.{day}.idx',
  'sec.filing': 'https://www.sec.gov/Archives/edgar/data/{cik}/{accession}.txt',
  'gdelt.gkg': 'https://data.gdeltproject.org/gdeltv2/{stamp}.gkg.csv.zip',
  'alternative.fear_greed': 'https://api.alternative.me/fng/',
  'treasury.yields': 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{year}/all',
  'fed.releases': 'https://www.federalreserve.gov/feeds/press_monetary.xml',
  'bls.series': 'https://api.bls.gov/publicAPI/v1/timeseries/data/{series}',
  'bea.releases': 'https://apps.bea.gov/rss/rss.xml',
  // For a look at the balance and nothing else (ADR-041): routes/paper-balance.ts alone may ask it.
  'alpaca.account': 'https://paper-api.alpaca.markets/v2/account',
  // For the lines on the screens alone (DAT-061). Names of their own for the two addresses above, so that these calls are counted apart and have a share of their own.
  'alpaca.day_stock_bars': 'https://data.alpaca.markets/v2/stocks/bars',
  'alpaca.day_coin_bars': 'https://data.alpaca.markets/v1beta3/crypto/us/bars',
  // What official bodies publish, each at its own address, for Market news alone (ADR-045). What each allows stands in config/official-sources.json.
  'sec.press': 'https://www.sec.gov/news/pressreleases.rss',
  'sec.litigation': 'https://www.sec.gov/enforcement-litigation/litigation-releases/rss',
  'notices.european_commission': 'https://ec.europa.eu/commission/presscorner/api/rss?language=en',
  'notices.uk_cma': 'https://www.gov.uk/government/organisations/competition-and-markets-authority.atom',
  'notices.uk_treasury': 'https://www.gov.uk/government/organisations/hm-treasury.atom',
  'notices.cftc': 'https://www.cftc.gov/RSS/RSSGP/rssgp.xml',
  'notices.cftc_enforcement': 'https://www.cftc.gov/RSS/RSSENF/rssenf.xml',
  'notices.justice': 'https://www.justice.gov/news/rss?type=press_release&m=1',
  'notices.ftc': 'https://www.ftc.gov/feeds/press-release.xml',
  'notices.esma': 'https://www.esma.europa.eu/rss.xml',
  'notices.fda': 'https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml',
  'notices.fda_recalls': 'https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/recalls/rss.xml',
  'notices.eia': 'https://www.eia.gov/rss/todayinenergy.xml',
  'notices.white_house': 'https://www.whitehouse.gov/presidential-actions/feed/',
  'notices.web3': 'https://www.web3isgoinggreat.com/feed.xml',
} as const satisfies Record<`${Provider}.${string}`, string>;

/** An outlet's own feed, for the news page alone (ADR-040). Each one's address stands in config/news-outlets.json, beside what its terms allow. */
export type Endpoint = keyof typeof ENDPOINTS | 'feeds.outlet';
/** SEC's day is shared with the evening run, so the engine's own calls are counted by these. */
export const ENGINE_SEC: readonly Endpoint[] = ['sec.recent', 'sec.index_days', 'sec.index', 'sec.filing', 'sec.press', 'sec.litigation'];
export type Params = Readonly<Record<string, string>>;

export const providerOf = (endpoint: Endpoint): Provider => endpoint.slice(0, endpoint.indexOf('.')) as Provider;

export function addressOf(endpoint: Endpoint, params: Params): URL {
  if (endpoint === 'feeds.outlet') {
    const feed = register.outlets.find(o => o.id === params.outlet)?.feed;
    if (feed === undefined) throw new RangeError('there is no such outlet in the register');
    return new URL(feed);
  }
  const query = new Map(Object.entries(params));
  const path = ENDPOINTS[endpoint].replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = query.get(name);
    if (!value || !/^[A-Za-z0-9-]+$/.test(value)) throw new RangeError(`${endpoint}: ${name} cannot go in an address`);
    query.delete(name);
    return value;
  });
  const url = new URL(path);
  for (const [name, value] of query) url.searchParams.set(name, value);
  return url;
}

/**
 * `path`: what stands in the address in place of what, where a provider answers a key at another one.
 * `repeats`: the key of a provider that may say it again in a good answer: it is cut out before the answer is stored.
 */
export interface Credentials { headers: Record<string, string>; query?: Record<string, string>; path?: readonly [string, string]; repeats?: string }

/** Null when a setting this provider needs is missing: then it is not called at all. */
export function credentialsFor(provider: Provider, env: Env): Credentials | null {
  switch (provider) {
    case 'alpaca': return env.ALPACA_KEY_ID && env.ALPACA_SECRET_KEY ? { headers: { 'APCA-API-KEY-ID': env.ALPACA_KEY_ID, 'APCA-API-SECRET-KEY': env.ALPACA_SECRET_KEY } } : null;
    case 'finnhub': return env.FINNHUB_API_KEY ? { headers: { 'X-Finnhub-Token': env.FINNHUB_API_KEY } } : null;
    case 'sec': return env.SEC_CONTACT_EMAIL ? { headers: { 'User-Agent': `Pentad ${env.SEC_CONTACT_EMAIL}` } } : null;
    // FRED takes its key in the address only. The address is never stored or logged.
    case 'fred': return env.FRED_API_KEY ? { headers: {}, query: { api_key: env.FRED_API_KEY, file_type: 'json' } } : null;
    case 'coingecko': return env.COINGECKO_API_KEY ? { headers: { 'x-cg-demo-api-key': env.COINGECKO_API_KEY } } : null;
    // Its second version is for those with a key, which it takes in the address only. Without one the first version answers, as long as strangers have left something of the day.
    // A wrong key is answered with status 200, and the key may stand in what it says.
    case 'bls': return env.BLS_API_KEY ? { headers: { 'User-Agent': 'Pentad' }, query: { registrationkey: env.BLS_API_KEY }, path: ['/v1/', '/v2/'], repeats: env.BLS_API_KEY } : { headers: { 'User-Agent': 'Pentad' } };
    // Open to everybody. The name of the program is all they are told.
    case 'gdelt': case 'alternative': case 'treasury': case 'fed': case 'bea': case 'feeds': case 'notices': return { headers: { 'User-Agent': 'Pentad' } };
  }
}
