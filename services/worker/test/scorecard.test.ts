// Screen 20, and the return and line on Today and Portfolio, from what the evening stored. Names are invented.
import { env as bindings } from 'cloudflare:workers';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { Portfolio, Scorecard, Today } from '@pentad/shared/schemas';
import { lineStep, startSegment, type StoredLine } from '../src/pipeline/line.ts';
import { weeklyReport } from '../src/pipeline/weekly.ts';
import { returnsOf } from '../src/routes/scorecard.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB;
let n = 0, me = '';
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2027-02-10T22:00:00Z'), toFake: ['Date'] });
  vi.restoreAllMocks(); serveKeys(); me = `sc${++n}`;
  await DB.prepare('DELETE FROM accounts').run();
});
afterAll(() => { vi.useRealTimers(); });
const add = (table: string, row: Record<string, string | number | null>): Promise<unknown> => DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const account = (): Promise<unknown> => add('accounts', { id: me, owner_email: `${me}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
const get = async (path: string): Promise<unknown> => (await ask(path, { env: makeEnv({ DATA_SOURCE: 'live' }) })).json();
const card = async (range = 'all'): Promise<Scorecard> => Scorecard.parse(await get(`/api/scorecard?range=${range}`));
const begin = (startedOn: string, reason = 'the paper trial'): Promise<boolean> => startSegment(DB, { accountId: me, startedOn, startingCashCents: 10_000_000n, members: ['A'], baseline: {}, reason });
const point = (date: string, value: number, benchmark: number | null, raw = value): StoredLine['points'][number] => ({ date, value_cents: value, raw_cents: raw, benchmark_cents: benchmark, cost_cents: 0 });
const store = (day: string, line: Partial<StoredLine> & Pick<StoredLine, 'points'>): Promise<unknown> => {
  const whole: StoredLine = { startedOn: line.points[0]!.date, marks: [], left_out: [], dividends_added_cents: 0, ...line };
  return add('value_lines', { id: `daily-${me}-${day}`, account_id: me, london_date: day, started_on: whole.startedOn, line_json: JSON.stringify(whole), created_at: `${day}T21:45:00Z` });
};
/** The evening's run, once, with its names in the universe: calls and checks are counted by it. */
const evening = async (day: string, who: string, symbol: string): Promise<string> => {
  const id = `daily-${who}-${day}`;
  await DB.prepare("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) SELECT ?1, ?2, ?3, 'sc', 'h', '1', 't' WHERE NOT EXISTS (SELECT 1 FROM runs WHERE id = ?1)").bind(id, who, day).run();
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) SELECT 'sc' || ?1, 'sc', ?1, ?1, 'us_equity', 'us', 1, '1', '2026-01-01' WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE id = 'sc' || ?1)").bind(symbol).run();
  return id;
};
const call = async (day: string, symbol: string, action = 'buy', opened = 1, who = me): Promise<unknown> => { const run = await evening(day, who, symbol); return add('calls', { id: `${run}:${symbol}`, run_id: run, account_id: who, symbol, action, reason: 'r', held: 0, opened, created_at: `${day}T21:40:00Z` }); };
/** What a check said, for the grade of it to be about. */
const check = async (day: string, symbol: string, name: string, right: boolean, who = me): Promise<unknown> => { const run = await evening(day, who, symbol), id = `${run}:${symbol}:${name}`; await add('verdicts', { id, run_id: run, symbol, check_name: name, signal: '+', label: 'x', created_at: 't' }); return grade(id, right, 5); };
const grade = (subject: string, right: boolean, elapsed: number, over: Record<string, string | number> = {}): Promise<unknown> => add('grades', {
  id: `${subject}:${elapsed}:${String(over.final ?? '')}`, subject_kind: subject.split(':').length > 2 ? 'check' : 'call', subject_id: subject, symbol: subject.split(':')[1]!, action: 'buy', reference_price: '10', mark_price: '11', move_bps: right ? 540 : -200, band_bps: 200, horizon_days: 5,
  days_elapsed: elapsed, grade: right ? 'right' : 'wrong', final: elapsed === 5 ? 1 : 0, created_at: `${elapsed}`, ...over,
});

test('before a trial: it says so, and nothing is known and nothing is zero; Today and Portfolio have no return without a line', async () => {
  for (const made of [false, true]) {
    if (made) await account();
    expect(await card()).toMatchObject({ sample: false, trial: null, pentad_bps: null, benchmark_bps: null, max_drawdown_bps: null, equity: { pentad_cents: [], benchmark_cents: [] }, calls: { right: 0, total: 0, let_go: 0 }, recent: [] });
    expect(Today.parse(await get('/api/today'))).toMatchObject({ portfolio: { since_start_bps: null, benchmark_bps: null }, equity: { pentad_cents: [], benchmark_cents: [] } });
    expect(Portfolio.parse(await get('/api/portfolio')).since_start_bps).toBeNull();
  }
});

test('SCR-002, SCR-003: both returns, the fall and the line, over all of it and over 30 days, by the last close and not by today', async () => {
  await account(); await begin('2026-12-28');
  await store('2027-02-09', { left_out: ['LUMA'], dividends_added_cents: 2_000, marks: [{ date: '2027-01-04', symbol: 'USD', kind: 'paid_in' }, { date: '2027-02-02', symbol: 'KITE', kind: 'not_explained' }], points: [
    point('2026-12-28', 10_000_000, 10_000_000), point('2027-01-04', 10_500_000, 10_100_000, 15_500_000), point('2027-01-09', 9_975_000, 10_050_000), point('2027-01-10', 10_000_000, 10_100_000), point('2027-02-02', 10_100_000, 10_000_000), point('2027-02-09', 10_242_000, 10_110_000),
  ] });
  const all = await card();
  expect(all).toMatchObject({ trial: { week: 7, min_weeks: 8, max_weeks: 12, note: null }, pentad_bps: 242, benchmark_bps: 110, max_drawdown_bps: -500, left_out: ['LUMA'], dividends_added_cents: 2_000, marks: [{ date: '2027-01-04', at: 1, symbol: 'USD', kind: 'paid_in' }, { date: '2027-02-02', at: 4 }] });
  expect(all.equity.days).toEqual(['2026-12-28', '2027-01-04', '2027-01-09', '2027-01-10', '2027-02-02', '2027-02-09']);
  expect(all.equity.pentad_cents).toEqual([10_000_000, 10_500_000, 9_975_000, 10_000_000, 10_100_000, 10_242_000]); // what was paid in is no gain
  const month = await card('30');
  expect(month.equity).toEqual({ days: ['2027-01-10', '2027-02-02', '2027-02-09'], pentad_cents: [10_000_000, 10_100_000, 10_242_000], benchmark_cents: [10_100_000, 10_000_000, 10_110_000] });
  expect(month).toMatchObject({ range: '30', pentad_bps: 242, benchmark_bps: 10, max_drawdown_bps: 0, marks: [{ date: '2027-02-02', at: 1 }] });
  expect((await card('90')).equity).toEqual(all.equity);
  expect(Today.parse(await get('/api/today'))).toMatchObject({ portfolio: { since_start_bps: 242, benchmark_bps: 110 }, equity: all.equity });
  expect(Portfolio.parse(await get('/api/portfolio')).since_start_bps).toBe(242);
  expect((await ask('/api/scorecard?range=7', { env: makeEnv({ DATA_SOURCE: 'live' }) })).status).toBe(400);
});

test('a new segment starts again: its reason is said, and the line and the grades of the one before are not its own', async () => {
  await account(); await begin('2026-12-28'); await call('2027-01-05', 'OLD'); await grade(`daily-${me}-2027-01-05:OLD`, true, 5);
  await store('2027-02-08', { points: [point('2026-12-28', 100, 100), point('2027-02-08', 200, 100)] });
  await begin('2027-02-09', 'The stop-loss rule changed.');
  await call('2027-02-09', 'NEW');
  expect(await card()).toMatchObject({ trial: { week: 1, note: 'The stop-loss rule changed.' }, pentad_bps: null, equity: { pentad_cents: [] }, calls: { total: 0 }, recent: [{ symbol: 'NEW', grade: 'open', move_bps: null }] });
  await store('2027-02-09', { points: [point('2027-02-09', 100, null)] });
  expect(await card()).toMatchObject({ pentad_bps: 0, benchmark_bps: null, max_drawdown_bps: 0, equity: { days: [expect.any(String)], pentad_cents: [100], benchmark_cents: [] } }); // no buy and hold yet
  await begin('2027-03-01', 'later'); // not begun yet
  expect((await card()).trial!.note).toBe('The stop-loss rule changed.');
});

test('SCR-013: final grades only, those let go counted and shown, each check by itself, and only this account', async () => {
  await account(); await begin('2026-12-28');
  for (const [k, symbol] of ['A', 'B', 'C', 'D', 'E'].entries()) await call(`2027-01-0${k + 5}`, symbol, ['buy', 'hold', 'sell'][k % 3]);
  await call('2027-01-05', 'SAME', 'hold', 0); // yesterday's Hold again opens nothing
  await grade(`daily-${me}-2027-01-05:A`, false, 4); await grade(`daily-${me}-2027-01-05:A`, true, 5); // the last one counts
  await grade(`daily-${me}-2027-01-06:B`, false, 5);
  await grade(`daily-${me}-2027-01-07:C`, true, 2); // not final yet
  await grade(`daily-${me}-2027-01-08:D`, false, 0, { final: 1, reference_price: '0', mark_price: '0', move_bps: 0 }); // never had a price
  for (const [name, right] of [['A', true], ['B', true], ['C', false]] as const) await check('2027-01-05', name, 'fundamentals', right);
  await check('2027-01-05', 'BTC/USD', 'technicals', true);
  await call('2027-01-05', 'THEIRS', 'buy', 1, `${me}x`); await grade(`daily-${me}x-2027-01-05:THEIRS`, true, 5); await check('2027-01-05', 'A', 'sentiment', true, `${me}x`);
  const got = await card();
  expect(got.calls).toEqual({ right: 1, total: 3, let_go: 1 });
  expect(got.accuracy).toEqual([{ check: 'fundamentals', pct: 67, says: null, no_opinion: 0 }, { check: 'sentiment', pct: null, says: null, no_opinion: 0 }, { check: 'technicals', pct: 100, says: null, no_opinion: 0 }]);
  expect(got.recent.map(r => [r.symbol, r.action, r.grade, r.move_bps])).toEqual([['E', 'hold', 'open', null], ['D', 'buy', 'wrong', null], ['C', 'sell', 'right', 540], ['B', 'hold', 'wrong', -200], ['A', 'buy', 'right', 540]]);
});

test('SCR-004: a listed split changes no figure of the Scorecard or the weekly report, whether or not the account carried it out', async () => {
  const DAYS = ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04'];
  /** 100 shares at $100 and $1,000 in cash; a real fall of 5% on the third day and a rise on the fourth. The split is on the third. */
  const shown = async (how: 'no split' | 'carried out' | 'left out'): Promise<{ screen: unknown; report: unknown; corrections: number }> => {
    me = `sc${++n}`; const symbol = `SPL${n}`;
    await DB.prepare('DELETE FROM accounts').run(); await account();
    await startSegment(DB, { accountId: me, startedOn: DAYS[0]!, startingCashCents: 1_100_000n, members: [symbol], baseline: {}, reason: 'the paper trial' });
    if (how !== 'no split') await add('listed_splits', { id: `${me}:split`, symbol, kind: 'forward_split', ex_date: DAYS[2]!, new_rate: '2', old_rate: '1', fetched_at: `${DAYS[0]!}T21:00:00.000Z` });
    for (const [k, price] of [100, 100, 95, 102].entries()) {
      const day = DAYS[k]!, halved = how !== 'no split' && k >= 2, now = halved ? price / 2 : price, qty = halved && how === 'carried out' ? 200 : 100, adjusted = String(how === 'no split' ? price : price / 2);
      await add('equity_snapshots', { id: `${me}:${day}`, account_id: me, taken_at: `${day}T21:01:00Z`, session_date: day, reason: 'close', value_cents: 100_000 + qty * now * 100, cash_cents: 100_000, invested_cents: qty * now * 100, positions_json: JSON.stringify([{ symbol, qty: String(qty), price: String(now), value_cents: qty * now * 100 }]), created_at: `${day}T21:01:00Z` });
      await add('bars_daily', { symbol, session_date: day, open: adjusted, high: adjusted, low: adjusted, close: adjusted, volume: '1', price_source: 'sip', fetched_at: `${day}T21:10:00.000Z` });
      await lineStep({ DB }, { runId: `daily-${me}-${day}`, accountId: me, londonDate: day, asOf: `${day}T21:40:00.000Z`, usSession: day, coinSession: DAYS[0]!, universeVersion: 'sc' });
    }
    const screen = { ...await card(), as_of: '' }, w = (await weeklyReport(DB, me, '2027-02-05'))!;
    return { screen, report: { result: w.result, conditions: w.conditions, unsaid: [w.not_comparable, w.not_explained] }, corrections: w.corrections.length };
  };
  const plain = await shown('no split');
  // $11,000, then $10,500 and $11,200; buy and hold moves by the whole 5%.
  expect(plain.screen).toMatchObject({ pentad_bps: 182, benchmark_bps: 200, max_drawdown_bps: -455, marks: [] });
  for (const [how, corrections] of [['carried out', 0], ['left out', 1]] as const) {
    const other = await shown(how);
    expect(other.screen, how).toEqual(plain.screen);
    expect(other.report, how).toEqual(plain.report);
    expect(other.corrections, how).toBe(corrections); // the report says that there was one
  }
});

test('a line whose buy and hold is missing somewhere has none to compare', () => {
  expect(returnsOf([point('a', 100, 100), point('b', 110, null)])).toEqual({ sinceStartBps: 1000, benchmarkBps: null, days: ['a', 'b'], pentad: [100, 110], benchmark: [] });
});
