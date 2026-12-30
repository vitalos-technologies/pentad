// RSK-033: Alpaca's list of one share's splits. Every answer is written by hand.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { ProviderClient } from '../src/providers/client.ts';
import { fakeProviders } from '../src/providers/fake.ts';
import { ListedSplits } from '../src/providers/splits.ts';
import allowances from '../../../config/providers.json';
import { AlpacaPrices } from '../src/providers/alpaca.ts';
import { makeEnv } from './helpers.ts';

beforeEach(async () => { await bindings.DB.prepare('DELETE FROM raw_fetches').run(); });
const desk = (answer: () => Response): { splits: ListedSplits; asked: URL[]; pass: (ms: number) => void } => {
  let now = Date.parse('2026-12-29T14:45:00Z');
  const asked: URL[] = [], fake = fakeProviders({ 'alpaca.corporate_actions': answer });
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  return { asked, pass: ms => { now += ms; }, splits: new ListedSplits(() => new ProviderClient(makeEnv(), { clock, random: () => 0, transport: r => { asked.push(new URL(r.url)); return fake(r); } }), clock.now) };
};
const split = (over: object = {}): object => ({ symbol: 'AAA', new_rate: 3, old_rate: 2, ex_date: '2027-01-11', process_date: '2027-01-11', ...over });
const list = (corporate_actions: object, next_page_token: string | null = null) => () => Response.json({ corporate_actions, next_page_token });

test('forward, reverse and unit splits and stock dividends of the name asked for, as shares after for each one before', async () => {
  const { splits, asked } = desk(list({
    forward_splits: [split(), split({ symbol: 'BBB' })], reverse_splits: [split({ new_rate: 1, old_rate: 20, ex_date: '2026-12-28' })],
    unit_splits: [{ old_symbol: 'AAA', new_symbol: 'AAB', new_rate: 1, old_rate: 2, effective_date: '2027-02-01', process_date: '2027-02-01' }],
    stock_dividends: [{ symbol: 'AAA', rate: 1.05, additional_rate: 0.05, ex_date: '2027-01-20', process_date: '2027-02-03' }],
  }));
  expect(await splits.of('AAA')).toEqual({ readAt: '2026-12-29T14:45:00.000Z', splits: [{ exDate: '2027-01-11', factor: 1.5, kind: 'forward_split' }, { exDate: '2026-12-28', factor: 0.05, kind: 'reverse_split' }, { exDate: '2027-02-01', factor: 0.5, kind: 'unit_split' }, { exDate: '2027-01-20', factor: 1.05, kind: 'stock_dividend' }] });
  expect(Object.fromEntries(asked[0]!.searchParams)).toMatchObject({ symbols: 'AAA', types: 'forward_split,reverse_split,unit_split,stock_dividend', start: '2026-11-29', end: '2027-04-28' });
});

test('no split is an answer; a list that is not whole is none', async () => {
  expect((await desk(list({})).splits.of('AAA'))?.splits).toEqual([]);
  for (const answer of [() => new Response('', { status: 403 }), () => Response.json({}), list({ forward_splits: [split(), split({ new_rate: 0 })] }), list({ forward_splits: [split({ ex_date: 'soon' })] }), list({ odd: 1 })]) expect(await desk(answer).splits.of('AAA')).toBeNull();
});
test('one share that Alpaca refuses by name has no list, and is never asked about without a name: that answer would read as "no splits"', async () => {
  const { splits, asked } = desk(() => (asked.at(-1)!.searchParams.get('symbols') === 'AAA' ? new Response('invalid symbol: AAA', { status: 400 }) : list({})()));
  expect(await splits.of('AAA')).toBeNull();
  expect(asked.map(u => u.searchParams.get('symbols'))).toEqual(['AAA']);
});
test('a second page that fails makes the list not whole', async () => {
  let n = 0;
  expect(await desk(() => (n++ ? new Response('', { status: 403 }) : list({ forward_splits: [split()] }, 'more')())).splits.of('AAA')).toBeNull();
});

test('a kept answer keeps its own time for a minute; a failure is not kept and no old list stands in for it', async () => {
  let fail = false;
  const { splits, asked, pass } = desk(() => (fail ? new Response('', { status: 403 }) : list({ forward_splits: [split()] })()));
  const first = await splits.of('AAA');
  pass(59_999);
  expect(await splits.of('AAA')).toEqual(first);
  expect(asked).toHaveLength(1);
  pass(1); fail = true;
  expect(await splits.of('AAA')).toBeNull();
  fail = false;
  expect((await splits.of('AAA'))?.readAt).toBe('2026-12-29T14:46:00.000Z');
});

test('a holding bought long ago is asked for from that day, and a short list never stands in for a long one', async () => {
  const { splits, asked } = desk(list({}));
  for (const since of [undefined, '2026-12-20', '2026-08-03', '2026-08-03']) await splits.of('AAA', since);
  expect(asked.map(u => u.searchParams.get('start'))).toEqual(['2026-11-29', '2026-08-03']);
});

test('it has a small share of the day, so the evening run always has its own calls', async () => {
  const used = (n: number, at: string): Promise<unknown> => bindings.DB.prepare(`WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < ${n}) INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT ? || x, 'alpaca', 'alpaca.corporate_actions', 'x', 200, 1, ? FROM c`).bind(at, at).run();
  await used(5000, '2026-12-28T10:00:00.000Z'); // yesterday does not count
  await used(allowances.alpaca.splits_per_day - 1, '2026-12-29T10:00:00.000Z');
  const { splits, asked, pass } = desk(list({}));
  expect(await splits.of('AAA')).not.toBeNull();
  pass(60_000);
  expect(await splits.of('AAA')).toBeNull();
  expect(asked).toHaveLength(1);
  const run = new ProviderClient(makeEnv(), { clock: { now: () => Date.parse('2026-12-29T21:15:00Z'), sleep: async () => {} }, transport: async () => list({})() });
  expect((await new AlpacaPrices(run).changes(['AAA'], '2026-12-01', '2027-01-31')).complete).toBe(true);
  expect(allowances.alpaca.splits_per_day * 5).toBeLessThanOrEqual(allowances.alpaca.per_day);
});
