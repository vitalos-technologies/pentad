// From the verdicts to a proposal as one chain: candidates, the manager, the loss check and publish, on the fake broker and
// the fake model, with the Worker dying at every point where it can (ARC-001, ENG-040, ENG-050, AGT-024, RSK-002).
import { env as bindings } from 'cloudflare:workers';
import { afterEach, expect, test, vi } from 'vitest';
import { fakeModel, fakeReply } from '../src/agents/fake-model.ts';
import { ModelFailure, type Model } from '../src/agents/model.ts';
import type { Env } from '../src/env.ts';
import type { Run } from '../src/pipeline/run.ts';
import { decidingSteps, heldAt } from '../src/run/deciding.ts';
import { turnOn } from '../src/broker/switch.ts';
import { latestLine } from '../src/pipeline/line.ts';
import { all, bench, db, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { withoutCause } from './causes.ts';
import { makeEnv, newsRead } from './helpers.ts';

const NOW = '2026-12-29T21:42:00Z', DAY = '2026-12-29';
afterEach(() => { vi.useRealTimers(); });

/** NOVA with three good checks and its prices, on a run of its own. */
async function world(): Promise<{ b: Bench; run: Run }> {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  await db.prepare('DELETE FROM bars_daily').run();
  const b = await bench(NOW), run: Run = { runId: `run-${b.account}`, accountId: b.account, londonDate: DAY, asOf: '2026-12-29T21:40:00.000Z', usSession: DAY, coinSession: '2026-12-28', universeVersion: 'v1' };
  await newsRead(db, run.runId);
  for (let k = 0; k < 7; k++) await b.insert('bars_daily', { symbol: 'NOVA', session_date: `2026-12-${29 - k}`, open: '420', high: '420', low: '420', close: '420', volume: '1', price_source: 'sip', fetched_at: '2026-12-29T21:21:00.000Z' });
  for (const [check, over] of [['fundamentals', { score: 8, text: 'Revenue is growing.' }], ['sentiment', { bullish_pct: 70, text: 'Bulls see demand.' }], ['technicals', { above_200d_pct: '12', text: '12% above the 200-day average.' }]] as const) {
    const id = `${run.runId}:NOVA:${check}`;
    if (check !== 'technicals') await b.insert('agent_calls', { id, run_id: run.runId, symbol: 'NOVA', agent: check, model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome: 'ok', created_at: NOW });
    await b.insert('verdicts', { id, run_id: run.runId, symbol: 'NOVA', check_name: check, signal: '+', label: 'Good', agent_call_id: check === 'technicals' ? null : id, created_at: NOW, ...over });
  }
  return { b, run };
}

interface Evening { results: Record<string, unknown>; tries: Record<string, number>; broken: string[]; asked: number }
/** As Cloudflare does: a finished step is remembered, one that throws is tried again, three times more at most. */
async function evening({ b, run }: { b: Bench; run: Run }, { model = fakeModel(), wrap = x => x, over = {} }: { model?: Model; wrap?: (db: D1Database) => D1Database; over?: Partial<Env> } = {}): Promise<Evening> {
  const out: Evening = { results: {}, tries: {}, broken: [], asked: 0 };
  const DB = wrap(db), env = { ...makeEnv({ DATA_SOURCE: 'recorded', ...over }), DB, RAW: bindings.RAW };
  const deps = () => ({ model: ((r => { out.asked++; return model(r); }) as Model), models: { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, clock: { now: () => 0, sleep: async () => {} } });
  for (const { name, work } of decidingSteps(env, { ...b.desk, db: DB }, deps)) {
    for (let k = 1; k <= 4; k++) {
      out.tries[name] = k;
      try {
        out.results[name] = structuredClone(await work(run, [], k));
        break;
      } catch (error) { if (k === 4) out.broken.push(`${name}: ${(error as Error).message}`); }
    }
  }
  return out;
}
/** Everything the evening decided, without the ids that differ from one account to the next. */
const decided = async ({ run }: { run: Run }): Promise<unknown> => ({
  calls: await all('SELECT symbol, action, weight_bps, reason, held, opened, note FROM calls WHERE run_id = ? ORDER BY symbol', run.runId),
  proposals: await all('SELECT symbol, side, qty, limit_price, stop_price, max_cost_cents, initial_status FROM proposals WHERE run_id = ? ORDER BY symbol', run.runId),
  refused: await all('SELECT symbol, action, reason FROM rejected_actions WHERE run_id = ? ORDER BY symbol', run.runId),
});
const NOVA_BUY = { calls: [{ symbol: 'NOVA', action: 'buy', weight_bps: 400 }], proposals: [{ symbol: 'NOVA', side: 'buy', initial_status: 'awaiting_approval' }], refused: [] };

test('three good checks become one proposal that waits for the Owner, and no order', async () => {
  const w = await world(), got = await evening(w);
  expect([got.broken, got.asked]).toEqual([[], 1]);
  expect(got.results).toMatchObject({ manager: { items: 1, whole: true }, loss_check: { whole: true }, publish: { items: 1, note: '1 waiting for approval; 0 blocked' } });
  expect(await decided(w)).toMatchObject(NOVA_BUY);
  expect([await w.b.broker.openOrders(), await all('SELECT id FROM orders WHERE account_id = ?', w.b.account)]).toEqual([[], []]);
  // JRN-002: every row of it says what made it.
  const { lost, seen } = await withoutCause(db);
  expect([lost, ['agent_calls', 'calls', 'candidates', 'equity_snapshots', 'proposals', 'publications', 'risk_reviews', 'value_lines'].filter(t => !seen.includes(t))]).toEqual([{}, []]);
});

test('candidates, manager and publish decide, so a late run leaves them out; the day\'s loss is measured all the same', async () => {
  const b = await bench();
  expect(decidingSteps(makeEnv(), b.desk, () => { throw new Error('not asked for'); }).map(s => [s.name, s.decides ?? false])).toEqual([['candidates', true], ['manager', true], ['loss_check', false], ['publish', true], ['line', false]]);
});
test('the evening ends with the account at the close and the line, once for each session', async () => {
  const w = await world();
  expect((await evening(w)).results).toMatchObject({ line: { items: 2, note: null } }); // with the close of the day before
  await evening(w);
  expect(await all("SELECT session_date AS day, value_cents AS value FROM equity_snapshots WHERE account_id = ? AND reason = 'close' ORDER BY session_date", w.b.account)).toEqual([{ day: '2026-12-28', value: 10_000_000 }, { day: DAY, value: 10_000_000 }]);
  expect((await latestLine(db, w.b.account))!.points.at(-1)).toEqual({ date: DAY, value_cents: 10_000_000, raw_cents: 10_000_000, benchmark_cents: null, cost_cents: 0 });
});

test('a close that a round has taken already stands, and the run takes no second one', async () => {
  const w = await world(), id = `close-${w.b.account}-round`;
  await w.b.insert('equity_snapshots', { id, account_id: w.b.account, taken_at: '2026-12-29T21:00:00Z', session_date: DAY, reason: 'close', value_cents: 9_999_900, cash_cents: 9_999_900, invested_cents: 0, positions_json: '[]', created_at: '2026-12-29T21:01:00Z' });
  await evening(w);
  expect(await all("SELECT id FROM equity_snapshots WHERE account_id = ? AND reason = 'close' AND session_date = ?", w.b.account, DAY)).toEqual([{ id }]);
  expect((await latestLine(db, w.b.account))!.points.at(-1)!.value_cents).toBe(9_999_900);
});

test('a run that gets there after midnight records no close', async () => {
  const w = await world();
  w.b.clock.now = '2026-12-30T00:05:00Z';
  await evening(w);
  expect(await all("SELECT session_date AS day FROM equity_snapshots WHERE account_id = ? AND reason = 'close'", w.b.account)).toEqual([{ day: '2026-12-28' }]);
});

test('without a broker there are no such steps', () => { expect(decidingSteps(makeEnv(), null, () => { throw new Error('not asked for'); })).toEqual([]); });

test('the Worker dies at every database call, before it or just after it: the evening ends the same', async () => {
  let calls = 0;
  const counted = (at: number, when: 'before' | 'after') => (real: D1Database): D1Database => new Proxy(real, {
    get(target, key) {
      if (key === 'prepare') return (sql: string) => { if (++calls === at && when === 'before') throw new Error('cut'); return target.prepare(sql); };
      if (key === 'batch') return async (s: D1PreparedStatement[]) => { const mine = ++calls === at; if (mine && when === 'before') throw new Error('cut'); const r = await target.batch(s); if (mine) throw new Error('cut'); return r; };
      const v = Reflect.get(target, key) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
  const clean = await world();
  await evening(clean, { wrap: counted(0, 'before') });
  const wanted = await decided(clean), points = calls;
  expect(wanted).toMatchObject(NOVA_BUY);
  expect(points).toBeGreaterThan(30);
  let retried = 0;
  for (const when of ['before', 'after'] as const) for (let at = 1; at <= points; at++) {
    const w = await world();
    calls = 0;
    const got = await evening(w, { wrap: counted(at, when) });
    expect([when, at, got.broken, await decided(w)]).toEqual([when, at, [], wanted]);
    expect(got.asked).toBeLessThanOrEqual(2); // once more only when the first answer was never stored
    retried += Object.values(got.tries).filter(t => t > 1).length;
  }
  expect(retried).toBeGreaterThan(30); // the cuts did hit
}, 120_000);

test.each<[string, Model]>([['the model is down', () => Promise.reject(new ModelFailure('HTTP 400'))], ['the answer is refused twice', async r => fakeReply(r, 'not JSON')]])('%s: nothing is bought, the run is not whole, and a restart is no second chance', async (_, model) => {
  const w = await world(), got = await evening(w, { model });
  expect(got.results).toMatchObject({ manager: { whole: false }, publish: { note: '0 waiting for approval; 0 blocked; no answer from the manager' } });
  const again = await evening(w); // the same run with a model that would now buy
  expect([again.asked, (await decided(w) as { proposals: unknown[] }).proposals]).toEqual([0, []]);
});

test('a wrong setting turns every buy into a refusal with its reason', async () => {
  const w = await world();
  await evening(w, { over: { AI_MODEL_MANAGER: '' } });
  expect(await decided(w)).toMatchObject({ proposals: [], refused: [{ symbol: 'NOVA', action: 'buy', reason: 'Buying is off. Settings: AI_MODEL_MANAGER is not set' }] });
});

test('a safety figure that stays unknown blocks the buy', async () => {
  const w = await world();
  // The last close can't be read all evening, so the day's loss is not known.
  const got = await evening(w, { wrap: real => new Proxy(real, { get: (target, key) => (key === 'prepare' ? (sql: string) => { if (sql.includes('FROM equity_snapshots')) throw new Error('down'); return target.prepare(sql); } : target.batch.bind(target)) }) });
  expect(got.results).toMatchObject({ loss_check: { whole: false }, publish: { note: '0 waiting for approval; 1 blocked; the account could not be read whole', whole: false } });
});

test('a value that stays unknown refuses the buy, and the calls are kept; without the positions nothing is published', async () => {
  const w = await world();
  w.b.desk.prices = { latest: async () => { throw new Error('down'); } };
  w.b.broker.positions = async () => [{ symbol: 'WHOL', assetClass: 'us_equity', qty: d('1'), price: d('10'), valueCents: 1000n }];
  const got = await evening(w);
  expect(got.results).toMatchObject({ loss_check: { whole: false }, publish: { note: '0 waiting for approval; 0 blocked; the account could not be read whole', whole: false } });
  expect(await decided(w)).toMatchObject({ calls: [{ symbol: 'NOVA', action: 'buy' }, { symbol: 'WHOL', action: 'hold' }], proposals: [], refused: [{ symbol: 'NOVA', reason: "The portfolio's value could not be worked out." }] });
  const x = await world(), { positions } = x.b.broker;
  let done = false; // the broker's list goes away once the manager was asked
  x.b.broker.positions = async () => { if (done) throw new Error('down'); return positions.call(x.b.broker); };
  expect((await evening(x, { model: r => { done = true; return fakeModel()(r); } })).broken).toEqual(['publish: the positions could not be read', 'line: down']);
  expect(await decided(x)).toEqual({ calls: [], proposals: [], refused: [] });
});

test('a broker that fails for a moment costs neither the loss check nor the proposal', async () => {
  const w = await world(), account = w.b.broker.account.bind(w.b.broker);
  let n = 0;
  w.b.broker.account = async () => { if (++n % 3 !== 0) throw new Error('down'); return account(); }; // two of three, from the manager's step on
  const got = await evening(w);
  expect(got.results).toMatchObject({ loss_check: { whole: true }, publish: { note: '1 waiting for approval; 0 blocked' } });
});

test.each(['account', 'openOrders'] as const)('the broker does not give its %s: publish waits for a later try, and buys nothing only when the last one fails too', async call => {
  const down = async (tries: number): Promise<{ got: Evening; w: Awaited<ReturnType<typeof world>> }> => {
    const w = await world(), real = w.b.broker[call].bind(w.b.broker) as () => Promise<never>;
    let asked = false, n = 0;
    w.b.broker[call] = async () => { if (asked && ++n <= 3 + tries * 3) throw new Error('down'); return real(); }; // the loss check asks three times, and each try of publish
    return { got: await evening(w, { model: r => { asked = true; return fakeModel()(r); } }), w };
  };
  const back = await down(3);
  expect([back.got.tries.publish, back.got.results.publish]).toMatchObject([4, { note: '1 waiting for approval; 0 blocked', whole: true }]);
  const gone = await down(99);
  // Without the account no close can be taken either.
  expect([gone.got.tries.publish, gone.got.broken, gone.got.results.publish]).toMatchObject([4, call === 'account' ? ['line: down'] : [], { whole: false }]);
  expect(await decided(gone.w)).toMatchObject({ calls: [{ symbol: 'NOVA', action: 'buy' }], proposals: [], refused: [{ reason: call === 'account' ? 'The cash could not be read.' : 'The open orders could not be read.' }] });
  expect(await all("SELECT ok FROM job_runs WHERE run_id = ? AND step = 'publish_waits'", gone.w.run.runId)).toEqual([{ ok: 1 }, { ok: 1 }, { ok: 1 }]);
});

test('a first try of publish that dies for another reason, and then an account that stays away: the calls are published without buys', async () => {
  const w = await world();
  const account = w.b.broker.account.bind(w.b.broker);
  let asked = false, cut = false;
  w.b.broker.account = async () => { if (asked) throw new Error('down'); return account(); };
  const got = await evening(w, {
    model: r => { asked = true; return fakeModel()(r); },
    wrap: real => new Proxy(real, { get: (target, key) => (key === 'prepare' ? (sql: string) => { if (asked && !cut && sql.includes('publications')) { cut = true; throw new Error('cut'); } return target.prepare(sql); } : target.batch.bind(target)) }),
  });
  expect([cut, got.tries.publish, got.broken]).toEqual([true, 4, ['line: down']]);
  expect(await decided(w)).toMatchObject({ calls: [{ symbol: 'NOVA', action: 'buy' }], proposals: [], refused: [{ reason: 'The cash could not be read.' }] });
});

test('an account that is not safe to trade was read: publish does not wait for it, and the gate blocks the buy', async () => {
  const w = await world(), account = w.b.broker.account.bind(w.b.broker);
  w.b.broker.account = async () => ({ ...await account(), noShorting: false });
  const got = await evening(w);
  expect([got.tries.publish, (await decided(w) as { proposals: { initial_status: string }[] }).proposals.filter(p => p.initial_status === 'awaiting_approval')]).toEqual([1, []]);
  expect(await all("SELECT id FROM job_runs WHERE run_id = ? AND step = 'publish_waits'", w.run.runId)).toEqual([]);
});

test.each<[string, (b: Bench) => Promise<unknown>, string]>([
  ['trading is stopped', b => turnOn(db, b.account, 'owner', 'x', NOW), '0 waiting for approval; 0 blocked; trading is stopped: no proposals'],
  ['a loss day is written', b => b.lossDay(DAY), '0 waiting for approval; 1 blocked'],
])('%s between what publish reads and what it writes: no proposal waits', async (_, happens, note) => {
  const w = await world(), asset = w.b.broker.asset.bind(w.b.broker);
  let once = false; // publish asks about the name after it has read the account; the calls of candidates come before the manager's answer
  w.b.broker.asset = async symbol => {
    if (!once && (await all('SELECT 1 FROM candidates WHERE run_id = ?', w.run.runId)).length) { once = true; await happens(w.b); }
    return asset(symbol);
  };
  const got = await evening(w);
  expect([once, got.results.publish]).toMatchObject([true, { note }]);
  expect((await decided(w) as { proposals: { initial_status: string }[] }).proposals.filter(p => p.initial_status === 'awaiting_approval')).toEqual([]);
});

test('an evening with nobody on the list does not speak of the manager', async () => {
  const x = await world();
  await db.prepare('DELETE FROM bars_daily').run(); // no price, so nobody is eligible
  expect((await evening(x)).results).toMatchObject({ publish: { items: 0, note: '0 waiting for approval; 0 blocked' } });
});

test('what is held goes to the research, without leftovers of nothing and kinds Pentad does not know', async () => {
  const { b } = await world();
  const p = { price: null, valueCents: null };
  b.broker.positions = async () => [{ symbol: 'NOVA', assetClass: 'us_equity', qty: d('1'), ...p }, { symbol: 'ZERO', assetClass: 'us_equity', qty: 0n, ...p }, { symbol: 'BOND', assetClass: 'other', qty: d('1'), ...p }];
  expect(await heldAt(b.desk)).toEqual([{ symbol: 'NOVA', assetClass: 'us_equity' }]);
});
