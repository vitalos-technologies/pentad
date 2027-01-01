// AGT-030, EVL-003: a change of settings in the paper trial begins a new segment, once, and says why.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { latestLine, lineStep, startSegment } from '../src/pipeline/line.ts';
import type { Run } from '../src/pipeline/run.ts';
import { decidingSteps } from '../src/run/deciding.ts';
import { segmentStep } from '../src/run/settings.ts';
import { RULES, rulesHash, settingsOf, type Settings } from '../src/run/trial-settings.ts';
import { all, bench, db, type Bench } from './broker/bench.ts';
import { makeEnv } from './helpers.ts';

// The day after the bench's own run.
const DAY = '2026-12-30', NOW = '2026-12-30T21:42:00Z';
let b: Bench, now: Settings;
beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) }); b = await bench(NOW); now = await settingsOf(makeEnv()); });
afterEach(() => { vi.useRealTimers(); });

const evening = async (date: string, s: Settings, over: Partial<Run> = {}): Promise<Run> => {
  const run: Run = { runId: `daily-${b.account}-${date}`, accountId: b.account, londonDate: date, asOf: `${date}T21:40:00.000Z`, usSession: date, coinSession: date, universeVersion: 'v1', ...over };
  await b.insert('runs', { id: run.runId, account_id: b.account, london_date: date, us_session_date: run.usSession, universe_version: 'v1', rules_hash: await rulesHash(s), prompt_version: s.prompt, created_at: `${date}T21:16:00Z`, kind: 'daily' });
  return run;
};
const close = (date: string, cents = 10_100_000, at = `${date}T21:20:00Z`): Promise<void> => b.insert('equity_snapshots', { id: `c${date}${at}${b.account}`, account_id: b.account, taken_at: at, session_date: date, reason: 'close', value_cents: cents, cash_cents: cents, invested_cents: 0, positions_json: '[]', created_at: at });
const begin = (baseline: object, startedOn = '2026-12-14'): Promise<boolean> => startSegment(db, { accountId: b.account, startedOn, startingCashCents: 10_000_000n, members: ['NOVA'], baseline, reason: 'the trial begins' });
const segments = (): Promise<{ day: string; cash: number; reason: string; baseline: string; basket: string }[]> => all('SELECT started_on AS day, starting_cash_cents AS cash, reason, baseline_json AS baseline, benchmark_basket_json AS basket FROM trial_segments WHERE account_id = ? ORDER BY started_on', b.account);

test('no trial, or nothing changed: nothing is begun', async () => {
  const run = await evening(DAY, now);
  await close(DAY);
  expect(await segmentStep(db, run, now)).toBeNull();
  expect(await segments()).toEqual([]);
  await begin(now);
  expect(await segmentStep(db, run, now)).toBeNull();
  expect(await segments()).toHaveLength(1);
});

test.each<[keyof Settings, string | number, string]>([
  ['config', 'another hash', 'config/trading.json changed'], ['rules', 0, `rules 0 to ${RULES.version} (${RULES.why})`], ['prompt', 'v0', 'prompt v0 to '],
  ['research_model', 'old-small', 'research model old-small to '], ['manager_model', 'old-large', 'manager model old-large to '],
  ['sources', 'alpaca', 'data from alpaca, sec (before: alpaca)'], ['names', 'another hash', 'the everyday names of companies changed'],
])('a changed %s begins a segment at tonight\'s close, once', async (key, before, says) => {
  await begin({ ...now, [key]: before });
  const run = await evening('2026-12-30', now);
  await close('2026-12-30', 10_123_400);
  const reason = await segmentStep(db, run, now);
  expect(reason).toContain(says);
  expect(reason).toMatch(/; first run with it: 2026-12-30$/);
  expect(await segmentStep(db, run, now)).toBeNull();
  const [, made, ...more] = await segments();
  expect(more).toEqual([]);
  expect(made).toMatchObject({ day: '2026-12-30', cash: 10_123_400, reason });
  expect(JSON.parse(made!.baseline)).toEqual(now);
  expect((JSON.parse(made!.basket) as { members: string[] }).members).toContain('NOVA');
});

test('no US close that evening: the next one begins it, and the reason names the first run with the change', async () => {
  const old = { ...now, prompt: 'v0' };
  await begin(old);
  await evening('2026-12-31', old);
  const holiday = await evening('2027-01-01', now, { usSession: null });
  expect(await segmentStep(db, holiday, now)).toBeNull();
  const unread = await evening('2027-01-04', now);
  expect(await segmentStep(db, unread, now)).toBeNull(); // the market was open, and no close was stored
  await close('2027-01-05', 1, '2027-01-06T03:00:00Z'); // read the next day: no close, as for the line
  const next = await evening('2027-01-05', now);
  expect(await segmentStep(db, next, now)).toBeNull();
  await close('2027-01-05', 10_200_000);
  expect(await segmentStep(db, next, now)).toMatch(/^prompt v0 to .*; first run with it: 2027-01-01$/);
  expect((await segments()).map(s => [s.day, s.cash])).toEqual([['2026-12-14', 10_000_000], ['2027-01-05', 10_200_000]]);
});

test('a run that began before the change does not begin the segment: the next evening does', async () => {
  const old = { ...now, rules: 0 };
  await begin(old);
  const run = await evening('2026-12-30', old);
  await close('2026-12-30');
  expect(await segmentStep(db, run, now)).toBeNull();
});

test('in the evening it comes before the line, which starts anew at that close with buy and hold level', async () => {
  await db.prepare('DELETE FROM bars_daily').run();
  await b.insert('bars_daily', { symbol: 'NOVA', session_date: DAY, open: '420', high: '420', low: '420', close: '420', volume: '1', price_source: 'sip', fetched_at: '2026-12-30T21:21:00.000Z' });
  await begin({ ...now, prompt: 'v0' });
  const run = await evening(DAY, now), step = decidingSteps({ ...makeEnv(), DB: db }, b.desk, () => { throw new Error('not asked for'); }).find(s => s.name === 'line')!;
  expect((await step.work(run, [])).note).toMatch(/^a new segment of the trial: prompt v0 to /);
  const line = (await latestLine(db, b.account))!;
  expect([line.startedOn, line.points.map(p => [p.value_cents, p.benchmark_cents])]).toEqual([DAY, [[10_000_000, 10_000_000]]]);
  expect((await lineStep({ DB: db }, run)).items).toBe(0);
});
