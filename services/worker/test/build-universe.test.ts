// ENG-001 to 007: the whole build, from the providers' answers to the rows. The companies' figures are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { AlpacaAssets, AlpacaPrices } from '../src/providers/alpaca.ts';
import { ProviderClient } from '../src/providers/client.ts';
import type { Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { ProviderReference } from '../src/providers/reference.ts';
import { buildUniverse, type Built, type Do } from '../src/run/build-universe.ts';
import seed from '../../../config/universe.seed.json';
import trading from '../../../config/trading.json';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB;
beforeEach(async () => { await DB.batch(['universe_members', 'raw_fetches'].map(t => DB.prepare(`DELETE FROM ${t}`))); });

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
const build = async (over: Over = market(), londonDate = '2026-12-29', step: Do = (_, work) => work(), sizes: Partial<{ us: number; global: number; crypto: number }> = { us: 2, global: 1, crypto: 2 }): Promise<Built> => {
  let now = Date.parse(`${londonDate}T09:00:00Z`);
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  return buildUniverse({ db: DB, londonDate, step, sizes, now: () => new Date(now).toISOString(), sources: () => {
    const client = new ProviderClient(makeEnv(), { transport: fakeProviders(over), clock });
    return { assets: new AlpacaAssets(client), reference: new ProviderReference(client), prices: new AlpacaPrices(client), drops: client.drops };
  } });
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
