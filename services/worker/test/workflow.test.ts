// ARC-001 to 003, ENG-005: the two Workflows in Cloudflare's own runtime, and the crons that start them. There is no key here, so
// every provider is refused before any call: the run must still reach its end and say what was missing.
import { introspectWorkflowInstance } from 'cloudflare:test';
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import wranglerText from '../wrangler.jsonc?raw';
import { PROMPT_VERSION } from '../src/agents/setups.ts';
import type { Env } from '../src/env.ts';
import { AlpacaPrices } from '../src/providers/alpaca.ts';
import worker from '../src/index.ts';
import { onD1, onR2, verifyJournal } from '../src/storage/manifest.ts';
import { onSchedule, startUniverse } from '../src/run/workflow.ts';
import { london } from '../src/run/schedule.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB;
/** The real runtime has the real clock, so its runs are for today. */
const TODAY = london(Date.now()).date;
let k = 0;
const account = (): string => `wf${k}`;
beforeEach(async () => {
  k++;
  await DB.batch(['universe_members', 'accounts', 'bars_daily'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await DB.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES (?, 'owner@example.invalid', '2026-01-01T00:00:00.000Z')").bind(account()).run();
});
const member = (): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m', 'v1', 'AAA', 'Alpha', 'us_equity', 'us', 1, '1', '2026-01-01')").run();

test('the evening run goes to its end in the real runtime, degraded, with a row for each step', async () => {
  await member();
  await using instance = await introspectWorkflowInstance(bindings.DAILY_RUN, `daily-${TODAY}`);
  await instance.modify(async m => { await m.disableSleeps(); await m.disableRetryDelays(); });
  await bindings.DAILY_RUN.create({ id: `daily-${TODAY}`, params: { londonDate: TODAY } });
  await instance.waitForStatus('complete');
  const runId = `daily-${account()}-${TODAY}`;
  expect(await instance.getOutput()).toEqual({ runId, status: 'degraded' });
  const { results } = await DB.prepare('SELECT step, ok, note FROM job_runs WHERE run_id = ? ORDER BY rowid').bind(runId).all<{ step: string; ok: number; note: string | null }>();
  const jobs = new Map(results.map(r => [r.step, r]));
  expect(jobs.get('calendar')).toMatchObject({ ok: 0, note: 'gave up after its retries (Error)' });
  expect(jobs.get('calendar: dropped')).toMatchObject({ ok: 0, note: 'alpaca.calendar no_key' }); // kept although the step failed
  expect(jobs.get('events: dropped')?.note).toMatch(/no_key$/);
  expect(jobs.get('technicals')).toMatchObject({ ok: 1 });
  expect(jobs.get('grading')).toMatchObject({ ok: 1 });
  expect(results.slice(-3).map(r => r.step)).toEqual(['grading', 'waiting for prices', 'journal']); // the second is written with the run's end
  expect(jobs.get('journal')).toMatchObject({ ok: 1 });
  // The other runs of today in this file share the day's one manifest.
  expect(await verifyJournal(onD1(DB), onR2(bindings.RAW), new Date().toISOString())).toMatchObject({ manifests: 1, faults: [] });
  expect(jobs.get('sheets')).toMatchObject({ ok: 1 });
  expect(jobs.get('research')).toMatchObject({ ok: 0, note: 'nobody was asked: there is no key for the model' });
  expect(await DB.prepare('SELECT prompt_version AS v FROM runs WHERE id = ?').bind(runId).first('v')).toBe(PROMPT_VERSION);
  expect(await DB.prepare("SELECT label FROM verdicts WHERE run_id = ? AND symbol = 'AAA'").bind(runId).first('label')).toBe('Not enough history');
  expect((await DB.prepare('SELECT status FROM run_events WHERE run_id = ? ORDER BY rowid').bind(runId).all()).results).toEqual([{ status: 'running' }, { status: 'degraded' }]);
});

test.each([['three hours ago', -3 * 3_600_000 - 20 * 60_000, false], ['in two seconds', -20 * 60_000 + 2000, true]])('prices that can be had %s: the real engine goes on, with its sleeps on', async (_, closed, waits) => {
  await member();
  const londonDate = TODAY, id = `daily-close-${waits ? 'ahead' : 'past'}`;
  // A calendar whose only session is today and closed when the case says, whatever the time is now.
  const calendar = vi.spyOn(AlpacaPrices.prototype, 'sessions').mockImplementation(async () => ({ rows: [{ date: londonDate, opensAt: '', closesAt: new Date(Date.now() + closed).toISOString(), rawId: 'r', fetchedAt: '' }], bad: 0, complete: true }));
  const none = { rows: [], bad: 0, complete: true };
  const changes = vi.spyOn(AlpacaPrices.prototype, 'changes').mockResolvedValue(none);
  const shares = vi.spyOn(AlpacaPrices.prototype, 'shares').mockImplementation(async (symbols, _start, _end, source) => ({ ...none, missing: [], rows: symbols.map(symbol => ({ symbol, sessionDate: londonDate, open: '1', high: '1', low: '1', close: '1', volume: '1', source, rawId: 'r', fetchedAt: new Date().toISOString() })) }));
  try {
    await using instance = await introspectWorkflowInstance(bindings.DAILY_RUN, id);
    await instance.modify(async m => { await m.disableRetryDelays(); });
    await bindings.DAILY_RUN.create({ id, params: { londonDate } });
    await instance.waitForStatus('complete');
    expect(await instance.getOutput()).toMatchObject({ status: 'degraded' }); // the other providers have no key here
    expect(await DB.prepare("SELECT ok FROM job_runs WHERE run_id = ? AND step = 'prices 1'").bind(`daily-${account()}-${londonDate}`).first('ok')).toBe(1);
  } finally { for (const spy of [calendar, changes, shares]) spy.mockRestore(); }
});

test('a universe for another day is refused and nothing is written', async () => {
  await using instance = await introspectWorkflowInstance(bindings.BUILD_UNIVERSE, 'universe-2026-01-03');
  await bindings.BUILD_UNIVERSE.create({ id: 'universe-2026-01-03', params: { londonDate: '2026-01-03' } });
  await instance.waitForStatus('complete');
  expect(await instance.getOutput()).toEqual({ outcome: 'refused day' });
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM job_runs WHERE id = 'universe-2026-01-03'").first('n')).toBe(0);
});

test('a universe that cannot be built leaves the one in force and says so', async () => {
  await member();
  await using instance = await introspectWorkflowInstance(bindings.BUILD_UNIVERSE, `universe-${TODAY}`);
  await instance.modify(async m => { await m.disableRetryDelays(); });
  await bindings.BUILD_UNIVERSE.create({ id: `universe-${TODAY}`, params: { londonDate: TODAY } });
  await instance.waitForStatus('complete');
  expect(await instance.getOutput()).toEqual({ outcome: 'failed' });
  expect(await DB.prepare('SELECT ok, note FROM job_runs WHERE id = ?').bind(`universe-${TODAY}`).first()).toEqual({ ok: 0, note: 'could not be built (Error); the one in force stays' });
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM universe_members WHERE valid_to IS NULL').first('n')).toBe(1);
  expect((await DB.prepare("SELECT account_id, title, body FROM notifications WHERE kind = 'universe_refused'").all()).results).toEqual([{ account_id: account(), title: 'The list of names was not renewed', body: 'The monthly rebuild could not be finished. Pentad goes on with the list it has.' }]);
});

const fakeWorkflow = (): { workflow: NonNullable<Env['DAILY_RUN']>; ids: string[] } => {
  const ids: string[] = [];
  return { ids, workflow: { create: async ({ id }: { id: string }) => { if (ids.includes(id)) throw new Error('taken'); ids.push(id); }, get: async (id: string) => { if (!ids.includes(id)) throw new Error('none'); return {}; } } as unknown as NonNullable<Env['DAILY_RUN']> };
};

test('the universe is built on the first Saturday, and on any other only while there is none', async () => {
  const { workflow, ids } = fakeWorkflow();
  const env = makeEnv({ DATA_SOURCE: 'live', BUILD_UNIVERSE: workflow });
  const at = (d: string): number => Date.parse(`${d}T06:30:00Z`);
  expect(await startUniverse(env, at('2027-01-09'))).toBe('started');
  await member();
  expect([await startUniverse(env, at('2027-01-16')), await startUniverse(env, at('2027-02-06')), await startUniverse(env, at('2027-02-06'))]).toEqual(['not now', 'started', 'exists']);
  expect(ids).toEqual(['universe-2027-01-09', 'universe-2027-02-06']);
  expect(await startUniverse(makeEnv({ BUILD_UNIVERSE: workflow }), at('2027-03-06'))).toBe('off');
});

test('a replay in the real runtime: only today\'s id is taken, and what stops it is on record', async () => {
  for (const [id, outcome] of [['replay-2026-01-03', 'refused id'], [`replay-${TODAY}`, 'failed']] as const) {
    await using instance = await introspectWorkflowInstance(bindings.REPLAY, id);
    await instance.modify(async m => { await m.disableRetryDelays(); });
    await bindings.REPLAY.create({ id });
    await instance.waitForStatus('complete');
    expect(await instance.getOutput()).toEqual({ outcome });
  }
  expect((await DB.prepare("SELECT ok, note FROM job_runs WHERE step = 'replay'").all()).results).toEqual([{ ok: 0, note: 'there is no universe yet' }]);
});

test('every cron in the config leads to its own work, in each environment', async () => {
  const config = JSON.parse(wranglerText.replace(/^\s*\/\/.*$/gm, '')) as { triggers: { crons: string[] }; workflows: { binding: string; name: string }[]; env: Record<string, { workflows: { binding: string; name: string }[]; triggers?: unknown }> };
  expect(config.triggers.crons).toEqual(['15 20 * * *', '15 21 * * *', '30 6 * * 6', '20 3 * * *', '* * * * *', '*/5 * * * *']);
  const all = [config, ...Object.values(config.env)];
  expect(all.map(e => e.workflows.map(w => w.binding))).toEqual(all.map(() => ['DAILY_RUN', 'BUILD_UNIVERSE', 'REPLAY']));
  expect(new Set(all.flatMap(e => e.workflows.map(w => w.name))).size).toBe(9); // a name is the account's, not the Worker's
  const daily = fakeWorkflow(), universe = fakeWorkflow();
  const env = makeEnv({ DATA_SOURCE: 'live', DAILY_RUN: daily.workflow, BUILD_UNIVERSE: universe.workflow });
  await onSchedule('15 20 * * *', Date.parse('2027-01-02T20:15:00Z'), env);
  await onSchedule('15 21 * * *', Date.parse('2027-01-02T21:15:00Z'), env);
  await onSchedule('30 6 * * 6', Date.parse('2027-01-02T06:30:00Z'), env);
  expect([daily.ids, universe.ids]).toEqual([['daily-2027-01-02'], ['universe-2027-01-02']]);
});

test('on sample data a cron starts nothing', async () => {
  const daily = fakeWorkflow();
  await worker.scheduled({ cron: '15 21 * * *', scheduledTime: Date.parse('2026-12-29T21:15:00Z'), noRetry: () => undefined }, makeEnv({ DAILY_RUN: daily.workflow }));
  expect(daily.ids).toEqual([]);
});
