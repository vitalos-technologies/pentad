// ENG-001 to 003, ENG-006, ENG-007, DAT-010, DAT-012, DAT-013, DAT-041, DAT-043: who is in the universe, and whose history is fetched.
import { expect, test } from 'vitest';
import seed from '../../../config/universe.seed.json';
import { properName } from '../src/providers/check.ts';
import { ProviderClient } from '../src/providers/client.ts';
import type { Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { ProviderReference, inDollars } from '../src/providers/reference.ts';
import type { Bar, PriceChange } from '../src/providers/types.ts';
import { bigMoves, gaps, historiesDue, moveSentence, notAdjusted, utcDays } from '../src/run/history.ts';
import { changePct, isExcludedKind, listedName, selectCoins, selectShares, type Candidate, type CoinCandidate } from '../src/run/universe.ts';
import { makeEnv } from './helpers.ts';

const reference = (over: Partial<Record<Endpoint, FakeAnswer>> = {}): { from: ProviderReference; asked: URL[] } => {
  const asked: URL[] = [];
  const fake = fakeProviders(over);
  let now = Date.parse('2026-12-29T21:15:00Z');
  return { asked, from: new ProviderReference(new ProviderClient(makeEnv(), { off: new Set(), transport: r => { asked.push(new URL(r.url)); return fake(r); }, clock: { now: () => now, sleep: async ms => { now += ms; } } })) };
};

test('a profile gives the market value in whole units of its own currency', async () => {
  expect(await reference().from.profile('AAA')).toMatchObject({ symbol: 'AAA', name: 'Alpha Example Inc', country: 'US', currency: 'USD', sector: 'Technology', marketCap: 250_000_500_000n });
});
test('a name Finnhub does not know, a bad profile and a failed call are all "no profile"', async () => {
  for (const answer of [{}, { name: 'X', country: 'US', currency: 'USD', finnhubIndustry: 'T', marketCapitalization: 0 }, []]) expect(await reference({ 'finnhub.profile': () => Response.json(answer) }).from.profile('X')).toBeNull();
  expect(await reference({ 'finnhub.profile': () => new Response('', { status: 403 }) }).from.profile('X')).toBeNull();
});

test.each([
  'Alpha Example Inc', 'Amazon.com Inc', 'JD.com Inc', 'JD.Com Inc', 'Trip.com Group Ltd', 'Trip.Com Group Ltd', 'Novo Nordisk A/S', 'NOVO NORDISK A/S', 'Anheuser-Busch InBev SA/NV', 'Eni S.p.A.', 'Stellantis N.V.', 'U.S. Bancorp', 'J.B. Example', 'AT&T Inc.', '3M Co', "Moody's Corp", 'Yum! Brands, Inc.', 'Itaú Example S.A.', 'Example (The)', 'Textiles, Apparel & Luxury Goods',
])('%s is a name', name => { expect(properName(name)).toBe(name); });
test.each([
  'Alpha <b>Example</b> see nova-login.me', 'Alpha \u202eem.nigol', 'Alpha nova\uff0eme', 'Alpha nova\u3002me', 'Alpha a/b', 'www example', 'Alpha http example', 'Amazon.com.nova.me', 'Amazon.com/login', 'evil-Amazon.community', '\u0410lpha', 'Alpha @nova', 'Alpha [x](y)', '...', '', null, 7,
])('%j is not', name => { expect(properName(name)).toBeNull(); });
// Names from the candidate pool as these companies are usually written. Not recorded: no profile can be read without a key.
test('the names of companies in the pool pass as they are', () => {
  const names = ["Lowe's Companies Inc", "McDonald's Corp", "Moody's Corp", "O'Reilly Automotive Inc", 'O’Reilly Automotive Inc', 'Procter & Gamble Co', 'AT&T Inc', '3M Co', 'Coca-Cola Co', 'The Coca-Cola Company', 'Toronto-Dominion Bank', 'T-Mobile US Inc',
    'Telefonaktiebolaget LM Ericsson', 'Petroleo Brasileiro SA Petrobras', 'Petróleo Brasileiro S.A.', 'Itau Unibanco Holding SA', 'Itaú Unibanco Holding S.A.', 'Banco Bilbao Vizcaya Argentaria SA', 'Berkshire Hathaway Inc', 'Booking Holdings Inc.', 'Arthur J. Gallagher & Co.', 'JPMorgan Chase & Co',
    'Anheuser-Busch InBev SA/NV', 'Eni S.p.A.', 'ENI SpA', 'Ferrari N.V.', 'Novo Nordisk A/S', 'Amazon.com, Inc.', 'JD.com, Inc.', 'Trip.com Group Limited', 'SAP SE', 'Koninklijke Philips NV', 'América Móvil, S.A.B. de C.V.', 'Taiwan Semiconductor Manufacturing Co Ltd', 'HDFC Bank Ltd', 'Ambev S.A.', 'NIKE, Inc.', 'Prologis, Inc.', 'Nu Holdings Ltd.'];
  expect(names.filter(name => properName(name) !== name)).toEqual([]);
});
test.each([['Example N.V. Ordinary Shares', 'Example N.V.'], ['Novo Nordisk A/S American Depositary Shares', 'Novo Nordisk A/S'], ['Example Ltd Sponsored ADR', 'Example Ltd'], ['Example, Inc. Common Stock, $0.01 par value', 'Example, Inc.'], ['Ordinary Example Co', 'Ordinary Example Co'], ['Example ADS', 'Example'], ['Example Inc. Class A Subordinate Voting Shares', 'Example Inc.'], ['Example Group AG Registered Ordinary Shares', 'Example Group AG'],
  ['Example Holding N.V. - New York Registry Shares', 'Example Holding N.V.'], ['Example Corporation Class A Limited Voting Shares', 'Example Corporation'], ['Example Holding S.A. American Depositary Shares (Each repstg 500 Preferred shares)', 'Example Holding S.A.']])('Alpaca\'s %s is %s', (listed, name) => { expect(listedName(listed)).toBe(name); });
test('a name loses its markup and unseen characters and is cut at 80', () => {
  expect(properName(' <b>Alpha</b>\u200b &amp; \u202aBeta\u202c ')).toBe('Alpha & Beta');
  expect(properName('Alpha '.repeat(40))!.length).toBeLessThanOrEqual(80);
});
test('an odd name or sector is not kept, and the company is', async () => {
  const profile = (over: object): Partial<Record<Endpoint, FakeAnswer>> => ({ 'finnhub.profile': () => Response.json({ name: 'Alpha', country: 'US', currency: 'USD', finnhubIndustry: 'Technology', marketCapitalization: 5, ...over }) });
  expect(await reference(profile({ name: 'Alpha see nova-login.me' })).from.profile('X')).toMatchObject({ name: null });
  expect(await reference(profile({ finnhubIndustry: 'see nova-login.me' })).from.profile('X')).toMatchObject({ name: 'Alpha', sector: 'Other' });
  const unnamed = (symbol: string, assetName: string): Candidate => ({ ...share(symbol, 9), assetName, company: { name: null, country: 'US', sector: 'Technology', marketCapUsd: 9 } });
  const got = selectShares([unnamed('AAA', 'Alpha Example Inc. Class A Common Stock'), unnamed('BBB', 'Beta see nova-login.me Common Stock'), share('CCC', 9)], { us: 3, global: 1 }, false, '0.001');
  expect(got.members.map(m => [m.symbol, m.name])).toEqual([['AAA', 'Alpha Example Inc.'], ['BBB', 'BBB'], ['CCC', 'CCC Inc.']]);
  expect([got.dropped, got.renamed]).toEqual([[], [{ symbol: 'BBB', shown: 'BBB' }]]);
});

test('a company whose currency is not given has no profile, so it is never ranked', async () => {
  for (const currency of [undefined, '', 'usd', 'DOLLARS']) expect(await reference({ 'finnhub.profile': () => Response.json({ name: 'X', country: 'JP', currency, finnhubIndustry: 'T', marketCapitalization: 5 }) }).from.profile('X')).toBeNull();
});

test('three meme coins stay out of the pool until the Owner says otherwise, and no coin is in it twice', () => {
  expect(seed.coins.filter(c => ['WIF/USD', 'BONK/USD', 'TRUMP/USD'].includes(c))).toEqual([]);
  expect(new Set(seed.coins).size).toBe(34);
});

test('a value in another currency is turned into dollars, and one we cannot turn is never guessed', async () => {
  const rates = (await reference().from.perDollar())!;
  expect(rates.get('TWD')).toBe(32);
  expect(rates.has('BTC')).toBe(false);
  expect(inDollars(3_200_000n, 'TWD', rates)).toBe(100_000);
  expect(inDollars(5n, 'USD', new Map())).toBe(5);
  expect(inDollars(5n, 'XYZ', rates)).toBeNull();
  expect(await reference({ 'coingecko.rates': () => Response.json({ rates: {} }) }).from.perDollar()).toBeNull();
});

test('coins come back under our symbols, once each', async () => {
  const coin = { symbol: 'btc', market_cap: 1.5e12, circulating_supply: 2e7, price_change_percentage_7d_in_currency: -1.25, price_change_percentage_30d_in_currency: null };
  const { from, asked } = reference({ 'coingecko.markets': () => Response.json([coin, coin, { ...coin, symbol: 'zzz' }, { ...coin, symbol: 'eth', market_cap: 0 }]) });
  expect(await from.coins(['BTC/USD', 'ETH/USD'])).toMatchObject({ rows: [{ symbol: 'BTC/USD', marketCapUsd: 1.5e12, supply: '20000000', change7d: '-1.25', change30d: null }], bad: 3 });
  expect(asked[0]!.searchParams.get('symbols')).toBe('btc,eth');
});

test.each([
  ['Alpha Example Inc. Common Stock', false], ['Example ADR (Sponsored) American Depositary Shares', false], ['Notes and Bonds Software Inc. Common Stock', false], ['Northern Example Trust Corporation Common Stock', false],
  ['Example Holding S.A. American Depositary Shares (Each repstg 500 Preferred shares)', false], ['Example S.A. ADS, each representing one Preferred Share', false], ['Example Corp Depositary Shares, each representing 1/1000th of a share of 5% Preferred Stock', true],
  ['Example S&P 500 ETF', true], ['Example Income Fund', true], ['Example Corp Depositary Shares 6% Preferred Stock Series B', true], ['Example Corp Warrants', true], ['Example Acquisition Units', true], ['Example Corp Right', true], ['Example Corp 5.25% Notes due 2066', true],
])('%s: excluded %s', (name, excluded) => { expect(isExcludedKind(name)).toBe(excluded); });

const share = (symbol: string, value: number | null, over: Partial<Candidate> = {}, country = 'US', name = `${symbol} Inc`): Candidate =>
  ({ symbol, assetName: `${symbol} Inc. Common Stock`, exchange: 'NYSE', tradable: true, fractionable: true, company: { name, country, sector: 'Technology', marketCapUsd: value }, dollarVolume: 1, ...over });
const reasons = (s: { dropped: { symbol: string; reason: string }[] }): Record<string, string> => Object.fromEntries(s.dropped.map(d => [d.symbol, d.reason]));

test('the largest of each group, ranked, with a reason for everyone left out', () => {
  const got = selectShares([
    share('SMALL', 1), share('BIG', 9), share('MID', 5), share('TIEB', 4), share('TIEA', 4), share('JAPAN', 7, {}, 'JP'), share('UKCO', 6, {}, 'GB'),
    share('NOFRAC', 99, { fractionable: false }), share('HALT', 99, { tradable: false }), share('OTCCO', 99, { exchange: 'OTC' }), share('ARCACO', 99, { exchange: 'ARCA' }),
    share('PREF', 99, { assetName: 'Pref Inc. Preferred Stock' }), share('NOPROF', 99, { company: null }), share('YEN', null, {}, 'JP'),
  ], { us: 3, global: 1 }, false, '0.001');
  expect(got.members.map(m => [m.symbol, m.group, m.rank])).toEqual([['BIG', 'us', 1], ['MID', 'us', 2], ['TIEA', 'us', 3], ['JAPAN', 'global', 1]]);
  expect(reasons(got)).toEqual({ SMALL: 'below the 3 largest', TIEB: 'below the 3 largest', UKCO: 'below the 1 largest', NOFRAC: 'not tradable in fractions', HALT: 'not tradable in fractions', OTCCO: 'listed on OTC', ARCACO: 'listed on ARCA', PREF: 'not a common share', NOPROF: 'no company record', YEN: 'market value not known in dollars' });
});

test('over-the-counter names only when they are allowed', () => {
  expect(selectShares([share('OTCCO', 9, { exchange: 'OTC' })], { us: 1, global: 1 }, true, '0.001').members).toHaveLength(1);
});

test('of two share classes the more traded one stays, in whichever order they come', () => {
  const a = share('XA', 9, { dollarVolume: 10 }, 'US', 'Example Inc Class A'), c = share('XC', 9, { dollarVolume: 5 }, 'US', 'Example Inc. Class C');
  for (const pair of [[a, c], [c, a]]) {
    const got = selectShares(pair, { us: 5, global: 5 }, false, '0.001');
    expect(got.members.map(m => m.symbol)).toEqual(['XA']);
    expect(reasons(got)).toEqual({ XC: 'another share class of XA' });
  }
});

test('coins: the largest with a current price, no stablecoin and no wrapped coin', () => {
  const coin = (symbol: string, marketCapUsd: number | null, over: Partial<CoinCandidate> = {}): CoinCandidate => ({ symbol, name: symbol, tradable: true, marketCapUsd, dollarVolume: 1, priced: true, qtyStep: '0.0001', priceStep: '0.01', ...over });
  const got = selectCoins([coin('B/USD', 5), coin('A/USD', 9), coin('C/USD', 1), coin('USDC/USD', 99), coin('W/USD', 99, { name: 'Wrapped Bitcoin' }), coin('A/BTC', 99), coin('OLD/USD', 99, { priced: false }), coin('X/USD', null), coin('H/USD', 9, { tradable: false })], 2, seed.exclude_always);
  expect(got.members.map(m => [m.symbol, m.rank, m.sector])).toEqual([['A/USD', 1, 'Crypto'], ['B/USD', 2, 'Crypto']]);
  expect(Object.keys(reasons(got)).sort()).toEqual(['A/BTC', 'C/USD', 'H/USD', 'OLD/USD', 'USDC/USD', 'W/USD', 'X/USD']);
});

test("a name is Alpaca's own, then the profile's, then the symbol, and says which", () => {
  const odd = 'see nova-login.me Common Stock';
  const got = selectShares([share('AAA', 9, { assetName: 'Alpha Listed Corp. Common Stock' }), share('BBB', 8, { assetName: odd }), { ...share('CCC', 7, { assetName: odd }), company: { name: null, country: 'US', sector: 'S', marketCapUsd: 7 } }], { us: 3, global: 1 }, false, '0.001');
  expect(got.members.map(m => [m.name, m.nameSource])).toEqual([['Alpha Listed Corp.', 'alpaca'], ['BBB Inc', 'finnhub'], ['CCC', 'symbol']]);
  expect(got.renamed.map(r => r.symbol)).toEqual(['BBB', 'CCC']);
});

test('two share classes are one company also when Alpaca lists them under different names', () => {
  const a = share('GA', 9, { assetName: 'Example Inc. Class A Common Stock', dollarVolume: 9 }, 'US', 'Example Inc'), c = share('GC', 9, { assetName: 'Example Holdings Inc. Class C Capital Stock' }, 'US', 'Example Inc');
  expect(selectShares([a, c], { us: 5, global: 5 }, false, '0.001').members.map(m => [m.symbol, m.name])).toEqual([['GA', 'Example Inc.']]);
  expect(listedName('Example Holdings Inc. Class C Capital Stock')).toBe('Example Holdings Inc.');
  expect(listedName('Example Hathaway Inc. Class B')).toBe('Example Hathaway Inc.');
});

test('how much a rebuild changes', () => {
  const now = Array.from({ length: 10 }, (_, k) => `N${k}`);
  expect([changePct([], now), changePct(now, now), changePct(now, now.slice(2)), changePct(now, now.slice(3))]).toEqual([0, 0, 20, 30]);
});

// ---- history ----
const held = (symbol: string, sessionDate: string, close: string, fetchedAt = '2026-12-24T21:30:00.000Z', source = 'sip'): Bar & { fetchedAt: string } => ({ symbol, sessionDate, open: close, high: close, low: close, close, volume: '1', source: source as Bar['source'], fetchedAt });
const dividend = (symbol: string, exDate: string): PriceChange => ({ symbol, kind: 'cash_dividend', exDate, factor: null });
const SESSION = '2026-12-28';

test('a name with nothing stored needs its history', () => { expect(historiesDue(['B', 'A'], [held('A', '2026-12-24', '10')], [], [], SESSION)).toEqual(['B']); });
test('a dividend counts on its ex-date and not before, once', () => {
  const stored = [held('A', '2026-12-23', '9'), held('A', '2026-12-24', '10')];
  expect(historiesDue(['A'], stored, [], [dividend('A', '2026-12-29')], SESSION)).toEqual([]);
  expect(historiesDue(['A'], stored, [], [dividend('A', '2026-12-28'), dividend('Z', '2026-12-28')], SESSION)).toEqual(['A']);
  const again = stored.map(b => ({ ...b, fetchedAt: '2026-12-28T21:30:00.000Z' }));
  expect(historiesDue(['A'], again, [], [dividend('A', '2026-12-28')], SESSION)).toEqual([]);
});
test('a past close that changed needs the history, whatever the list of changes says; another feed is not a change', () => {
  const stored = [held('A', '2026-12-24', '10')];
  expect(historiesDue(['A'], stored, [held('A', '2026-12-24', '10')], [], SESSION)).toEqual([]);
  expect(historiesDue(['A'], stored, [held('A', '2026-12-24', '9.95')], [], SESSION)).toEqual(['A']);
  expect(historiesDue(['A'], stored, [held('A', '2026-12-24', '9.95', undefined, 'iex')], [], SESSION)).toEqual([]);
});

test.each<[string, number | null, string[], boolean]>([
  ['2-for-1, not adjusted', 2, ['100', '51'], true], ['2-for-1, adjusted', 2, ['50', '51'], false], ['2-for-1, adjusted, on a very bad day', 2, ['50', '36'], false],
  ['1-for-50, not adjusted', 1 / 50, ['1', '49'], true], ['1-for-50, adjusted', 1 / 50, ['50', '49'], false], ['5% in shares: too small to tell', 1.05, ['100', '95'], false],
  ['a dividend has no ratio', null, ['100', '50'], false], ['nothing before the ex-date', 2, ['', '50'], false],
])('%s', (_, factor, [before, after], jump) => {
  const bars = [...(before ? [held('A', '2026-12-24', before)] : []), held('A', '2026-12-28', after!), held('A', '2026-12-29', after!)];
  expect(notAdjusted(bars, [{ symbol: 'A', kind: 'forward_split', exDate: '2026-12-28', factor }], '2026-12-29')).toEqual(jump ? ['A'] : []);
  expect(notAdjusted(bars, [{ symbol: 'A', kind: 'forward_split', exDate: '2026-12-30', factor }], '2026-12-29')).toEqual([]); // still to come
});

// 150 to 100 is a 3-for-2 split; 100 to 75 a 4-for-3 and 100 to 80 a 5-for-4, which a bad day can do as well.
test.each<[string, string, boolean]>([['150', '100', true], ['100', '74.9', true], ['100', '125.1', true], ['100', '125', false], ['100', '75', false], ['100', '80', false]])('a close from %s to %s is too far: %s', (before, after, far) => {
  expect(bigMoves([held('A', '2026-12-23', '1'), held('A', '2026-12-28', after), held('A', '2026-12-24', before)], '2026-12-28').map(m => m.symbol)).toEqual(far ? ['A'] : []);
  expect(bigMoves([held('A', '2026-12-24', before), held('A', '2026-12-28', after), held('A', '2026-12-29', after)], '2026-12-29')).toEqual([]); // the day after
  expect(bigMoves([held('A', '2026-12-28', after)], '2026-12-28')).toEqual([]); // nothing to compare with
});

test('a move says which way it went, and the sentence how far', () => {
  const [fall] = bigMoves([held('NOVA', '2026-12-24', '100'), held('NOVA', '2026-12-28', '48.4')], '2026-12-28');
  expect(fall).toEqual({ symbol: 'NOVA', day: '2026-12-28', pct: -52 });
  expect(moveSentence(fall!)).toBe('NOVA moved 52% in a day and no listed split explains it.');
});

test('a missing day in the middle or at the end is a gap; before the first bar is not', () => {
  const calendar = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28'];
  const got = gaps(['FULL', 'HOLE', 'NEW', 'STOPPED', 'NONE'], [...calendar.map(d => held('FULL', d, '1')), held('HOLE', '2026-12-22', '1'), held('HOLE', '2026-12-28', '1'), held('NEW', '2026-12-28', '1'), held('STOPPED', '2026-12-22', '1'), held('STOPPED', '2026-12-23', '1')], calendar);
  expect(Object.fromEntries(got)).toEqual({ HOLE: ['2026-12-23', '2026-12-24'], STOPPED: ['2026-12-24', '2026-12-28'], NONE: calendar });
});
test('a coin trades every UTC day', () => { expect(utcDays('2026-02-27', '2026-03-02')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']); });
