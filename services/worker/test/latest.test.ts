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

const T = '2026-12-29T15:00:00Z';
test.each<[string, unknown, bigint | null]>([
  ['a trade alone', { latestTrade: { t: T, p: 2 } }, 2_000_000_000n], ['a minute alone', { minuteBar: { t: T, c: 0.000003095 } }, 3095n], ['a trade of zero and a good minute', { latestTrade: { t: T, p: 0 }, minuteBar: { t: '2026-12-29T14:00:00Z', c: 3 } }, 3_000_000_000n],
  ['a trade from the future', { latestTrade: { t: '2026-12-29T16:00:00Z', p: 2 } }, null], ['no time', { latestTrade: { p: 2 } }, null], ['nulls', { latestTrade: null, minuteBar: null }, null], ['nothing', null, null],
])('%s', async (_, snapshot, price) => {
  const { prices } = desk({ 'alpaca.stock_snapshots': () => Response.json({ AAA: snapshot }) });
  expect((await prices.latest(['AAA'])).get('AAA')?.price ?? null).toBe(price);
});
