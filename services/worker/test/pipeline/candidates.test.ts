// ENG-040 to ENG-043 on the local database.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Broker, BrokerOrder, BrokerPosition } from '../../src/broker/broker.ts';
import { candidatesStep } from '../../src/pipeline/candidates.ts';
import type { Run } from '../../src/pipeline/run.ts';

let runs = 0;
const fresh = (change: Partial<Run> = {}): Run => ({ runId: `c${++runs}`, accountId: 'a', londonDate: '2026-12-28', asOf: '2026-12-28T21:20:00.000Z', usSession: '2026-12-28', coinSession: '2026-12-27', universeVersion: 'v1', ...change });

/** A name in the universe with six closes at $100 and then one at `last`. */
const name = async (symbol: string, given: { assetClass?: 'us_equity' | 'crypto'; last?: number; session?: string } = {}): Promise<void> => {
  const { assetClass = 'us_equity', last = 100, session = assetClass === 'crypto' ? '2026-12-27' : '2026-12-28' } = given;
  await env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, ?2, ?3, 1, '0.001', '2026-01-01')")
    .bind(symbol, assetClass, assetClass === 'crypto' ? 'crypto' : 'us').run();
  await env.DB.batch(Array.from({ length: 7 }, (_, k) => env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, date(?2, '-' || ?3 || ' days'), ?4, ?4, ?4, ?4, '1', 'sip', '2026-12-28T21:16:00.000Z')")
    .bind(symbol, session, k, String(k === 0 ? last : 100))));
};
const verdicts = async (run: Run, symbol: string, signals: string, { score = 7, bullish = 62, above = '12' } = {}): Promise<void> => {
  const add = (check: string, signal: string, s: number | null, b: number | null, a: string | null): D1PreparedStatement =>
    env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, score, bullish_pct, above_200d_pct, created_at) VALUES (?, ?, ?, ?, ?, 'x', ?, ?, ?, 't')").bind(`${run.runId}:${symbol}:${check}`, run.runId, symbol, check, signal, s, b, a);
  const [f, s, t] = signals.split(' ') as [string, string, string];
  await env.DB.batch([add('fundamentals', f, score, null, null), add('sentiment', s, null, bullish, null), add('technicals', t, null, null, above)]);
};
type Part = Pick<Broker, 'positions' | 'openOrders' | 'asset'>;
const broker = ({ held = [] as string[], orders = [] as Partial<BrokerOrder>[], refuses = [] as string[] } = {}): Part & { asset: ReturnType<typeof vi.fn> } => ({
  positions: async () => held.map(symbol => ({ symbol, qty: 1_000_000_000n }) as BrokerPosition),
  openOrders: async () => orders as BrokerOrder[],
  asset: vi.fn(async (symbol: string) => (symbol === 'GONE' ? null : { symbol, tradable: !refuses.includes(symbol) })),
}) as never;
const rows = async (run: Run): Promise<Record<string, { agree: number; eligible: number; ineligible_reason: string | null; score: number; shortlisted: number }>> =>
  Object.fromEntries((await env.DB.prepare('SELECT * FROM candidates WHERE run_id = ?').bind(run.runId).all()).results.map(r => [r.symbol, r])) as never;

beforeEach(async () => { await env.DB.batch(['universe_members', 'bars_daily', 'watchlist_items'].map(t => env.DB.prepare(`DELETE FROM ${t}`))); });

test('every member gets a row; only what may be bought is eligible', async () => {
  const run = fresh();
  for (const s of ['GOOD', 'WEAK', 'MINUS', 'MUTE', 'HELD', 'WAITS', 'STOPPED', 'OLD']) await name(s, s === 'OLD' ? { session: '2026-12-24' } : {});
  await name('FAST', { last: 115.01 }); await name('EDGE', { last: 115 }); await name('BTC/USD', { assetClass: 'crypto', last: 125 });
  for (const s of ['GOOD', 'HELD', 'WAITS', 'STOPPED', 'OLD', 'FAST', 'EDGE', 'BTC/USD']) await verdicts(run, s, '+ + +');
  await verdicts(run, 'WEAK', '= = +'); await verdicts(run, 'MINUS', '+ + -');
  const b = broker({ held: ['HELD'], orders: [{ symbol: 'WAITS', side: 'buy', type: 'limit' }, { symbol: 'STOPPED', side: 'sell', type: 'stop' }] });
  expect(await candidatesStep(env, run, b)).toEqual({ items: 11, dropped: 0, costMicroUsd: 0, note: '4 eligible to buy, 5 shown to the manager' });
  const r = await rows(run);
  expect(Object.fromEntries(Object.entries(r).map(([s, x]) => [s, x.ineligible_reason]))).toEqual({
    GOOD: null, EDGE: null, STOPPED: null, 'BTC/USD': null,
    WEAK: 'Too few checks agree', MINUS: 'A check is negative', MUTE: 'Not enough history', HELD: 'Already held', WAITS: 'An order is already open', OLD: 'No fresh price', FAST: 'Rose too fast: waiting',
  });
  expect(r.GOOD).toMatchObject({ agree: 3, eligible: 1, score: 325_800, shortlisted: 1 }); // 300 + 21 + 2.4 + 2.4
  expect(r.HELD).toMatchObject({ eligible: 0, shortlisted: 1 });
  expect(r.WEAK).toMatchObject({ eligible: 0, shortlisted: 0 });
});

test('a dropped research verdict keeps a name out', async () => {
  const run = fresh();
  await name('A');
  await verdicts(run, 'A', '+ none +');
  await candidatesStep(env, run, broker());
  expect((await rows(run)).A).toMatchObject({ agree: 2, eligible: 0, ineligible_reason: 'No verdict' });
});

test('a coin known only by last night\'s half day cannot be bought', async () => {
  const run = fresh();
  await name('C/USD', { assetClass: 'crypto' }); await verdicts(run, 'C/USD', '+ + +');
  await env.DB.prepare("UPDATE bars_daily SET close = '5000', fetched_at = '2026-12-27T21:16:00.000Z' WHERE symbol = 'C/USD' AND session_date = '2026-12-27'").run();
  await candidatesStep(env, run, broker());
  expect((await rows(run))['C/USD']).toMatchObject({ eligible: 0, ineligible_reason: 'No fresh price' });
});

test('a verdict carried forward keeps a name out; one reused because nothing changed does not', async () => {
  const run = fresh();
  for (const [symbol, reason] of [['CARRIED', 'carried forward: the budget is used up'], ['REUSED', null]] as const) {
    await name(symbol);
    const id = `${run.runId}${symbol}`;
    await env.DB.prepare("INSERT INTO agent_calls (id, run_id, symbol, agent, model, prompt_version, sheet_hash, outcome, reject_reason, created_at) VALUES (?, ?, ?, 'sentiment', 'm', '1', 'h', 'reused', ?, 't')").bind(id, run.runId, symbol, reason).run();
    await env.DB.batch(['fundamentals', 'sentiment', 'technicals'].map(check => env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, agent_call_id, created_at) VALUES (?, ?, ?, ?, '+', 'x', ?, 't')")
      .bind(`${id}${check}`, run.runId, symbol, check, check === 'sentiment' ? id : null)));
  }
  await candidatesStep(env, run, broker());
  const r = await rows(run);
  expect([r.CARRIED!.ineligible_reason, r.CARRIED!.agree, r.REUSED!.ineligible_reason]).toEqual(['A check is from an earlier day', 3, null]);
});

test('pinned names are always shown; the top twelve and no more', async () => {
  const run = fresh();
  const names = Array.from({ length: 15 }, (_, k) => `N${String(k).padStart(2, '0')}`);
  for (const [k, s] of names.entries()) { await name(s); await verdicts(run, s, '+ + +', { above: String(20 - k) }); }
  await name('PIN');
  await env.DB.batch([env.DB.prepare("INSERT INTO watchlist_items VALUES ('a', 1, 'PIN', 't')"), env.DB.prepare("INSERT INTO watchlist_items VALUES ('someone-else', 1, 'N14', 't')")]);
  const b = broker({ refuses: ['N03', 'N12'] });
  await candidatesStep(env, run, b);
  const r = await rows(run);
  expect(Object.keys(r).filter(s => r[s]!.shortlisted).sort()).toEqual([...names.filter(s => !['N03', 'N12'].includes(s)).slice(0, 12), 'PIN'].sort());
  expect(r.N03).toMatchObject({ eligible: 0, ineligible_reason: 'Not tradable at the broker' });
  expect(b.asset.mock.calls.map(c => c[0] as string).sort()).toEqual(names.slice(0, 14)); // each once, and only those in line
});

test('any position is a holding, however small', async () => {
  const run = fresh();
  await name('DUST'); await verdicts(run, 'DUST', '+ + +');
  await candidatesStep(env, run, { ...broker(), positions: async () => [{ symbol: 'DUST', assetClass: 'us_equity', qty: 1n, price: 1n, valueCents: 0n }] });
  expect((await rows(run)).DUST).toMatchObject({ eligible: 0, ineligible_reason: 'Already held' });
});

test('a name the broker does not know is not bought', async () => {
  const run = fresh();
  await name('GONE'); await verdicts(run, 'GONE', '+ + +');
  await candidatesStep(env, run, broker());
  expect((await rows(run)).GONE).toMatchObject({ eligible: 0, ineligible_reason: 'Not tradable at the broker' });
});

test('on a day the US market is closed, coins only', async () => {
  const run = fresh({ usSession: null });
  await name('A'); await name('BTC/USD', { assetClass: 'crypto' });
  await verdicts(run, 'A', '+ + +'); await verdicts(run, 'BTC/USD', '+ + +');
  await candidatesStep(env, run, broker());
  const r = await rows(run);
  expect([r.A!.eligible, r['BTC/USD']!.eligible]).toEqual([0, 1]);
});

test('a second try changes nothing, even when positions and pins have moved on', async () => {
  const run = fresh();
  for (const s of ['A', 'B']) { await name(s); await verdicts(run, s, '+ + +'); }
  const first = await candidatesStep(env, run, broker());
  const before = await rows(run);
  expect(await candidatesStep(env, run, broker({ held: ['A'] }))).toEqual(first);
  expect(await rows(run)).toEqual(before);
});

test('a broker that does not answer stores nothing, so the step can run again', async () => {
  const run = fresh();
  await name('A'); await verdicts(run, 'A', '+ + +');
  const b = { ...broker(), asset: async () => { throw new Error('no answer'); } };
  await expect(candidatesStep(env, run, b)).rejects.toThrow('no answer');
  expect(await rows(run)).toEqual({});
  expect((await candidatesStep(env, run, broker())).items).toBe(1);
});
