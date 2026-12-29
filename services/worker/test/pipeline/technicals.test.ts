// ENG-020 to ENG-024 on the local database.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { parseDecimal as d } from '@pentad/core/decimal';
import { closesOf } from '../../src/pipeline/bars.ts';
import { membersOf, type Run } from '../../src/pipeline/run.ts';
import { technicalsStep } from '../../src/pipeline/technicals.ts';
import { membersOfVersion } from '../../src/storage/members.ts';
import { rewrite } from '../helpers.ts';

const RUN: Run = { runId: 'run1', accountId: 'a', londonDate: '2026-12-28', asOf: '2026-12-28T21:20:00.000Z', usSession: '2026-12-28', coinSession: '2026-12-27', universeVersion: 'v1' };
let runs = 0;
/** The journal cannot be emptied, so each test writes under a run of its own. */
const fresh = (change: Partial<Run> = {}): Run => ({ ...RUN, runId: `t${++runs}`, ...change });

const member = (symbol: string, assetClass = 'us_equity', version = 'v1'): Promise<unknown> =>
  env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?, ?, ?, ?, ?, ?, 1, '0.001', '2026-01-01')")
    .bind(`${symbol}${version}`, version, symbol, symbol, assetClass, assetClass === 'crypto' ? 'crypto' : 'us').run();
/** `count` daily bars ending on `last`, from one statement: close is `first` cents plus `step` cents a day. */
const bars = (symbol: string, last: string, count: number, first: number, step: number, fetchedAt = '2026-12-28T21:16:00.000Z'): Promise<unknown> =>
  env.DB.prepare(
    `WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k + 1 < ?2)
     INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at)
     SELECT ?1, date(?3, '-' || (?2 - 1 - k) || ' days'), c, c, c, c, '1', IIF(instr(?1, '/'), 'alpaca_us', 'sip'), ?6 FROM (SELECT k, printf('%d.%02d', (?4 + k * ?5) / 100, (?4 + k * ?5) % 100) AS c FROM n)`,
  ).bind(symbol, count, last, first, step, fetchedAt).run();
const bar = (symbol: string, date: string, close: string, fetchedAt: string): Promise<unknown> =>
  env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, ?2, ?3, ?3, ?3, ?3, '1', IIF(instr(?1, '/'), 'alpaca_us', 'sip'), ?4)").bind(symbol, date, close, fetchedAt).run();
const verdicts = async (run: Run): Promise<Record<string, Record<string, unknown>>> => {
  const { results } = await env.DB.prepare('SELECT * FROM verdicts WHERE run_id = ?').bind(run.runId).all();
  return Object.fromEntries(results.map(r => [r.symbol as string, r]));
};

beforeEach(async () => { await env.DB.batch([env.DB.prepare('DELETE FROM universe_members'), env.DB.prepare('DELETE FROM bars_daily')]); });

test('each name gets one verdict with its three numbers', async () => {
  await Promise.all([member('UP'), member('DOWN'), member('NEW'), member('NONE')]);
  await Promise.all([bars('UP', '2026-12-28', 300, 10_000, 10), bars('DOWN', '2026-12-28', 300, 10_000, -10), bars('NEW', '2026-12-28', 199, 10_000, 10)]);
  const run = fresh();
  expect(await technicalsStep(env, run, [])).toEqual({ items: 4, dropped: 0, costMicroUsd: 0, note: 'no bar for this session: NONE' });
  const v = await verdicts(run);
  // The last close is $129.90. The last 200 average 110.00 to 129.90, so $119.95: 829 basis points above, for 20 weeks.
  expect(v.UP).toMatchObject({
    id: `${run.runId}:UP:technicals`, check_name: 'technicals', signal: '+', label: 'Pass', above_200d_pct: '8.29', rising_weeks: 20, avg_200d: '119.95',
    text: '8% above the 200-day average, which has risen for 20 weeks.', short_reason: '8% above a rising 200-day average',
  });
  expect(v.DOWN).toMatchObject({ signal: '-', label: 'Fail', rising_weeks: 0, short_reason: null });
  for (const symbol of ['NEW', 'NONE']) expect(v[symbol]).toMatchObject({ signal: 'none', label: 'Not enough history', above_200d_pct: null, rising_weeks: null, avg_200d: null });
});

test('running the step again writes nothing new', async () => {
  await member('UP');
  await bars('UP', '2026-12-28', 300, 10_000, 10);
  const run = fresh();
  const first = await technicalsStep(env, run, []);
  const before = await verdicts(run);
  expect(await technicalsStep(env, run, [])).toEqual(first);
  expect(await verdicts(run)).toEqual(before);
});

test('nothing dated or fetched after the run is read (CLAUDE.md section 5)', async () => {
  await member('UP');
  await bars('UP', '2026-12-28', 300, 10_000, 10);
  const clean = fresh();
  await technicalsStep(env, clean, []);
  await bar('UP', '2026-12-29', '1.00', '2026-12-28T21:16:00.000Z'); // a later session, already here
  await bar('UP', '2026-12-28', '1.00', '2026-12-28T21:20:00.001Z'); // the right session, a millisecond too late
  await bar('UP', '2026-12-10', '1.00', '2026-12-29T21:16:00.000Z'); // tomorrow's correction
  const planted = fresh();
  await technicalsStep(env, planted, []);
  const strip = (v: Record<string, unknown> | undefined) => ({ ...v, id: 0, run_id: 0, created_at: 0 });
  expect(strip((await verdicts(planted)).UP)).toEqual(strip((await verdicts(clean)).UP));
  // The correction is read once it has arrived.
  const next = await closesOf(env.DB, ['UP'], 'us_equity', '2026-12-28', '2026-12-29T21:20:00.000Z');
  expect((next.get('UP') as { closes: bigint[] }).closes.filter(c => c === 1_000_000_000n)).toHaveLength(2);
});

test('an as_of written without milliseconds reads the same rows', async () => {
  await bar('A', '2026-12-28', '5', '2026-12-28T21:20:00.000Z');
  for (const asOf of ['2026-12-28T21:20:00Z', '2026-12-28T21:20:00.000Z']) expect(await closesOf(env.DB, ['A'], 'us_equity', '2026-12-28', asOf)).toEqual(new Map([['A', { closes: [5_000_000_000n], lastSession: '2026-12-28', stale: false }]]));
});

test('a coin reads to the last completed UTC day, in weeks of seven', async () => {
  await member('BTC/USD', 'crypto');
  await bars('BTC/USD', '2026-12-28', 260, 10_000, 10); // the bar for the 28th is still running
  const run = fresh();
  expect((await technicalsStep(env, run, [])).note).toBeNull();
  // 259 closes: eight whole weeks fit behind the 200.
  expect((await verdicts(run))['BTC/USD']).toMatchObject({ signal: '+', rising_weeks: 8, avg_200d: '115.85' });
});

test('a coin\'s bar stored while its day was running is no close: without tonight\'s fetch the name is stale', async () => {
  await member('C/USD', 'crypto');
  await bars('C/USD', '2026-12-26', 250, 10_000, 0);
  const run = fresh();
  await bar('C/USD', '2026-12-27', '5000', '2026-12-27T21:16:00.000Z'); // last night's half day; tonight's fetch failed
  expect((await technicalsStep(env, run, [])).note).toBe('no bar for this session: C/USD');
  expect((await verdicts(run))['C/USD']).toMatchObject({ signal: '=', above_200d_pct: '0', avg_200d: '100' });
  // Either side of midnight.
  const seen = async (fetchedAt: string) => { await bar('C/USD', '2026-12-27', '120', fetchedAt); return (await closesOf(env.DB, ['C/USD'], 'crypto', '2026-12-27', RUN.asOf)).get('C/USD'); };
  expect(await seen('2026-12-27T23:59:59.999Z')).toMatchObject({ lastSession: '2026-12-26', stale: true });
  expect(await seen('2026-12-28T00:00:00.000Z')).toMatchObject({ lastSession: '2026-12-27', stale: false });
});

test('a share\'s bar stored before the New York close is no close, in winter and in summer', async () => {
  for (const [symbol, day, before, close] of [['W', '2026-12-28', '2026-12-28T20:59:59.999Z', '2026-12-28T21:00:00.000Z'], ['S', '2026-07-01', '2026-07-01T19:59:59.999Z', '2026-07-01T20:00:00.000Z']] as const) {
    const seen = async (): Promise<unknown> => (await closesOf(env.DB, [symbol], 'us_equity', day, RUN.asOf)).get(symbol);
    await bar(symbol, new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10), '100', '2026-12-28T21:16:00.000Z');
    await bar(symbol, day, '5000', before);
    expect(await seen()).toMatchObject({ closes: [d('100')], stale: true });
    await bar(symbol, day, '120', close);
    expect(await seen()).toMatchObject({ closes: [d('100'), d('120')], stale: false });
  }
});

test('a stale name is reported; on a day the US market is closed, a share is not', async () => {
  await Promise.all([member('OLD'), member('ETH/USD', 'crypto')]);
  await Promise.all([bars('OLD', '2026-12-24', 250, 10_000, 10), bars('ETH/USD', '2026-12-26', 250, 10_000, 10)]);
  expect((await technicalsStep(env, fresh(), [])).note).toBe('no bar for this session: OLD, ETH/USD');
  expect((await technicalsStep(env, fresh({ usSession: null }), [])).note).toBe('no bar for this session: ETH/USD');
});

test('one unreadable price costs that name its verdict and no other', async () => {
  await Promise.all([member('BAD'), member('ZERO'), member('UP')]);
  await Promise.all(['BAD', 'ZERO', 'UP'].map(s => bars(s, '2026-12-27', 250, 10_000, 10)));
  await bar('BAD', '2026-12-28', 'n/a', '2026-12-28T21:16:00.000Z');
  await bar('ZERO', '2026-12-28', '0', '2026-12-28T21:16:00.000Z');
  await bar('UP', '2026-12-28', '125', '2026-12-28T21:16:00.000Z');
  const run = fresh();
  const result = await technicalsStep(env, run, []);
  expect([result.items, result.dropped]).toEqual([3, 2]);
  expect(result.note).toMatch(/^BAD: not a decimal.*; ZERO: close is not above zero/);
  const v = await verdicts(run);
  expect([v.BAD!.signal, v.BAD!.label, v.ZERO!.signal, v.UP!.signal]).toEqual(['none', 'No verdict', 'none', '+']);
});

test('the universe of the run\'s own version, and a held name that has left it', async () => {
  for (const [symbol, version] of [['LEFT', 'v0'], ['IN', 'v0'], ['IN', 'v1'], ['LASTDAY', 'v1'], ['LATER', 'v2'], ['IN', 'v2']] as const) await member(symbol, 'us_equity', version);
  const names = async (held: string[]) => (await membersOf(env.DB, RUN, held)).members.map(m => m.symbol);
  expect(await names([])).toEqual(['IN', 'LASTDAY']);
  expect(await names(['LEFT', 'IN'])).toEqual(['IN', 'LASTDAY', 'LEFT']);
  expect(await names(['LATER'])).toEqual(['IN', 'LASTDAY']); // a second build on the same day changes nothing for this run
  await expect(membersOf(env.DB, { ...RUN, universeVersion: 'none' }, ['IN'])).rejects.toThrow('there is no universe none');
  // Bought in the broker's own app: noted and not researched, and the run goes on (BRK-032).
  expect(await names(['GHOST'])).toEqual(['IN', 'LASTDAY']);
  await Promise.all([bars('IN', '2026-12-28', 250, 10_000, 10), bars('LASTDAY', '2026-12-28', 250, 10_000, 10)]);
  const run = fresh();
  expect(await technicalsStep(env, run, ['GHOST'])).toEqual({ items: 2, dropped: 0, costMicroUsd: 0, note: 'held but never in the universe, so not researched: GHOST' });
  expect(Object.keys(await verdicts(run)).sort()).toEqual(['IN', 'LASTDAY']);
});

test('a name is read as it was in that version, once, whatever was built later', async () => {
  const add = (id: string, symbol: string, version: string, cap: number | null, step: string) =>
    env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, market_cap_usd, rank, qty_step, price_step, valid_from) VALUES (?1, ?3, ?2, ?2 || ' ' || ?3, 'crypto', 'crypto', ?4, 1, ?5, '0.01', '2026-03-01')").bind(id, symbol, version, cap, step).run();
  // Every version on one day, and v2 put back after v3: its first rows are what a run on it read.
  await add('10', 'X', 'v0', 50, '9'); await add('9', 'X', 'v1', 100, '1'); await add('8', 'Y', 'v1', null, '5'); await add('7', 'Z', 'v2', 1, '1'); await add('6', 'X', 'v3', 300, '0.1'); await add('5', 'Z', 'v2', 2, '1');
  const of = async (version: string, named: string[] = []) => (await membersOfVersion(env.DB, version, named)).map(m => [m.name, m.marketCapUsd, m.qtyStep, m.priceStep]);
  const x1 = ['X v1', 100, '1', '0.01'], x3 = ['X v3', 300, '0.1', '0.01'], y1 = ['Y v1', null, '5', '0.01'], z2 = ['Z v2', 1, '1', '0.01'];
  expect(await of('v1')).toEqual([x1, y1]);
  expect(await of('v2')).toEqual([z2]);
  expect(await of('v2', ['X', 'Y', 'GHOST'])).toEqual([x1, y1, z2]); // the last row each had before it
  expect(await of('v3', ['X', 'Y'])).toEqual([x3, y1]);
  await rewrite(env.DB, 'universe_members', "UPDATE universe_members SET name_source = 'finnhub' WHERE id = '6'");
  expect((await membersOfVersion(env.DB, 'v3', ['Y'])).map(m => m.nameSource)).toEqual(['finnhub', null]);
});

test('more names than one query takes', async () => {
  const names = Array.from({ length: 60 }, (_, k) => `N${String(k).padStart(2, '0')}`);
  await env.DB.batch(names.map((n, k) => env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, '2026-12-28', ?2, ?2, ?2, ?2, '1', IIF(instr(?1, '/'), 'alpaca_us', 'sip'), '2026-12-28T21:16:00.000Z')").bind(n, String(k + 1))));
  const got = await closesOf(env.DB, names, 'us_equity', '2026-12-28', RUN.asOf);
  expect([...got].map(([n, c]) => [n, (c as { closes: bigint[] }).closes[0]])).toEqual(names.map((n, k) => [n, BigInt(k + 1) * 1_000_000_000n]));
});
