// ENG-001 to 007: the whole build, from the providers' answers to the rows. The companies' figures are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { sec } from '../../../config/providers.json';
import { AlpacaAssets, AlpacaPrices } from '../src/providers/alpaca.ts';
import { ProviderClient, SWITCHED_OFF } from '../src/providers/client.ts';
import type { Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { ProviderReference } from '../src/providers/reference.ts';
import { SecFacts, sectorOf } from '../src/providers/sec.ts';
import { keepWaiting, letIn } from '../src/run/let-in.ts';
import { NOT_LISTED, buildUniverse, leftOut, listClient, type BuildDeps, type Built, type Do } from '../src/run/build-universe.ts';
import seed from '../../../config/universe.seed.json';
import trading from '../../../config/trading.json';
import { rankedBy, saveUniverse } from '../src/storage/universe.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB, RAW = bindings.RAW;
beforeEach(async () => { await DB.batch(['universe_members', 'raw_fetches', 'watchlist_items'].map(t => DB.prepare(`DELETE FROM ${t}`))); });

const SHARES: Record<string, [exchange: string, country: string, currency: string, millions: number]> = {
  AAPL: ['NASDAQ', 'US', 'USD', 300], MSFT: ['NASDAQ', 'US', 'USD', 200], JPM: ['NYSE', 'US', 'USD', 100],
  // In Taiwan dollars the largest figure of all; at 32 to the dollar it is 150.
  TSM: ['NYSE', 'TW', 'TWD', 4800], SAP: ['NYSE', 'DE', 'USD', 160],
};
type Over = Partial<Record<Endpoint, FakeAnswer>>;
const market = (over: Over = {}, shares = SHARES): Over => ({
  'alpaca.assets': url => {
    if (url.searchParams.get('asset_class') === 'crypto') return Response.json(['BTC/USD', 'ETH/USD', 'USDC/USD', 'NEW/USD'].map(symbol => ({ class: 'crypto', status: 'active', symbol, name: symbol, exchange: 'CRYPTO', tradable: true, fractionable: true, min_trade_increment: '0.0001', price_increment: '0.01' })));
    const at = url.searchParams.get('exchange');
    return Response.json([...Object.entries(shares).filter(([, s]) => s[0] === at).map(([symbol]) => symbol), 'NOTINPOOL'].map(symbol => ({ class: 'us_equity', status: 'active', symbol, name: `${symbol} Inc. Common Stock`, exchange: at, tradable: true, fractionable: true })));
  },
  'finnhub.profile': url => { const symbol = url.searchParams.get('symbol')!; const s = shares[symbol]; return Response.json(s ? { name: `${symbol} Inc`, country: s[1], currency: s[2], finnhubIndustry: 'Technology', marketCapitalization: s[3] } : {}); },
  'alpaca.stock_bars': () => Response.json({ bars: { AAPL: [{ t: '2026-12-28T05:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 5 }] }, next_page_token: null }),
  'alpaca.coin_bars': url => Response.json({ bars: Object.fromEntries(['BTC/USD', 'ETH/USD'].map(s => [s, [{ t: `${url.searchParams.get('start')!}T00:00:00Z`, o: 1, h: 1, l: 1, c: 1, v: 5 }]])), next_page_token: null }),
  'coingecko.markets': () => Response.json([{ symbol: 'btc', market_cap: 9e11, circulating_supply: 1 }, { symbol: 'eth', market_cap: 2e11, circulating_supply: 1 }]),
  ...over,
});
const build = async (over: Over = market(), londonDate = '2026-12-29', step: Do = (_, work) => work(), sizes: Partial<{ us: number; global: number; crypto: number }> = { us: 2, global: 1, crypto: 2 }, more: Partial<BuildDeps> & { /** Whether a list that waits is let in at once, as a person would. A first one is, unless a test says no. */ letIn?: boolean; accountId?: string } = { rankBy: 'market_value' }): Promise<Built> => {
  let now = Date.parse(`${londonDate}T09:00:00Z`);
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const got = await buildUniverse({ ...more, keep: w => keepWaiting(RAW, w), db: DB, londonDate, step, sizes, now: () => new Date(now).toISOString(), sources: () => {
    const client = listClient(makeEnv(), { off: more.rankBy === 'market_value' ? new Set() : SWITCHED_OFF, transport: fakeProviders(over), clock });
    return { assets: new AlpacaAssets(client), reference: new ProviderReference(client), companies: new SecFacts(client), prices: new AlpacaPrices(client), drops: client.drops };
  } });
  if (got.outcome !== 'refused' || !got.waits || !(more.letIn ?? got.waits.first)) return got;
  const done = await letIn({ db: DB, bucket: RAW, name: got.waits.name, londonDate, now: new Date(now).toISOString(), accountId: more.accountId ?? 'nobody' });
  return done.outcome === 'saved' ? { ...got, ...done, moved: [], renamed: [], rankBy: more.rankBy ?? 'dollars_traded' } : { ...got, ...done };
};
const rows = async (): Promise<Record<string, unknown>[]> => (await DB.prepare('SELECT symbol, grp, rank, asset_class, market_cap_usd, qty_step, price_step, name_source, sector, valid_from, valid_to, universe_version FROM universe_members ORDER BY valid_from, grp DESC, rank').all()).results;

test('the largest of each group, in dollars, with the steps to trade them in', async () => {
  const got = await build();
  expect(got).toMatchObject({ outcome: 'saved', members: 5, changedPct: 0 });
  expect((await rows()).map(r => [r.symbol, r.grp, r.rank, r.market_cap_usd, r.qty_step, r.price_step])).toEqual([
    ['AAPL', 'us', 1, 300e6, '0.001', null], ['MSFT', 'us', 2, 200e6, '0.001', null], ['SAP', 'global', 1, 160e6, '0.001', null],
    ['BTC/USD', 'crypto', 1, 9e11, '0.0001', '0.01'], ['ETH/USD', 'crypto', 2, 2e11, '0.0001', '0.01'],
  ]);
  const why = Object.fromEntries(got.dropped.map(d => [d.symbol, d.reason]));
  expect(why).toMatchObject({ JPM: 'below the 2 largest', TSM: 'below the 1 largest', NVDA: 'not in the list of what Alpaca trades', 'SOL/USD': 'not in the list of what Alpaca trades' });
  expect(why).not.toHaveProperty('NOTINPOOL');
  expect((await rows()).map(r => r.name_source)).toEqual(['alpaca', 'alpaca', 'alpaca', 'symbol', 'symbol']) // the coins here have no name but their symbol;
});

test('a rebuild closes each row once and opens new ones; the past stays as it was', async () => {
  await build();
  const before = await rows();
  expect(await build(market(), '2027-01-02')).toMatchObject({ outcome: 'saved', changedPct: 0 });
  const all = await rows();
  expect(all).toHaveLength(10);
  expect(all.slice(0, 5)).toEqual(before.map(r => ({ ...r, valid_to: '2027-01-02' })));
  expect(all.slice(5).every(r => r.valid_from === '2027-01-02' && r.valid_to === null)).toBe(true);
  expect(new Set(all.map(r => r.universe_version)).size).toBe(2);
});

test('the sizes come from the settings; only active assets of the two exchanges are asked for, and each member has its sector', async () => {
  expect(trading.universe).toMatchObject({ UNIVERSE_US: 100, UNIVERSE_GLOBAL: 30, UNIVERSE_CRYPTO: 20, UNIVERSE_ALLOW_OTC: false });
  const asked: URL[] = [], coins = seed.coins.filter(c => !seed.exclude_always.includes(c));
  const pool = Object.fromEntries(seed.stocks.map((s, k) => [s, ['NYSE', k % 2 ? 'DE' : 'US', 'USD', 1000 - k] as (typeof SHARES)[string]]));
  const wide = market({}, pool), assets = wide['alpaca.assets']!;
  const got = await build({ ...wide,
    'alpaca.assets': async url => {
      asked.push(url);
      if (url.searchParams.get('asset_class') === 'crypto') return Response.json(coins.map(symbol => ({ class: 'crypto', status: 'active', symbol, name: symbol, exchange: 'CRYPTO', tradable: true, fractionable: true, min_trade_increment: '0.0001', price_increment: '0.01' })));
      // The largest company of all is on the list and no longer active.
      return Response.json((await (await assets(url)).json<{ symbol: string }[]>()).map(a => (a.symbol === seed.stocks[0] ? { ...a, status: 'inactive' } : a)));
    },
    'alpaca.coin_bars': url => Response.json({ bars: Object.fromEntries(coins.map(s => [s, [{ t: `${url.searchParams.get('start')!}T00:00:00Z`, o: 1, h: 1, l: 1, c: 1, v: 5 }]])), next_page_token: null }),
    'coingecko.markets': () => Response.json(coins.map((s, k) => ({ symbol: s.split('/')[0]!.toLowerCase(), market_cap: 1e9 - k, circulating_supply: 1 }))),
  }, '2026-12-29', undefined, {});
  expect(got).toMatchObject({ outcome: 'saved', members: 150 });
  expect((await DB.prepare('SELECT grp, sector, COUNT(*) AS n FROM universe_members GROUP BY grp, sector ORDER BY n DESC').all()).results).toEqual([{ grp: 'us', sector: 'Technology', n: 100 }, { grp: 'global', sector: 'Technology', n: 30 }, { grp: 'crypto', sector: 'Crypto', n: 20 }]);
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM universe_members WHERE symbol = ?').bind(seed.stocks[0]!).first('n')).toBe(0);
  expect(asked.every(u => u.searchParams.get('status') === 'active')).toBe(true);
  expect([...new Set(asked.map(u => u.searchParams.get('exchange')))].sort()).toEqual(['NASDAQ', 'NYSE', null]);
});

test('a company whose country changes is named, with both', async () => {
  await build();
  const moved = { ...SHARES, SAP: ['NYSE', 'US', 'USD', 260] as (typeof SHARES)[string], TSM: ['NYSE', 'TW', 'TWD', 1] as (typeof SHARES)[string], MSFT: ['NASDAQ', 'NL', 'USD', 200] as (typeof SHARES)[string] };
  expect(await build(market({}, moved), '2027-01-02')).toMatchObject({ outcome: 'saved', moved: [{ symbol: 'SAP', from: 'DE', to: 'US' }, { symbol: 'MSFT', from: 'US', to: 'NL' }] });
});

test('a coin goes by its own name without the dollar, or by its symbol when the name is not plainly one', async () => {
  const coin = { class: 'crypto', status: 'active', exchange: 'CRYPTO', tradable: true, fractionable: true, min_trade_increment: '0.0001', price_increment: '0.01' };
  const client = new ProviderClient(makeEnv(), { transport: fakeProviders({ 'alpaca.assets': () => Response.json([{ ...coin, symbol: 'BTC/USD', name: 'Bitcoin / US Dollar' }, { ...coin, symbol: 'ETH/USD', name: 'Ether see nova-login.me / US Dollar' }, { ...coin, symbol: 'X/USD', name: 'X', price_increment: '0' }]) }) });
  expect(await new AlpacaAssets(client).coins()).toMatchObject({ rows: [{ symbol: 'BTC/USD', name: 'Bitcoin' }, { symbol: 'ETH/USD', name: 'ETH' }], bad: 1 });
});

test('the same build again on the same day changes nothing', async () => {
  await build();
  const before = await rows();
  expect(await build()).toMatchObject({ outcome: 'saved' });
  expect(await rows()).toEqual(before);
});

test('a rebuild that would replace more than a fifth is refused, and the universe in force stays', async () => {
  await build(); // five members, so one leaving is exactly a fifth
  const one = { ...SHARES, MSFT: ['NASDAQ', 'US', 'USD', 1] as (typeof SHARES)[string] };
  expect(await build(market({}, one), '2027-01-02')).toMatchObject({ outcome: 'saved', changedPct: 20 });
  const before = await rows();
  const two = { ...SHARES, SAP: ['NYSE', 'DE', 'USD', 1] as (typeof SHARES)[string] }; // MSFT back for JPM, TSM for SAP
  expect(await build(market({}, two), '2027-02-06')).toMatchObject({ outcome: 'refused', changedPct: 40, reason: 'it would replace 40% of the names' });
  expect(await rows()).toEqual(before);
});

test('coins with no price for the day before are left out, so a build on stale prices is refused', async () => {
  const stale = market({ 'alpaca.coin_bars': () => Response.json({ bars: { 'BTC/USD': [{ t: '2026-12-20T00:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 5 }] }, next_page_token: null }) });
  const got = await build(stale);
  expect(got).toMatchObject({ outcome: 'refused', reason: 'not enough names for: crypto' });
  expect(got.dropped).toContainEqual({ symbol: 'BTC/USD', reason: 'no current price history' });
});

test('a build for a day before the universe in force is refused, and no row changes', async () => {
  await build(market(), '2027-01-05');
  await build(market(), '2027-01-07');
  const before = await rows();
  await expect(build(market(), '2027-01-06')).rejects.toThrow('from a later day');
  expect(await rows()).toEqual(before);
  expect(before.every(r => r.valid_to === null || (r.valid_to as string) >= (r.valid_from as string))).toBe(true);
});

test('too few names for a group is refused', async () => {
  expect(await build(market(), '2026-12-29', undefined, { us: 2, global: 1, crypto: 3 })).toMatchObject({ outcome: 'refused', reason: 'not enough names for: crypto' });
  expect(await rows()).toEqual([]);
});

test('a profile we could not ask for stops the build; it never drops the company', async () => {
  const good = market();
  const down = market({ 'finnhub.profile': url => (url.searchParams.get('symbol') === 'AAPL' ? new Response('', { status: 503 }) : good['finnhub.profile']!(url)) });
  await expect(build(down)).rejects.toThrow('company profiles could not be read');
  expect(await rows()).toEqual([]);
});

test.each<[string, Endpoint]>([['asset list', 'alpaca.assets'], ['exchange rates', 'coingecko.rates'], ['volumes', 'alpaca.stock_bars'], ['coin values', 'coingecko.markets'], ['coin prices', 'alpaca.coin_bars']])('no %s, no build', async (_, endpoint) => {
  await expect(build(market({ [endpoint]: () => new Response('', { status: 503 }) }))).rejects.toThrow();
  expect(await rows()).toEqual([]);
});

test('every step has a name of its own and gives back something a Workflow can keep', async () => {
  const names: string[] = [];
  await build(market(), '2026-12-29', async (name, work) => { names.push(name); const got = await work(); expect(structuredClone(got)).toEqual(got); expect(JSON.stringify(got).length).toBeLessThan(500_000); return got; });
  expect(new Set(names).size).toBe(names.length);
  expect(names.at(-1)).toBe('universe save');
});

// ---- ranked by dollars traded, with Finnhub and CoinGecko switched off (ADR-019) ----
/** GOOGL and META stand for two share classes: one id. Where SEC says the company is, its industry code, its id, and the dollars traded on a usual day. */
const RECORDS: Record<string, [code: string, words: string, sic: string, cik: number, dollars: number]> = {
  AAPL: ['CA', 'CA', '3571', 11, 100], MSFT: ['WA', 'WA', '7372', 12, 300], JPM: ['NY', 'NY', '6021', 13, 200], GOOGL: ['CA', 'CA', '7370', 14, 90], META: ['CA', 'CA', '7370', 14, 80],
  TSM: ['F5', 'Taiwan, Province of China', '3674', 15, 70], SAP: ['2M', 'Germany', '7372', 16, 60],
};
const traded = (over: Over = {}, records = RECORDS): Over => market({
  'sec.tickers': () => Response.json(Object.fromEntries(Object.entries(records).map(([ticker, r], k) => [k, { cik_str: r[3], ticker: ticker.replace('.', '-'), title: ticker }]))),
  'sec.submissions': url => {
    const r = Object.values(records).find(x => url.pathname.endsWith(`CIK${String(x[3]).padStart(10, '0')}.json`))!;
    return Response.json({ sic: r[2], addresses: { business: { stateOrCountry: r[0], stateOrCountryDescription: r[1] } }, filings: { recent: {} } });
  },
  'alpaca.stock_bars': () => Response.json({ bars: Object.fromEntries(Object.entries(records).map(([s, r]) => [s, [{ t: '2026-12-24T05:00:00Z', o: 1, h: 1, l: 1, c: 1, v: r[4] }, { t: '2026-12-28T05:00:00Z', o: 1, h: 1, l: 1, c: 1, v: r[4] }]])), next_page_token: null }),
  // On the last day more of Bitcoin is traded; on a usual day of the thirty more of Ether.
  'alpaca.coin_bars': () => Response.json({ bars: { 'BTC/USD': [{ t: '2026-12-28T00:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 10 }], 'ETH/USD': [{ t: '2026-12-20T00:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 9 }, { t: '2026-12-28T00:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 9 }] }, next_page_token: null }),
  'finnhub.profile': () => { throw new Error('Finnhub is switched off'); }, 'coingecko.markets': () => { throw new Error('CoinGecko is switched off'); }, 'coingecko.rates': () => { throw new Error('CoinGecko is switched off'); },
  ...over,
}, Object.fromEntries(Object.keys(records).map(s => [s, ['NYSE', '', '', 0] as (typeof SHARES)[string]])));
const byTrade: Partial<BuildDeps> = { rankBy: 'dollars_traded' };
const three = { us: 3, global: 1, crypto: 2 };

test('the setting in force ranks by dollars traded; no provider that is switched off is asked, and no market value is made up', async () => {
  expect(trading.universe.RANK_BY).toBe('dollars_traded');
  const got = await build(traded(), '2026-12-29', undefined, three, {});
  expect(got).toMatchObject({ outcome: 'saved', members: 6, rankBy: 'dollars_traded', coinDays: { usual: 2, of: seed.coins.length } });
  expect((await DB.prepare('SELECT symbol, grp, rank, country, sector, market_cap_usd AS cap FROM universe_members ORDER BY rowid').all()).results).toEqual([
    { symbol: 'MSFT', grp: 'us', rank: 1, country: 'US', sector: 'Technology', cap: null }, { symbol: 'JPM', grp: 'us', rank: 2, country: 'US', sector: 'Finance', cap: null }, { symbol: 'AAPL', grp: 'us', rank: 3, country: 'US', sector: 'Technology', cap: null },
    { symbol: 'TSM', grp: 'global', rank: 1, country: 'Taiwan, Province of China', sector: 'Technology', cap: null },
    { symbol: 'ETH/USD', grp: 'crypto', rank: 1, country: null, sector: 'Crypto', cap: null }, { symbol: 'BTC/USD', grp: 'crypto', rank: 2, country: null, sector: 'Crypto', cap: null },
  ]);
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM raw_fetches WHERE provider IN ('finnhub', 'coingecko')").first('n')).toBe(0);
});
test('the version says by what it was ranked', async () => {
  const one = await build(traded(), '2026-12-29', undefined, three, byTrade), other = await build(market(), '2026-12-30');
  expect([one, other].map(b => b.outcome === 'saved' && rankedBy(b.version))).toEqual(['dollars_traded', false]); // five of six would go
  expect(rankedBy('2026-12-29-0a1b2c3d')).toBe('market_value');
});
test('ENG-002: of two share classes of one company only the more traded stays, by SEC\u2019s id', async () => {
  const got = await build(traded(), '2026-12-29', undefined, { us: 4, global: 1, crypto: 2 }, byTrade);
  expect((await rows()).map(r => r.symbol)).toContain('GOOGL');
  expect(got.dropped).toContainEqual({ symbol: 'META', reason: 'another share class of GOOGL' });
});
test('a name that was not traded, or that SEC has no record or no address of, is left out with the reason', async () => {
  const records = { ...RECORDS, JPM: ['NY', 'NY', '6021', 13, 0], AAPL: ['', '', '3571', 11, 10] } as typeof RECORDS;
  const all = traded({}, records), tickers = all['sec.tickers']!;
  const got = await build({ ...all, 'sec.tickers': async url => Response.json(Object.fromEntries(Object.entries(await (await tickers(url)).json<Record<string, { ticker: string }>>()).filter(([, t]) => t.ticker !== 'SAP'))) }, '2026-12-29', undefined, { us: 2, global: 1, crypto: 2 }, { ...byTrade, unreadMaxPct: 50 });
  expect(got).toMatchObject({ outcome: 'saved', unread: ['AAPL', 'SAP'] });
  expect(Object.fromEntries(got.dropped.map(d => [d.symbol, d.reason]))).toMatchObject({ JPM: 'not traded on most of the last 30 days', AAPL: 'no company record', SAP: 'no company record' });
});
test('the first list stays out of force until it is let in by hand, and says who was left out and why; the rules\u2019 own are not named', async () => {
  const records = { ...RECORDS, SAP: ['', '', '7372', 16, 60] } as typeof RECORDS, more = { ...byTrade, unreadMaxPct: 50 };
  const first = await build(traded({}, records), '2026-12-29', undefined, three, { ...more, letIn: false });
  expect(first).toMatchObject({ outcome: 'refused', waits: { members: 6, first: true }, reason: 'the first list waits until it has been read' });
  expect(await rows()).toEqual([]);
  const said = leftOut(first.dropped.filter(d => d.reason !== NOT_LISTED));
  // The kept list holds them too: the screen reads it from there, and would otherwise say that nobody was left out.
  const list = first.outcome === 'refused' && await (await RAW.get(`lists/${first.waits!.name}.json`))!.json<{ dropped: typeof first.dropped }>();
  expect(list && list.dropped).toEqual(first.dropped);
  expect(said).toEqual({ count: 1, words: 'no company record: SAP' }); // not GOOGL, below the largest, nor its second share class
  expect(await build(traded({}, records), '2026-12-29', undefined, three, { ...more, letIn: true })).toMatchObject({ outcome: 'saved', members: 6 });
  expect(await build(traded({}, records), '2026-12-29', undefined, three, { ...more, letIn: false })).toMatchObject({ outcome: 'saved' }); // the ones after it come by themselves
});
test('ENG-012: the very first list fills the watchlist with the largest American companies, once, and never what the Owner has made of it', async () => {
  const pins = async (): Promise<unknown[]> => (await DB.prepare("SELECT slot, symbol FROM watchlist_items WHERE account_id = 'own' ORDER BY slot").all()).results.map(r => `${String(r.slot)} ${String(r.symbol)}`);
  const again = (): Promise<Built> => build(traded(), '2026-12-29', undefined, three, { ...byTrade, accountId: 'own' });
  expect(await build(traded(), '2026-12-29', undefined, three, { ...byTrade, accountId: 'own', letIn: false })).toMatchObject({ outcome: 'refused' });
  expect(await pins()).toEqual([]); // not before the list is in force
  await again();
  expect(await pins()).toEqual(['1 MSFT', '2 JPM', '3 AAPL']); // no more than there are; TSM and the coins are none
  await DB.prepare("DELETE FROM watchlist_items WHERE account_id = 'own'").run(); // the Owner empties it
  expect(await again()).toMatchObject({ outcome: 'saved' });
  expect(await pins()).toEqual([]);
});
test('ENG-012: no more are pinned than there are slots', async () => {
  const seven = Object.fromEntries(seed.stocks.slice(0, 7).map((s, k) => [s, ['CA', 'CA', '7372', 100 + k, 1000 - k]])) as typeof RECORDS;
  await build(traded({}, { ...seven, SAP: RECORDS.SAP! }), '2026-12-29', undefined, { us: 7, global: 1, crypto: 2 }, { ...byTrade, accountId: 'own' });
  expect((await DB.prepare("SELECT symbol FROM watchlist_items WHERE account_id = 'own' ORDER BY slot").all()).results.map(r => r.symbol)).toEqual(seed.stocks.slice(0, 5));
});
test('ENG-012: a watchlist that is there before the first list stays as it is, and only as many are pinned as there are slots', async () => {
  await DB.prepare("INSERT INTO watchlist_items VALUES ('own', 1, 'JPM', 'x')").run();
  for (const accountId of ['own', 'new']) { await DB.prepare('DELETE FROM universe_members').run(); await build(traded(), '2026-12-29', undefined, three, { ...byTrade, accountId }); }
  expect((await DB.prepare('SELECT account_id AS a, COUNT(*) AS n FROM watchlist_items GROUP BY 1 ORDER BY 1').all()).results).toEqual([{ a: 'new', n: 3 }, { a: 'own', n: 1 }]);
  expect(trading.watchlist.WATCHLIST_SLOTS).toBe(5);
});
// ---- what comes into force is what was read ----
const wait = async (over: Over = traded(), day = '2026-12-29', more: Partial<BuildDeps> = byTrade): Promise<string> => { const got = await build(over, day, undefined, three, { ...more, letIn: false }); if (got.outcome !== 'refused' || !got.waits) throw new Error('nothing waits'); return got.waits.name; };
const enter = (name: string, londonDate = '2026-12-29'): ReturnType<typeof letIn> => letIn({ db: DB, bucket: RAW, name, londonDate, now: `${londonDate}T12:00:00.000Z`, accountId: 'own' });
test('exactly the list that was read comes into force, whatever a later build would give; twice is once', async () => {
  const name = await wait();
  expect(name).toMatch(/^2026-12-29-[0-9a-f]{16}$/);
  const bars = traded()['alpaca.stock_bars']!, without = { ...traded(), 'alpaca.stock_bars': async (url: URL) => { const got = await (await bars(url)).json<{ bars: Record<string, unknown> }>(); return Response.json({ ...got, bars: Object.fromEntries(Object.entries(got.bars).filter(([s]) => s !== 'MSFT')) }); } } as Over;
  const other = await wait(without, '2026-12-29', { ...byTrade, unreadMaxPct: 50 });
  expect([other === name, await wait() === name]).toEqual([false, true]); // the same answers give the same name
  const done = await enter(name, '2026-12-31');
  expect(done).toMatchObject({ outcome: 'saved', members: 6 });
  expect((await rows()).map(r => [r.symbol, r.valid_from])).toEqual(['MSFT', 'JPM', 'AAPL', 'TSM', 'ETH/USD', 'BTC/USD'].map(s => [s, '2026-12-31']));
  expect(await enter(name, '2026-12-31')).toEqual({ ...done, added: 0 });
  expect(await rows()).toHaveLength(6);
  expect(await enter(other)).toEqual({ outcome: 'refused', reason: 'another list has come into force since: build again and read it' });
});
test('of two words for two lists at the same moment one comes in, and the other is refused', async () => {
  const one = await wait(), two = await wait(traded({}, { ...RECORDS, JPM: ['NY', 'NY', '6021', 13, 999] }));
  const got = await Promise.all([enter(one), enter(two)]);
  expect(got.map(g => g.outcome).sort()).toEqual(['refused', 'saved']);
  const saved = got.find(g => g.outcome === 'saved') as { version: string };
  expect((await rows()).map(r => [r.universe_version, r.valid_to])).toEqual(Array.from({ length: 6 }, () => [saved.version, null]));
});
test('a list that would replace another than the one it was made after changes nothing, asked in the batch itself', async () => {
  await build(traded(), '2026-12-29', undefined, three, byTrade);
  const before = await rows(), member = { symbol: 'ZZZ', name: 'Z', group: 'us' as const, sector: 'Other', country: 'US', exchange: 'NYSE', marketCapUsd: null, rank: 1, qtyStep: '1', priceStep: null, nameSource: 'alpaca' as const };
  for (const after of [null, 'another']) await saveUniverse(DB, '2026-12-30', [member], '2026-12-30T00:00:00.000Z', 'dollars_traded', null, after);
  expect(await rows()).toEqual(before);
  await saveUniverse(DB, '2026-12-30', [member], '2026-12-30T00:00:00.000Z', 'dollars_traded', null, before[0]!.universe_version as string);
  expect((await rows()).filter(r => r.valid_to === null).map(r => r.symbol)).toEqual(['ZZZ']);
});
test('a list that is not there, was changed, or is older than three days does not come in', async () => {
  const name = await wait(), key = `lists/${name}.json`, text = await (await RAW.get(key))!.text(), no = (reason: string): object => ({ outcome: 'refused', reason: `${reason}: build again and read it` });
  for (const bad of ['2026-12-29-0000000000000000', '../journal/x', '', name.slice(0, -1)]) expect(await enter(bad)).toEqual(no('there is no list of that name'));
  await RAW.put(key, text.replace('MSFT', 'EVIL')); expect(await enter(name)).toEqual(no('the list is not what it was when it was read'));
  for (const broken of ['', text.slice(0, 200), 'no list']) { await RAW.put(key, broken); expect(await enter(name)).toEqual(no('the list is not what it was when it was read')); }
  await RAW.put(key, text); expect(await enter(name, '2027-01-02')).toEqual(no('the list is older than 3 days'));
  expect(await rows()).toEqual([]);
  expect((await enter(name, '2027-01-01')).outcome).toBe('saved');
});
test('SEC gives a foreign address in one of two ways, and both are read', async () => {
  // The two kinds as pt04 found them in real records: the older fields, or the newer ones with the older empty.
  const older = { stateOrCountry: 'P7', stateOrCountryDescription: 'Netherlands', isForeignLocation: null, country: null, countryCode: null };
  const newer = { stateOrCountry: '', stateOrCountryDescription: '', isForeignLocation: 1, country: 'Taiwan', countryCode: 'F5' };
  const seen = async (address: object): Promise<unknown> => (await new SecFacts(new ProviderClient(makeEnv(), { transport: fakeProviders({ 'sec.submissions': () => Response.json({ sic: '3674', addresses: { business: address } }) }) })).company('0000000001'))?.country;
  expect([await seen(older), await seen(newer), await seen({ ...newer, stateOrCountry: null, stateOrCountryDescription: null })]).toEqual(['Netherlands', 'Taiwan', 'Taiwan']);
  expect([await seen({ stateOrCountry: 'CA', stateOrCountryDescription: 'CA', country: null }), await seen({ ...newer, country: 'United States', countryCode: 'X1' }), await seen({ ...newer, country: null })]).toEqual(['US', 'US', undefined]);
});
test('companies without a price are counted, and too many of them stop the build', async () => {
  const all = traded(), bars = all['alpaca.stock_bars']!;
  const without = { ...all, 'alpaca.stock_bars': async (url: URL) => { const got = await (await bars(url)).json<{ bars: Record<string, unknown> }>(); delete got.bars.MSFT; return Response.json(got); } } as Over;
  expect(await build(without, '2026-12-29', undefined, { us: 2, global: 1, crypto: 2 }, byTrade)).toMatchObject({ outcome: 'refused', reason: '1 of 7 companies had no usual price in the last 30 days', unpriced: ['MSFT'] });
  expect(await build(without, '2026-12-29', undefined, { us: 2, global: 1, crypto: 2 }, { ...byTrade, unreadMaxPct: 50 })).toMatchObject({ outcome: 'saved', unpriced: ['MSFT'] });
});
test('when one of the first ten in force has no price the rebuild stops, however few there are', async () => {
  await build(traded(), '2026-12-29', undefined, three, byTrade);
  const all = traded(), bars = all['alpaca.stock_bars']!;
  const without = (symbol: string): Over => ({ ...all, 'alpaca.stock_bars': async url => { const got = await (await bars(url)).json<{ bars: Record<string, unknown> }>(); return Response.json({ ...got, bars: Object.fromEntries(Object.entries(got.bars).filter(([s]) => s !== symbol)) }); } });
  const more = { ...byTrade, unreadMaxPct: 50 };
  expect(await build(without('MSFT'), '2026-12-29', undefined, three, more)).toMatchObject({ outcome: 'refused', reason: 'no price for MSFT, among the first 10 of the list' });
  expect(await build({ ...all, 'alpaca.coin_bars': () => Response.json({ bars: { 'ETH/USD': [{ t: '2026-12-28T00:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 9 }] }, next_page_token: null }) }, '2026-12-29', undefined, { ...three, crypto: 1 }, more)).toMatchObject({ outcome: 'refused', reason: 'no price for BTC/USD, among the first 10 of the list' });
  // NVDA's case: an address that cannot be read is no reason to go either. One far down is left out and named.
  const noAddress = (symbol: string): Over => traded({}, { ...RECORDS, [symbol]: ['', '', ...RECORDS[symbol]!.slice(2)] } as typeof RECORDS);
  expect(await build(noAddress('MSFT'), '2026-12-29', undefined, three, more)).toMatchObject({ outcome: 'refused', reason: 'no company record for MSFT, among the first 10 of the list' });
  expect(await build(noAddress('SAP'), '2026-12-29', undefined, three, more)).toMatchObject({ outcome: 'saved', unread: ['SAP'] });
  expect(await build(without('SAP'), '2026-12-29', undefined, three, more)).toMatchObject({ outcome: 'saved', unpriced: ['SAP'] }); // it is not in the list
});
test('a usual day is the middle one: a huge day puts nobody first, few days are not enough, and the day of the build is not asked for', async () => {
  const asked: URL[] = [], all = traded(), week = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28'];
  const traded5: Record<string, number[]> = { MSFT: [30, 30, 31, 32, 32], JPM: [1, 1, 20, 9000, 9000], GOOGL: [10, 10, 25, 26, 26], AAPL: [99_999] };
  const over = { ...all, 'alpaca.stock_bars': (url: URL) => { asked.push(url); return Response.json({ next_page_token: null, bars: Object.fromEntries(Object.keys(RECORDS).map(s => [s, (traded5[s] ?? [5, 5, 5, 5, 5]).map((v, k) => ({ t: `${week[k]!}T05:00:00Z`, o: 1, h: 1, l: 1, c: 1, v }))])) }); } } as Over;
  const got = await build(over, '2026-12-29', undefined, three, { ...byTrade, unreadMaxPct: 50 });
  expect((await rows()).filter(r => r.grp === 'us').map(r => r.symbol)).toEqual(['MSFT', 'GOOGL', 'JPM']); // by the sum or the average JPM is first
  expect(got.unpriced).toEqual(['AAPL']);
  expect([...new Set(asked.map(u => `${u.searchParams.get('start')} ${u.searchParams.get('end')}`))]).toEqual(['2026-11-29 2026-12-28']);
});
test('a build stops when SEC\u2019s records can no longer be read, whichever part has changed, and says how many', async () => {
  const all = traded(), plain = all['sec.submissions']!;
  const changed = (over: object): Over => ({ ...all, 'sec.submissions': async url => Response.json({ ...await (await plain(url)).json<object>(), ...over }) });
  for (const over of [changed({ addresses: {} }), changed({ sic: 7372 }), { ...all, 'sec.tickers': () => Response.json({ data: [] }) }]) {
    expect(await build(over, '2026-12-29', undefined, three, byTrade)).toMatchObject({ outcome: 'refused', reason: "SEC's record of 7 of 7 companies could not be read whole" });
  }
  expect(await rows()).toEqual([]);
});
test('one record in fifty without its industry is counted and stays, in "Other"', async () => {
  const many = Object.fromEntries(seed.stocks.slice(0, 50).map((s, k) => [s, ['CA', 'CA', k ? '7372' : '', 100 + k, 1000 - k]])) as typeof RECORDS;
  many.SAP = RECORDS.SAP!;
  expect(await build(traded({}, many), '2026-12-29', undefined, three, byTrade)).toMatchObject({ outcome: 'saved', unread: [seed.stocks[0]] });
  expect(await DB.prepare('SELECT sector FROM universe_members WHERE symbol = ?').bind(seed.stocks[0]!).first('sector')).toBe('Other');
});
test('only the first ten of a group stop a rebuild: the eleventh without a price or an address is left out and named', async () => {
  const many = { ...Object.fromEntries(seed.stocks.slice(0, 14).map((s, k) => [s, ['CA', 'CA', '7372', 100 + k, 1000 - k]])), SAP: RECORDS.SAP! } as typeof RECORDS, sizes = { us: 12, global: 1, crypto: 2 };
  const make = (over: Record<string, (typeof RECORDS)[string]>): Promise<Built> => build(traded({}, { ...many, ...over }), '2026-12-29', undefined, sizes, { ...byTrade, unreadMaxPct: 50 });
  expect(await make({})).toMatchObject({ outcome: 'saved', members: 15 });
  const [tenth, eleventh] = [seed.stocks[9]!, seed.stocks[10]!], lost = (s: string): Record<string, (typeof RECORDS)[string]> => ({ [s]: ['', '', '7372', many[s]![3], many[s]![4]] });
  expect(await make(lost(tenth))).toMatchObject({ outcome: 'refused', reason: `no company record for ${tenth}, among the first 10 of the list` });
  expect(await make(lost(eleventh))).toMatchObject({ outcome: 'saved', unread: [eleventh] });
});
test('a coin that is listed and hardly traded has no usual day and does not count as one', async () => {
  const all = traded(), assets = all['alpaca.assets']!;
  const more = { ...all, 'alpaca.assets': async (url: URL) => { const got = await (await assets(url)).json<{ symbol: string }[]>(); return Response.json(url.searchParams.get('asset_class') === 'crypto' ? [...got, { ...got[0]!, symbol: 'SOL/USD', name: 'SOL/USD' }] : got); } } as Over;
  expect(seed.coins).toContain('SOL/USD');
  expect(await build(more, '2026-12-29', undefined, three, byTrade)).toMatchObject({ outcome: 'saved', coinDays: { usual: 2, of: seed.coins.length } });
});
test('a record we could not ask for stops the build; it never drops the company', async () => {
  await expect(build(traded({ 'sec.submissions': () => new Response('', { status: 503 }) }), '2026-12-29', undefined, three, byTrade)).rejects.toThrow('company records could not be read');
  await expect(build(traded({ 'sec.tickers': () => new Response('', { status: 503 }) }), '2026-12-29', undefined, three, byTrade)).rejects.toThrow("SEC's list of companies could not be read");
  expect(await rows()).toEqual([]);
});
test("when a build reaches the calls that SEC's day keeps for the evening run, it stops there: no half list, nothing waits, the list in force stays, and the evening can still ask", async () => {
  await build(traded(), '2026-12-29', undefined, three, byTrade);
  const before = await rows(), kept = async (): Promise<number> => (await RAW.list({ prefix: 'universe/' })).objects.length, waiting = await kept();
  await DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < ?) SELECT 'used' || n, 'sec', 'x', 'x', 200, 0, '2026-12-30T06:30:00.000Z' FROM k").bind(sec.list_per_day - 3).run();
  await expect(build(traded(), '2026-12-30', undefined, three, byTrade)).rejects.toThrow(/^\d company records could not be read$/);
  expect([await rows(), await kept()]).toEqual([before, waiting]);
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM raw_fetches WHERE provider = 'sec' AND fetched_at LIKE '2026-12-30%'").first('n')).toBe(sec.list_per_day);
  let now = Date.parse('2026-12-30T21:15:00Z');
  const evening = new ProviderClient(makeEnv(), { transport: fakeProviders(traded()), clock: { now: () => now, sleep: async ms => { now += ms; } } });
  expect((await evening.get('sec.tickers')).ok).toBe(true);
});
test('the change of the ranking is stopped like any other, is let through by hand only, and that word works for no other rebuild', async () => {
  await build(traded(), '2026-12-29', undefined, three, byTrade);
  const back = (londonDate: string, more: Partial<BuildDeps> & { letIn?: boolean }): Promise<Built> => build(market(), londonDate, undefined, { us: 2, global: 1, crypto: 2 }, { rankBy: 'market_value', ...more });
  expect(await back('2026-12-30', {})).toMatchObject({ outcome: 'refused', reason: 'it would replace 33% of the names, because they are ranked in another way now' });
  expect(await back('2026-12-30', { letIn: true })).toMatchObject({ outcome: 'saved', moved: [] });
  const two = { ...SHARES, SAP: ['NYSE', 'DE', 'USD', 1], MSFT: ['NASDAQ', 'US', 'USD', 1] } as typeof SHARES;
  expect(await build(market({}, two), '2027-01-02', undefined, undefined, { rankBy: 'market_value', letIn: true })).toMatchObject({ outcome: 'refused', reason: 'it would replace 40% of the names' });
});
test.each([['3571', 'Technology'], ['2834', 'Health'], ['2860', 'Chemicals'], ['6021', 'Finance'], ['1311', 'Energy'], ['100', 'Everyday goods'], ['1531', 'Other'], ['', null], [null, null], ['7372x', null]])('industry code %s is %s', (sic, sector) => { expect(sectorOf(sic)).toBe(sector); });
