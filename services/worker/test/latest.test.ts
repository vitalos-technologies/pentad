// DAT-014: the latest prices. The shapes of the coins' answer were seen on the live service; the figures are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { ProviderClient } from '../src/providers/client.ts';
import type { Endpoint } from '../src/providers/endpoints.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { LatestPrices } from '../src/providers/latest.ts';
import { makeEnv } from './helpers.ts';

beforeEach(async () => { await bindings.DB.prepare('DELETE FROM raw_fetches').run(); });
const desk = (over: Partial<Record<Endpoint, FakeAnswer>> = {}): { prices: LatestPrices; asked: URL[]; pass: (ms: number) => void } => {
  let now = Date.parse('2026-12-29T15:00:30Z');
  const asked: URL[] = [], fake = fakeProviders(over);
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  return { asked, pass: ms => { now += ms; }, prices: new LatestPrices(() => new ProviderClient(makeEnv(), { clock, random: () => 0, transport: r => { asked.push(new URL(r.url)); return fake(r); } }), clock.now) };
};
const shown = async (p: LatestPrices, names: string[]): Promise<unknown[]> => [...await p.latest(names)].map(([s, { price, at }]) => [s, price, at]);

test('one call for the shares, one for the coins, and the newer of trade and minute', async () => {
  const { prices, asked } = desk();
  expect(await shown(prices, ['BTC/USD', 'AAA', 'AAA', 'NOPE'])).toEqual([['AAA', 103_950_000_000n, '2026-12-29T15:00:00.123Z'], ['BTC/USD', 91_000_250_000_000n, '2026-12-29T14:59:00.000Z']]);
  expect(asked.map(u => [u.pathname, u.searchParams.get('symbols'), u.searchParams.get('feed')])).toEqual([['/v2/stocks/snapshots', 'AAA,NOPE', 'iex'], ['/v1beta3/crypto/us/snapshots', 'BTC/USD', null]]);
});

test('remembered for a minute, a name without a price too', async () => {
  const { prices, asked, pass } = desk();
  await prices.latest(['AAA', 'NOPE']);
  pass(59_000);
  await prices.latest(['AAA', 'NOPE']);
  expect(asked).toHaveLength(1);
  pass(1000);
  await prices.latest(['AAA']);
  expect(asked).toHaveLength(2);
});

test('nothing asked, nothing called', async () => {
  const { prices, asked } = desk();
  expect(await prices.latest([])).toEqual(new Map());
  expect(asked).toEqual([]);
});

test('when the call fails there is no price, not the old one, and the next round asks again', async () => {
  let down = false;
  const { prices, pass, asked } = desk({ 'alpaca.stock_snapshots': () => (down ? new Response('', { status: 403 }) : Response.json({ AAA: { latestTrade: { t: '2026-12-29T15:00:00Z', p: 5 } } })) });
  expect((await prices.latest(['AAA'])).size).toBe(1);
  down = true;
  pass(60_000);
  expect((await prices.latest(['AAA', 'BTC/USD'])).has('AAA')).toBe(false);
  down = false;
  expect((await prices.latest(['AAA'])).size).toBe(1);
  expect(asked.filter(u => u.pathname.includes('stocks'))).toHaveLength(3);
});

test('one name Alpaca does not know any more costs the others nothing: it is left out, the others are asked for again, and it is on record', async () => {
  for (const words of ['{"message":"invalid symbol: GONE"}', '{"code":400,"message":"code=400, message=invalid symbol: GONE"}', 'Invalid symbol: GONE.', `invalid symbol: GONE ${'x'.repeat(200_000)}`]) {
    const { prices, asked } = desk({ 'alpaca.stock_snapshots': url => (url.searchParams.get('symbols')!.split(',').includes('GONE') ? new Response(words, { status: 400 }) : Response.json({ AAA: { latestTrade: { t: '2026-12-29T15:00:00Z', p: 5 } } })) });
    expect(await shown(prices, ['AAA', 'GONE', 'BBB'])).toEqual([['AAA', 5_000_000_000n, '2026-12-29T15:00:00.000Z']]);
    expect(asked.map(u => u.searchParams.get('symbols'))).toEqual(['AAA,BBB,GONE', 'AAA,BBB']);
  }
  // In pieces that end anywhere, the name's own middle too.
  const pieces = (...parts: string[]): Response => new Response(new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } }), { status: 400 });
  for (const parts of [['inva', 'lid symbol: GONE'], ['invalid symbol: G', 'ONE"}']]) {
    const { prices, asked } = desk({ 'alpaca.stock_snapshots': url => (url.searchParams.get('symbols')!.split(',').includes('GONE') ? pieces(...parts) : Response.json({ G: { latestTrade: { t: '2026-12-29T15:00:00Z', p: 5 } } })) });
    expect((await prices.latest(['G', 'GONE'])).has('G')).toBe(true);
    expect(asked.map(u => u.searchParams.get('symbols'))).toEqual(['G,GONE', 'G']);
  }
  // Text that stops half-way is no text: nobody is left out for it, and it is not waited for.
  const endless = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('invalid symbol: BRK.B')); } });
  const { prices, asked } = desk({ 'alpaca.stock_snapshots': url => (url.searchParams.get('symbols')!.includes('BRK.B') ? new Response(endless, { status: 400 }) : Response.json({})) });
  await prices.latest(['AAA', 'BRK.B']);
  expect(asked).toHaveLength(1);
});
test('the refused name is compared whole, not by its beginning', async () => {
  const { prices, asked } = desk({ 'alpaca.stock_snapshots': url => (url.searchParams.get('symbols')!.split(',').includes('AAPL') ? new Response('invalid symbol: AAPL', { status: 400 }) : Response.json({})) });
  await prices.latest(['A', 'AAPL', 'AAPLX']);
  expect(asked.map(u => u.searchParams.get('symbols'))).toEqual(['A,AAPL,AAPLX', 'A,AAPLX']);
});
test('a refusal that names nobody we asked for, or name after name, is not asked again and again', async () => {
  for (const [words, calls] of [['invalid symbol: OTHER', 1], ['the request is wrong', 1], [null, 6]] as const) {
    const { prices, asked } = desk({ 'alpaca.stock_snapshots': url => new Response(words ?? `invalid symbol: ${url.searchParams.get('symbols')!.split(',')[0]!}`, { status: 400 }) });
    expect((await prices.latest(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])).size).toBe(0);
    expect(asked).toHaveLength(calls);
  }
});

const T = '2026-12-29T15:00:00Z';
test.each<[string, unknown, bigint | null]>([
  ['a trade alone', { latestTrade: { t: T, p: 2 } }, 2_000_000_000n], ['a minute alone', { minuteBar: { t: T, c: 0.000003095 } }, 3095n], ['a trade of zero and a good minute', { latestTrade: { t: T, p: 0 }, minuteBar: { t: '2026-12-29T14:00:00Z', c: 3 } }, 3_000_000_000n],
  ['a trade from the future', { latestTrade: { t: '2026-12-29T16:00:00Z', p: 2 } }, null], ['no time', { latestTrade: { p: 2 } }, null], ['nulls', { latestTrade: null, minuteBar: null }, null], ['nothing', null, null],
])('%s', async (_, snapshot, price) => {
  const { prices } = desk({ 'alpaca.stock_snapshots': () => Response.json({ AAA: snapshot }) });
  expect((await prices.latest(['AAA'])).get('AAA')?.price ?? null).toBe(price);
});

test('with a limit, a provider that never answers is given up on inside it, and coins are not kept waiting by shares', async () => {
  const silent = (r: Request): Promise<Response> => new Promise((_, no) => { r.signal.addEventListener('abort', () => { no(new Error('silent')); }); });
  const fake = fakeProviders({ 'alpaca.coin_snapshots': () => Response.json({ snapshots: { 'BTC/USD': { latestTrade: { t: '2026-01-02T10:00:00Z', p: 91000 } } } }) }); // the real clock runs here
  const prices = (transport: (r: Request) => Promise<Response>): LatestPrices => new LatestPrices(() => new ProviderClient(makeEnv(), { patienceMs: 600, transport }));
  let started = Date.now();
  expect([...await prices(silent).latest(['AAA', 'BTC/USD'])]).toEqual([]);
  expect(Date.now() - started).toBeLessThan(1500);
  started = Date.now();
  expect([...(await prices(r => (r.url.includes('/stocks/') ? silent(r) : fake(r))).latest(['AAA', 'BTC/USD'])).keys()]).toEqual(['BTC/USD']);
  expect(Date.now() - started).toBeLessThan(1500);
});

test('the limit covers the waits too: for a busy provider, for a full minute and for the next try', async () => {
  const took = async (transport: () => Promise<Response>, spend = 0): Promise<[number, number]> => {
    await bindings.DB.prepare('DELETE FROM raw_fetches').run();
    let now = Date.parse('2026-12-29T15:00:30Z'), calls = 0;
    const start = now;
    for (let k = 0; k < spend; k++) await bindings.DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) VALUES (?, 'alpaca', 'x', 'x', 200, 1, ?)").bind(`s${k}`, new Date(now - 1000).toISOString()).run();
    const client = new ProviderClient(makeEnv(), { patienceMs: 20_000, clock: { now: () => now, sleep: async ms => { now += ms; } }, random: () => 0, transport: () => { calls++; now += 9000; return transport(); } });
    expect((await client.get('alpaca.stock_snapshots', { symbols: 'AAA' })).ok).toBe(false);
    return [now - start, calls];
  };
  expect(await took(async () => new Response('', { status: 500 }))).toEqual([19_000, 2]);
  expect(await took(async () => new Response('', { status: 429, headers: { 'retry-after': '30' } }))).toEqual([9000, 1]);
  expect(await took(async () => new Response('', { status: 500 }), 150)).toEqual([0, 0]); // the minute is full for 59 seconds more
});
