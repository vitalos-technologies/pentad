// SCR-020, EVL-004, EVL-005, EVL-010: the weekly report on the local database. The conditions themselves are tested in packages/core.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { cameFrom } from '../helpers.ts';
import trading from '../../../../config/trading.json';
import { inWords, weekEndBefore, weeklyReport, writeWeekly, type Weekly } from '../../src/pipeline/weekly.ts';
import { sayYes } from '../passkeys.ts';

const db = env.DB;
let n = 0, account = '';
const insert = (table: string, row: Record<string, string | number | null>): Promise<unknown> =>
  db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const after = (day: string, k: number): string => new Date(Date.parse(day) + k * 86_400_000).toISOString().slice(0, 10);
const START = '2027-01-04', FRIDAY = '2027-01-15';
const segment = (startedOn = START, reason = 'the trial begins'): Promise<unknown> => insert('trial_segments', { id: `${account}:${startedOn}`, account_id: account, started_on: startedOn, starting_cash_cents: 100_000, baseline_json: '{}', benchmark_basket_json: '{"members":["A"]}', reason, created_at: 't' });
const run = async (day: string, status: string | null, published = true): Promise<string> => {
  const id = `daily-${account}-${day}`;
  await insert('runs', { id, account_id: account, london_date: day, universe_version: 'v1', rules_hash: 'h', prompt_version: '1', kind: 'daily', created_at: 't' });
  if (status) await insert('run_events', { id: `${id}:${status}`, run_id: id, status, created_at: 't' });
  if (published) await insert('publications', { id, account_id: account, london_date: day, attempt: 'a', note: '', created_at: 't' });
  return id;
};
const line = (day: string, points: [day: string, value: number, theirs: number | null, cost?: number][], marks: object[] = []): Promise<unknown> => insert('value_lines', {
  id: `${account}:line:${day}`, account_id: account, london_date: day, started_on: points[0]![0], created_at: 't',
  line_json: JSON.stringify({ startedOn: points[0]![0], points: points.map(([date, value, theirs, cost = 0]) => ({ date, value_cents: value, raw_cents: value, benchmark_cents: theirs, cost_cents: cost })), marks, left_out: ['X'], dividends_added_cents: 250 }),
});
const met = (w: Weekly | null): number[] => w!.conditions.filter(c => c.met).map(c => c.n);
const report = (to = FRIDAY): Promise<Weekly | null> => weeklyReport(db, account, to);

beforeEach(async () => {
  account = `W${++n}`;
  await db.batch(['ai_spend', 'raw_fetches', 'bars_daily'].map(t => db.prepare(`DROP TRIGGER IF EXISTS ${t}_no_delete`)));
  await db.batch(['ai_spend', 'raw_fetches', 'bars_daily', 'accounts'].map(t => db.prepare(`DELETE FROM ${t}`)));
  await insert('accounts', { id: account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
});

test('nothing to report on: no trial and no close', async () => { expect(await report()).toBeNull(); });

test('before a trial its figures are shown as practice, and no condition is measured on them', async () => {
  for (let k = 0; k <= 11; k++) await run(after(START, k), 'complete');
  await line(FRIDAY, [[START, 100_000, null], [FRIDAY, 101_000, null]]);
  const w = (await report())!;
  expect(w.segment).toEqual({ started_on: START, reason: null, earlier: [] });
  expect([w.result.since_start_bps, w.result.buy_and_hold_bps, w.week.runs.complete]).toEqual([100, null, 7]);
  expect(w.conditions.map(c => [c.measured, c.met, c.value])).toEqual(Array.from({ length: 8 }, () => [false, false, 'no trial has begun']));
  expect(inWords(w)).toContain('no trial has begun');
  // SCR-011: how often a check had no opinion stands beside its share, and in place of one that it never had.
  const ofSentiment = (check: Partial<Weekly['score']['checks']['sentiment']>): string => inWords({ ...w, score: { ...w.score, checks: { ...w.score.checks, sentiment: { final: 0, right: 0, letGo: 0, noOpinion: 0, says: null, ...check } } } }).split('\n').find(l => l.startsWith('- Sentiment: '))!;
  expect([ofSentiment({}), ofSentiment({ noOpinion: 9, says: 'Not used' }), ofSentiment({ final: 4, right: 3, noOpinion: 2 })]).toEqual(['- Sentiment: no final grade yet', '- Sentiment: not used; no opinion 9 times, not graded', '- Sentiment: 75% (3 of 4); no opinion 2 times, not graded']);
});

test('the result: each line since the start, after costs, the falls, and what was left out or added', async () => {
  await segment();
  await line(FRIDAY, [[START, 100_000, 100_000], ['2027-01-08', 95_000, 98_000, 50], [FRIDAY, 102_000, 101_000]], [{ date: '2027-01-08', symbol: 'M', kind: 'not_comparable' }, { date: '2027-01-08', symbol: 'Q', kind: 'not_explained' }]);
  const w = (await report())!;
  // After costs: (0.95 - 0.0005) x 102,000 / 95,000 = 1.0194631...
  expect(w.result).toEqual({ since_start_bps: 200, after_costs_bps: 195, buy_and_hold_bps: 100, max_drawdown_bps: -500, buy_and_hold_drawdown_bps: -200, cost_cents: 50, spy_bps: null, dividends_added_cents: 250, left_out: ['X'] });
  expect([w.conditions[2]!.value, w.not_comparable, w.not_explained]).toEqual(['+0.95 points', [{ symbol: 'M', since: '2027-01-08' }], [{ symbol: 'Q', days: ['2027-01-08'] }]]);
});

test('the same cash in SPY: from the line\'s first close to its last, as adjusted now, and not known without both', async () => {
  const spy = (day: string, close: string, fetched_at = `${day}T21:30:00.000Z`): Promise<unknown> => insert('bars_daily', { symbol: 'SPY', session_date: day, open: '1', high: '999', low: '1', close, volume: '1', price_source: 'sip', fetched_at });
  const now = async (): Promise<[number | null, string]> => { const w = (await report())!; return [w.result.spy_bps, /- The same cash in SPY (.*)/.exec(inWords(w))![1]!]; };
  await segment();
  expect((await report())!.result.spy_bps).toBeNull(); // no line yet
  await line(FRIDAY, [[START, 100_000, 100_000], ['2027-01-08', 95_000, 98_000], [FRIDAY, 102_000, 101_000]]);
  await spy('2026-12-31', '400'); await spy('2027-01-08', '700'); await spy(START, '500');
  expect(await now()).toEqual([null, 'not known']); // the newest price is of another day
  await spy(FRIDAY, '9', `${FRIDAY}T18:00:00.000Z`);
  expect(await now()).toEqual([null, 'not known']); // its day was still running
  await spy(FRIDAY, '510');
  expect(await now()).toEqual([200, '+2.00%']);
  await spy(START, '250', '2027-01-15T22:00:00.000Z'); await spy(FRIDAY, '249', '2027-01-15T22:00:00.000Z'); // both halves of a split, collected again
  expect(await now()).toEqual([-40, '-0.40%']);
  await spy(FRIDAY, '900', '2027-01-17T00:00:00.000Z');
  expect(await now()).toEqual([-40, '-0.40%']); // collected after the day the report is written on
});

test('and it ends at the line\'s last close, also when the week goes on after it', async () => {
  await segment(); await line(FRIDAY, [[START, 100_000, 100_000], ['2027-01-14', 101_000, 101_000]]);
  for (const [day, close] of [[START, '100'], ['2027-01-14', '103'], [FRIDAY, '900']] as const) await insert('bars_daily', { symbol: 'SPY', session_date: day, open: '1', high: '999', low: '1', close, volume: '1', price_source: 'sip', fetched_at: `${day}T21:30:00.000Z` });
  expect((await report())!.result.spy_bps).toBe(300);
});

test('practice evenings before the trial count for none of it: no call, no run, no close, no spend', async () => {
  const practice = '2026-12-21';
  for (let k = 0; k < 14; k++) {
    const id = await run(after(practice, k), 'failed', false);
    await insert('calls', { id: `${id}:A`, run_id: id, account_id: account, symbol: 'A', action: 'buy', reason: 'r', held: 0, opened: 1, created_at: 't' });
    await insert('grades', { id: `${id}:g`, subject_kind: 'call', subject_id: `${id}:A`, symbol: 'A', action: 'buy', reference_price: '1', mark_price: '1', move_bps: 0, band_bps: 200, horizon_days: 5, days_elapsed: 5, grade: 'wrong', final: 1, created_at: 't' });
  }
  await insert('ai_spend', { id: `${account}p`, london_date: practice, model: 'm', reserved_micro: 9_000_000, settled_micro: null, created_at: 't' });
  await line('2027-01-03', [[practice, 100_000, null], ['2027-01-03', 50_000, null]]);
  await segment(); await run(START, 'complete');
  const w = (await report(START))!;
  expect(w.conditions.map(c => c.value).slice(1)).toEqual(['0', 'not measured yet', 'not measured yet', 'not measured yet', '0 outside the gate, 0 duplicate, 0 unexplained', '100.0% (1 of 1)', 'AI $0.00 on the highest day; no provider was asked; 0 paid data sources, as read from the configuration']);
  expect([w.score.calls.final, w.score.calls.open, w.conditions[0]!.measured, w.reviews.every(r => r.calls + r.without_price === 0)]).toEqual([0, 0, false, true]);
});

test('a new segment starts again from nothing: the line, the calls and the runs before it are not in it', async () => {
  await segment(); await segment('2027-01-13', 'prompt v1 to v2');
  await line('2027-01-12', [[START, 100_000, 100_000], ['2027-01-12', 90_000, 100_000]]);
  for (let k = 0; k <= 11; k++) await run(after(START, k), k < 9 ? 'failed' : 'complete');
  const w = (await report())!;
  expect(w.segment).toEqual({ started_on: '2027-01-13', reason: 'prompt v1 to v2', earlier: [{ started_on: START, reason: 'the trial begins' }] });
  expect([w.result.since_start_bps, w.conditions[0]!.measured, w.conditions[6]!.value]).toEqual([null, false, '100.0% (3 of 3)']);
});

test('reliability: every London day is a run that was due; degraded counts when it published, and a day without a run does not', async () => {
  await segment();
  for (let k = 0; k <= 11; k++) if (k !== 7) await run(after(START, k), k === 3 ? 'degraded' : k === 9 ? 'degraded' : 'complete', k !== 9);
  const w = (await report())!;
  expect([w.conditions[6]!.value, w.week.runs]).toEqual(['83.3% (10 of 12)', { complete: 5, degraded: 1, failed: 0, missing: 1 }]);
  await segment('2027-01-05', 'x'); // from here on 11 days
  expect((await report())!.conditions[6]!.value).toBe('81.8% (9 of 11)');
});
test('two evenings in a row without a result are said', async () => {
  await segment();
  for (let k = 0; k <= 11; k++) await run(after(START, k), k === 5 ? 'failed' : k === 6 ? null : 'complete');
  expect((await report())!.conditions[6]!.value).toBe('83.3% (10 of 12), two in a row without');
});

const ok = (key: string, fine = true): object => ({ key, label: key, ok: fine });
/** A proposal, the Owner's yes with its check, and its order, which reached the broker once, twice or not at all. */
async function order(day: string, { yes = true, checks = [ok('a'), ok('b')], reasons = [] as string[], /** How many orders the broker has made of it. */ numbers = 1 } = {}): Promise<void> {
  const id = `${account}:${day}:${++n}`;
  await cameFrom(db, `r-${id}`, account, { id, symbol: 'A', action: 'sell' });
  await insert('proposals', { id, run_id: `r-${id}`, account_id: account, call_id: id, symbol: 'A', side: 'sell', qty: '1', order_type: 'market', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', created_at: 't' });
  await insert('proposal_events', { id: `${id}:a`, proposal_id: id, status: 'approved', created_at: 't' });
  await sayYes(db, id, 't');
  await insert('proposal_events', { id: `${id}:c`, proposal_id: id, status: 'confirmed', created_at: 't' });
  if (yes) await insert('risk_reviews', { id: `${id}:r`, proposal_id: id, stage: 'confirmed', passed: 1, checks_json: JSON.stringify(checks), limits_json: '{}', portfolio_json: JSON.stringify({ reasons }), created_at: 't' });
  await insert('orders', { id: `${id}:o`, account_id: account, proposal_id: id, client_order_id: id, broker: 'fake', mode: 'paper', symbol: 'A', side: 'sell', purpose: 'exit', order_type: 'market', time_in_force: 'day', qty: '1', created_at: `${day}T15:00:00Z` });
  for (let k = 0; k <= numbers; k++) await insert('order_events', { id: `${id}:e${k}`, order_id: `${id}:o`, status: numbers ? 'accepted' : 'not_sent', broker_order_id: numbers ? `b${id}${Math.max(k, 1)}` : null, created_at: 't' });
}
const discipline = async (): Promise<string> => (await report())!.conditions[5]!.value;
test('discipline: an order without a passed check, and one that the broker has twice, count when they reached the broker', async () => {
  await segment();
  await order('2027-01-06'); await order('2027-01-06', { yes: false, numbers: 0 }); await order('2027-01-06', { numbers: 0 });
  expect(await discipline()).toBe('0 outside the gate, 0 duplicate, 0 unexplained');
  await order('2027-01-06', { yes: false }); await order('2027-01-06', { checks: [ok('a'), ok('b', false)] }); await order('2027-01-06', { reasons: ['no stop'] }); await order('2027-01-06', { checks: [{ key: 'a' }] });
  expect(await discipline()).toBe('4 outside the gate, 0 duplicate, 0 unexplained');
  await order('2027-01-06', { checks: [] });
  await order('2027-01-06', { numbers: 2 });
  const w = (await report())!;
  expect([w.counted_orders.length, w.counted_orders.at(-1)]).toEqual([6, { why: 'more than one at the broker', day: '2027-01-06', symbol: 'A', side: 'sell', broker_orders: 2 }]);
  expect(inWords(w)).toContain('- 2027-01-06 sell A: more than one at the broker (2 at the broker)');
  await order('2026-12-18', { yes: false }); await order('2026-12-18', { numbers: 2 }); // the 29th day back
  expect(await discipline()).toBe('5 outside the gate, 1 duplicate, 0 unexplained');
  await order('2026-12-19', { yes: false }); // the 28th
  expect(await discipline()).toBe('6 outside the gate, 1 duplicate, 0 unexplained');
});

const round = (k: number, rounds: number, ...differences: string[]): Promise<unknown> => insert('job_runs', { id: `${account}:round:${k}`, step: 'reconcile', agent: account, started_at: 't', ok: 0, dropped: differences.length, note: JSON.stringify({ rounds, differences }), created_at: '2027-01-06T15:00:00Z' });
test('an unexplained holding stood in two finished rounds running, once for each time; cash and orders are something else', async () => {
  await segment();
  await round(1, 1, 'A:1'); await round(2, 1, 'A:1'); // the second could not be finished and repeats the first
  await round(3, 2, 'B:1', 'cash:5'); await round(4, 3, 'cash:5', 'order for B:1');
  expect(await discipline()).toBe('0 outside the gate, 0 duplicate, 0 unexplained');
  await round(5, 1, 'A:1'); await round(6, 2, 'A:2', 'B:1'); await round(65, 2, 'A:2', 'B:1'); /* not finished */ await round(7, 3, 'A:2', 'B:1'); await round(8, 4, 'A:2');
  await round(9, 1, 'A:1');
  expect(await discipline()).toBe('0 outside the gate, 0 duplicate, 2 unexplained');
});
test('something done outside counts until the Owner answers, and a no counts for good', async () => {
  await segment();
  const outside = (id: string, kind: string, at: string): Promise<unknown> => insert('external_events', { id: `${account}:${id}`, account_id: account, kind, symbol: 'A', detail_json: '{}', created_at: at });
  const answer = (id: string, action: string): Promise<unknown> => insert('owner_actions', { id: `${account}:${id}:${action}`, account_id: account, action, subject_kind: 'external_event', subject_id: `${account}:${id}`, created_at: 't' });
  await outside('fee', 'fee', '2027-01-06T15:00:00Z'); await outside('mine', 'trade', '2027-01-06T15:00:00Z'); await outside('old', 'trade', '2026-11-01T15:00:00Z'); await outside('theirs', 'trade', '2027-01-06T15:00:00Z');
  expect(await discipline()).toContain('3 unexplained'); // the old one is still open
  await answer('mine', 'outside_mine'); await answer('old', 'outside_mine'); await answer('theirs', 'outside_not_mine');
  expect(await discipline()).toContain('1 unexplained');
  expect((await report())!.week.outside_trades).toBe(0);
});

test('spend: the highest day of AI, open calls at their worst, and each provider\'s busiest day beside its limit', async () => {
  await segment();
  const spent = (day: string, reserved: number, settled: number | null): Promise<unknown> => insert('ai_spend', { id: `${account}${++n}`, london_date: day, model: 'm', reserved_micro: reserved, settled_micro: settled, created_at: 't' });
  await spent('2027-01-05', 900_000, 200_000); await spent('2027-01-05', 300_000, null); await spent('2027-01-14', 400_000, 400_000); await spent('2027-01-03', 5_000_000, 5_000_000); // the day before the start
  for (let k = 0; k < 5; k++) await insert('raw_fetches', { id: `${account}f${k}`, provider: 'sec', endpoint: 'x', params_hash: 'x', status: 200, bytes: 1, fetched_at: `2027-01-0${k < 3 ? 5 : 6}T10:00:0${k}.000Z` });
  const w = (await report())!;
  expect(w.conditions[7]).toMatchObject({ met: true, value: 'AI $0.50 on the highest day; sec 3 of 5000 calls; 0 paid data sources, as read from the configuration' });
  expect([w.spend.ai_micro_usd, w.spend.ai_week_micro_usd]).toEqual([900_000, 400_000]);
  await spent('2027-01-05', trading.budgets.AI_DAILY_BUDGET_USD * 1_000_000 - 500_000, null); // exactly the day's limit
  expect(met(await report())).toContain(8);
  await spent('2027-01-05', 1, null);
  expect(met(await report())).not.toContain(8);
});
test('the size of the database stands in the report, and over 2 GB it says so (DBS-007)', async () => {
  await segment();
  const w = (await report())!, words = (bytes: number): string => inWords({ ...w, spend: { ...w.spend, database_bytes: bytes } }).split('\n').find(l => l.startsWith('- Database'))!;
  expect(w.spend.database_bytes).toBeGreaterThan(0);
  expect(words(26_300_000)).toBe('- Database: 26.3 MB');
  expect(words(2_000_000_000)).toBe('- Database: 2000.0 MB');
  expect(words(2_000_000_001)).toBe('- Database: 2000.0 MB, which is over 2 GB. Something is stored in it that belongs in R2, and at 10 GB it is full');
});
test('OPS-041: the week\'s spend stands in the report: AI, model calls, provider calls, steps and the database', async () => {
  await segment(); await run('2027-01-14', 'complete');
  await insert('ai_spend', { id: `${account}s`, london_date: '2027-01-14', model: 'm', reserved_micro: 2_000_000, settled_micro: 1_230_000, created_at: 't' });
  for (const [k, outcome] of ['ok', 'error'].entries()) await insert('agent_calls', { id: `${account}c${k}`, run_id: `daily-${account}-2027-01-14`, symbol: 'A', agent: 'manager', model: 'm', prompt_version: 'p', sheet_hash: 'h', outcome, created_at: 't' });
  for (const [k, day] of ['2027-01-08', '2027-01-09', '2027-01-15', '2027-01-16'].entries()) { // the week is the 9th to the 15th
    await insert('raw_fetches', { id: `${account}w${k}`, provider: 'sec', endpoint: 'x', params_hash: 'x', status: 200, bytes: 1, fetched_at: `${day}T10:00:00.000Z` });
    await insert('job_runs', { id: `${account}w${k}`, run_id: 'x', step: 'workflow steps', started_at: 't', finished_at: 't', ok: 1, items: 10 ** k, dropped: 0, created_at: `${day}T10:00:00.000Z` });
  }
  const w = (await report())!;
  expect(w.spend).toMatchObject({ ai_week_micro_usd: 1_230_000, model_calls: 2, provider_calls: 2, workflow_steps: 110 });
  expect(w.spend.database_bytes).toBeGreaterThan(0);
  const text = inWords(w);
  for (const says of ['$1.23 this week for 2 model calls', 'Calls to data providers this week: 2', "Workflow steps this week, the Intelligence Engine's left out: 110", '- Database: ']) expect(text).toContain(says);
});
test('a provider that has no allowance is over it with one call', async () => {
  await segment();
  await insert('raw_fetches', { id: `${account}f`, provider: 'stranger', endpoint: 'x', params_hash: 'x', status: 200, bytes: 1, fetched_at: '2027-01-05T10:00:00.000Z' });
  expect((await report())!.conditions[7]!.met).toBe(false);
});

test('the calls once more after 7 days, from the next open to the last close by then; not yet due and without a price stand apart (EVL-005)', async () => {
  await segment(); const id = await run(START, 'complete'), later = await run('2027-01-11', 'complete');
  const call = (at: string, symbol: string, action: string, opened = 1): Promise<unknown> => insert('calls', { id: `${at}:${symbol}`, run_id: at, account_id: account, symbol, action, reason: 'r', held: 0, opened, created_at: 't' });
  const bar = (symbol: string, day: string, open: string, close: string): Promise<unknown> => insert('bars_daily', { symbol, session_date: day, open, high: '999', low: '0.1', close, volume: '1', price_source: 'sip', fetched_at: `${day}T21:30:00.000Z` });
  for (const [s, a] of [['UP', 'buy'], ['DOWN', 'buy'], ['GONE', 'buy'], ['FLAT', 'hold']] as const) await call(id, s, a);
  await call(id, 'SAME', 'buy', 0); await call(later, 'UP', 'sell');
  await bar('UP', START, '200', '200'); await bar('UP', '2027-01-05', '100', '90'); await bar('UP', '2027-01-11', '101', '102'); await bar('UP', '2027-01-12', '1', '1');
  await bar('DOWN', '2027-01-05', '100', '100'); await bar('DOWN', '2027-01-08', '100', '101.9'); await bar('GONE', '2027-01-05', '100', '110'); await bar('FLAT', '2027-01-06', '100', '101');
  expect((await report())!.reviews).toEqual([{ days: 7, calls: 3, right: 2, without_price: 1 }, { days: 14, calls: 0, right: 0, without_price: 0 }, { days: 30, calls: 0, right: 0, without_price: 0 }]);
});

test('and after 14 and 30 days, each by the last close up to that day and only once it has come, beside the final grade (EVL-005)', async () => {
  await segment(); const id = await run(START, 'complete');
  await insert('calls', { id: `${id}:AGED`, run_id: id, account_id: account, symbol: 'AGED', action: 'buy', reason: 'r', held: 0, opened: 1, created_at: 't' });
  await insert('grades', { id: `${id}:g`, subject_kind: 'call', subject_id: `${id}:AGED`, symbol: 'AGED', action: 'buy', reference_price: '100', mark_price: '101', move_bps: 100, band_bps: 200, horizon_days: 5, days_elapsed: 5, grade: 'wrong', final: 1, created_at: 't' });
  // Bought at 100: 1% up after 7 days, 3% up on the 14th day, and down again on the 30th.
  for (const [day, price] of [['2027-01-05', '100'], ['2027-01-11', '101'], ['2027-01-18', '103'], ['2027-01-19', '90'], ['2027-02-03', '99'], ['2027-02-04', '200']] as const) await insert('bars_daily', { symbol: 'AGED', session_date: day, open: price, high: '999', low: '1', close: price, volume: '1', price_source: 'sip', fetched_at: `${day}T21:30:00.000Z` });
  const none = { calls: 0, right: 0, without_price: 0 }, wrong = { calls: 1, right: 0, without_price: 0 }, right = { calls: 1, right: 1, without_price: 0 };
  const at = async (to: string): Promise<unknown> => (await report(to))!.reviews;
  expect(await at('2027-01-17')).toEqual([{ days: 7, ...wrong }, { days: 14, ...none }, { days: 30, ...none }]);
  expect(await at('2027-01-18')).toEqual([{ days: 7, ...wrong }, { days: 14, ...right }, { days: 30, ...none }]);
  expect(await at('2027-02-02')).toEqual([{ days: 7, ...wrong }, { days: 14, ...right }, { days: 30, ...none }]);
  expect(await at('2027-02-05')).toEqual([{ days: 7, ...wrong }, { days: 14, ...right }, { days: 30, ...wrong }]);
  const text = inWords((await report('2027-02-05'))!);
  for (const says of ['- Calls: 0% (0 of 1)', '- After 7 days: 0 of 1 right', '- After 14 days: 1 of 1 right', '- After 30 days: 0 of 1 right']) expect(text).toContain(says);
});

test('the file: written once, both to read and for the gate, and its row says where it is and what the gates need', async () => {
  await segment(); await line(FRIDAY, [[START, 100_000, 100_000], [FRIDAY, 123_400, 100_000]]);
  await insert('switch_events', { id: `${account}s`, account_id: account, state: 'on', cause: 'no_stop', created_at: '2027-01-12T10:00:00Z' });
  const now = (): string => '2027-01-16T06:30:00.000Z', key = await writeWeekly(env, FRIDAY, now);
  expect(key).toBe(`reports/weekly/${FRIDAY}.json`);
  const json = await (await env.RAW.get(key!))!.json<Weekly>(), text = await (await env.RAW.get(`reports/weekly/${FRIDAY}.md`))!.text();
  expect([json.conditions.length, json.week.incidents]).toEqual([8, [{ day: '2027-01-12', what: 'Trading was stopped: no_stop' }]]);
  for (const says of ['| 3 | Result |', '+23.40%', 'Trading was stopped: no_stop', 'cannot prove an edge', 'The same cash in SPY not known']) expect(text).toContain(says);
  expect(text).not.toMatch(/undefined|null|NaN|\[object/);
  await line('2027-01-15T', [[START, 100_000, 100_000]]);
  expect(await writeWeekly(env, FRIDAY, now)).toBe(key);
  // OPS-005: the Owner hears of it in the app, once, not on the phone and without a figure.
  expect((await db.prepare("SELECT title, body, link, silent FROM notifications WHERE kind = 'weekly_report' AND account_id = ?").bind(account).all()).results).toEqual([{ title: 'The weekly report is written', body: 'The week to 15 January. The Scorecard has the newest figures.', link: '/scorecard', silent: 1 }]);
  const { results } = await db.prepare("SELECT ok, note FROM job_runs WHERE step = 'weekly report' AND run_id = ?").bind(`weekly:${account}:${FRIDAY}`).all();
  expect(results).toHaveLength(1);
  const note = results[0]!.note as string;
  expect(note.length).toBeLessThan(900); // a longer one is cut (run/record.ts), and the gates could not read it
  expect(JSON.parse(note)).toEqual({ report: key, to: FRIDAY, segment: START, measured: json.conditions.map(c => Number(c.measured)).join(''), met: json.conditions.map(c => Number(c.met)).join(''), limits: json.limits });
  expect(note).not.toMatch(/23\.40|123_?400/);
});
test('one that cannot be written leaves a row that says so, and may be tried again', async () => {
  await segment();
  const broken = { DB: db, RAW: { put: async () => { throw new TypeError('secret detail'); } } as unknown as R2Bucket };
  await expect(writeWeekly(broken, FRIDAY, () => '2027-01-16T06:30:00.000Z')).rejects.toThrow();
  const rows = async (): Promise<unknown[]> => (await db.prepare("SELECT ok, note FROM job_runs WHERE step = 'weekly report' AND run_id = ? ORDER BY rowid").bind(`weekly:${account}:${FRIDAY}`).all()).results;
  expect(await rows()).toEqual([{ ok: 0, note: 'could not be written (TypeError)' }]);
  expect(await writeWeekly(env, FRIDAY, () => '2027-01-16T07:30:00.000Z')).not.toBeNull();
  expect(await rows()).toHaveLength(2);
});
test('the week whose report was due by an evening ended on the Friday before it, over a new year too', () => {
  for (const [day, friday] of [['2027-01-15', '2027-01-08'], ['2027-01-16', '2027-01-15'], ['2027-01-17', '2027-01-15'], ['2027-01-21', '2027-01-15'], ['2027-01-22', '2027-01-15'], ['2027-01-01', '2026-12-25'], ['2027-01-02', '2027-01-01']] as const) expect(weekEndBefore(day), day).toBe(friday);
});
