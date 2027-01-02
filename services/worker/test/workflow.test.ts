// ARC-001 to 003, ENG-005: the two Workflows in Cloudflare's own runtime, and the crons that start them. There is no key here, so
// every provider is refused before any call: the run must still reach its end and say what was missing.
import { introspectWorkflowInstance } from 'cloudflare:test';
import { env as bindings, type WorkflowStep } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import wranglerText from '../wrangler.jsonc?raw';
import { PROMPT_VERSION } from '../src/agents/setups.ts';
import type { Env } from '../src/env.ts';
import { sec } from '../../../config/providers.json';
import seed from '../../../config/universe.seed.json';
import { AlpacaAssets, AlpacaPrices } from '../src/providers/alpaca.ts';
import { ProviderClient } from '../src/providers/client.ts';
import { ProviderReference } from '../src/providers/reference.ts';
import { SecFacts } from '../src/providers/sec.ts';
import type { Asset, Stored } from '../src/providers/types.ts';
import worker from '../src/index.ts';
import { onD1, onR2, verifyJournal } from '../src/storage/manifest.ts';
import { weekEndBefore } from '../src/pipeline/weekly.ts';
import { counted, onSchedule, startUniverse } from '../src/run/workflow.ts';
import { isDue } from './rehearsal/clock.ts';
import { EVERY_QUARTER } from '../src/intel/workflow.ts';
import { london } from '../src/run/schedule.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB;
/** The real runtime has the real clock, so its runs are for today. */
const TODAY = london(Date.now()).date;
let k = 0;
const account = (): string => `wf${k}`;
beforeEach(async () => {
  k++;
  await DB.batch(['universe_members', 'accounts', 'bars_daily', 'notifications'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await DB.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES (?, 'owner@example.invalid', '2026-01-01T00:00:00.000Z')").bind(account()).run();
});
const member = (): Promise<unknown> => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m', 'v1', 'AAA', 'Alpha', 'us_equity', 'us', 1, '1', '2026-01-01')").run();

test('OPS-041: steps and sleeps count, and the count itself; a second try does not, and a run that fails is counted too', async () => {
  const slept: string[] = [];
  const engine = {
    do: async (_: string, __: unknown, work: (c: { attempt: number }) => Promise<unknown>) => { try { return await work({ attempt: 1 }); } catch { return work({ attempt: 2 }); } }, // tries once more
    sleep: (name: string) => { slept.push(name); return Promise.resolve(); },
  } as unknown as WorkflowStep;
  const count = (id: string): Promise<number | null> => DB.prepare("SELECT items FROM job_runs WHERE step = 'workflow steps' AND run_id = ?").bind(id).first<number>('items');
  let tries = 0;
  expect(await counted({ DB }, engine, 'count-1', async steps => {
    await steps.do('one', () => (++tries === 1 ? Promise.reject(new Error('once')) : Promise.resolve()));
    await steps.sleep('wait', 1000); await steps.sleep('wait again', 1000);
    return 'done';
  })).toBe('done');
  expect([tries, slept, await count('count-1')]).toEqual([2, ['wait', 'wait again'], 4]);
  await expect(counted({ DB }, engine, 'count-2', async steps => { await steps.sleep('wait', 1000); throw new Error('stopped'); })).rejects.toThrow('stopped');
  expect(await count('count-2')).toBe(2);
});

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
  expect(jobs.get('news: dropped')?.note).toMatch(/no_key$/);
  expect([jobs.has('events'), results.some(r => r.note?.includes('finnhub'))]).toEqual([false, false]); // switched off by choice
  expect(jobs.get('technicals')).toMatchObject({ ok: 1 });
  expect(jobs.get('grading')).toMatchObject({ ok: 1 });
  // OPS-041: how many steps it had, itself among them: at least one for each row of a step that went well, and two more to begin.
  const steps = await DB.prepare("SELECT items FROM job_runs WHERE step = 'workflow steps' AND run_id = ?").bind(`daily-${TODAY}`).first<number>('items');
  expect(steps).toBeGreaterThan(new Set(results.filter(r => r.ok).map(r => r.step)).size + 2);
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
  // It fails once: the step is tried again by itself, and the run never hears of it (ARC-001).
  const calendar = vi.spyOn(AlpacaPrices.prototype, 'sessions').mockRejectedValueOnce(new Error('once')).mockImplementation(async () => ({ rows: [{ date: londonDate, opensAt: '', closesAt: new Date(Date.now() + closed).toISOString(), rawId: 'r', fetchedAt: '' }], bad: 0, complete: true }));
  const none = { rows: [], bad: 0, complete: true, unknown: [] };
  const changes = vi.spyOn(AlpacaPrices.prototype, 'changes').mockResolvedValue(none);
  const shares = vi.spyOn(AlpacaPrices.prototype, 'shares').mockImplementation(async (symbols, _start, _end, source) => ({ ...none, missing: [], rows: symbols.map(symbol => ({ symbol, sessionDate: londonDate, open: '1', high: '1', low: '1', close: '1', volume: '1', source, rawId: 'r', fetchedAt: new Date().toISOString() })) }));
  try {
    await using instance = await introspectWorkflowInstance(bindings.DAILY_RUN, id);
    await instance.modify(async m => { await m.disableRetryDelays(); });
    await bindings.DAILY_RUN.create({ id, params: { londonDate } });
    await instance.waitForStatus('complete');
    expect(await instance.getOutput()).toMatchObject({ status: 'degraded' }); // the other providers have no key here
    expect(await DB.prepare("SELECT ok FROM job_runs WHERE run_id = ? AND step = 'prices 1'").bind(`daily-${account()}-${londonDate}`).first('ok')).toBe(1);
    expect(calendar.mock.calls).toHaveLength(2);
    expect((await DB.prepare("SELECT ok, note FROM job_runs WHERE run_id = ? AND step = 'calendar'").bind(`daily-${account()}-${londonDate}`).all()).results).toEqual([{ ok: 1, note: null }]);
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
  const asks = vi.spyOn(ProviderClient.prototype, 'get');
  await using instance = await introspectWorkflowInstance(bindings.BUILD_UNIVERSE, `universe-${TODAY}`);
  await instance.modify(async m => { await m.disableRetryDelays(); });
  await bindings.BUILD_UNIVERSE.create({ id: `universe-${TODAY}`, params: { londonDate: TODAY } });
  await instance.waitForStatus('complete');
  expect(await instance.getOutput()).toEqual({ outcome: 'failed' });
  // Each client of a real build stops at the list's own part of SEC's day (DAT-004).
  expect(new Set(asks.mock.contexts.map(c => (c as ProviderClient).within.sec))).toEqual(new Set([sec.list_per_day]));
  asks.mockRestore();
  expect(await DB.prepare('SELECT ok, note FROM job_runs WHERE id = ?').bind(`universe-${TODAY}`).first()).toEqual({ ok: 0, note: 'could not be built (Error); the one in force stays' });
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM universe_members WHERE valid_to IS NULL').first('n')).toBe(1);
  expect((await DB.prepare("SELECT step, ok, dropped, note FROM job_runs WHERE run_id = ? AND step LIKE '%dropped'").bind(`universe-${TODAY}`).all()).results).toEqual([{ step: 'universe assets: dropped', ok: 0, dropped: 1, note: 'alpaca.assets no_key' }]);
  expect((await DB.prepare("SELECT account_id, title, body FROM notifications WHERE kind = 'universe_refused'").all()).results).toEqual([{ account_id: account(), title: 'The list of names was not renewed', body: 'Building a new list could not be finished. Pentad goes on with the list it has.' }]);
});

test('a renewed list says who changed country; one that would replace too many names is stopped, and the Owner is told why', async () => {
  const coins = seed.coins.filter(c => !seed.exclude_always.includes(c)), kept = { rawId: 'r', fetchedAt: new Date().toISOString() };
  let country = (k: number): string => (k % 2 ? 'DE' : 'US'), cap = (k: number): bigint => BigInt(1000 - k);
  const asset = (symbol: string, exchange: string): Asset & Stored => ({ symbol, name: `${symbol} Inc.`, exchange, tradable: true, fractionable: true, qtyStep: '0.0001', priceStep: '0.01', ...kept });
  const whole = { bad: 0, complete: true };
  const day = <S extends string>(symbol: string, sessionDate: string, volume: bigint, source: S) => ({ symbol, sessionDate, open: '1', high: '1', low: '1', close: '1', volume: String(volume), source, ...kept });
  const spies = [
    vi.spyOn(AlpacaAssets.prototype, 'shares').mockImplementation(async exchange => ({ ...whole, rows: exchange === 'NYSE' ? seed.stocks.map(s => asset(s, exchange)) : [] })),
    vi.spyOn(AlpacaAssets.prototype, 'coins').mockImplementation(async () => ({ ...whole, rows: coins.map(s => asset(s, 'CRYPTO')) })),
    // Finnhub and CoinGecko are switched off (ADR-019), so SEC says where a company is and Alpaca how much of it is traded.
    vi.spyOn(SecFacts.prototype, 'companies').mockImplementation(async symbols => new Map(symbols.map(s => [s, String(seed.stocks.indexOf(s))]))),
    vi.spyOn(SecFacts.prototype, 'company').mockImplementation(async cik => ({ country: country(Number(cik)), sector: 'Technology' })),
    vi.spyOn(ProviderReference.prototype, 'profile').mockRejectedValue(new Error('Finnhub is switched off')), vi.spyOn(ProviderReference.prototype, 'coins').mockRejectedValue(new Error('CoinGecko is switched off')),
    vi.spyOn(AlpacaPrices.prototype, 'shares').mockImplementation(async (symbols, _from, to, source) => ({ ...whole, missing: [], rows: symbols.map(s => day(s, to, cap(seed.stocks.indexOf(s)), source)) })),
    vi.spyOn(AlpacaPrices.prototype, 'coins').mockImplementation(async (symbols, _from, to) => ({ ...whole, missing: [], rows: symbols.map((s, k) => day(s, to, BigInt(1000 - k), 'alpaca_us')) })),
  ];
  const yesterday = london(Date.now() - 86_400_000).date;
  const build = async (id: string, londonDate: string, letIn?: string): Promise<unknown> => {
    await using instance = await introspectWorkflowInstance(bindings.BUILD_UNIVERSE, id);
    await instance.modify(async m => { await m.disableRetryDelays(); });
    await bindings.BUILD_UNIVERSE.create({ id, params: { londonDate, ...(letIn !== undefined && { letIn }) } });
    await instance.waitForStatus('complete');
    return await instance.getOutput();
  };
  const row = (id: string): Promise<unknown> => DB.prepare("SELECT ok, items, note FROM job_runs WHERE run_id = ? AND step = 'universe'").bind(id).first();
  try {
    // The very first list waits for a person, who is told who is not in it.
    expect(await build('renewed-0', yesterday)).toEqual({ outcome: 'refused' });
    expect(await row('renewed-0')).toMatchObject({ ok: 0, note: expect.stringMatching(/^150 names, not in force: the first list waits until it has been read; /) as string });
    expect(await DB.prepare("SELECT title, body FROM notifications WHERE kind = 'universe_first' AND account_id = ?").bind(account()).first()).toEqual({ title: 'The first list of names is ready to read', body: expect.stringMatching(/^150 names\. 1 was left out\. Not a common share: ETN\. No daily run starts before you use this list, on Agents\.$/) as string });
    expect(await DB.prepare('SELECT COUNT(*) AS n FROM universe_members').first('n')).toBe(0);
  } catch (error) { for (const s of spies) s.mockRestore(); throw error; }
  // The list in force: the 100 largest American companies, 30 others and 20 coins, as the figures above rank them.
  const add = (symbol: string, cls: string, grp: string, from: string | null): D1PreparedStatement => DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, country, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, ?2, ?3, 1, ?4, '1', '2026-01-01')").bind(symbol, cls, grp, from);
  await DB.batch([...seed.stocks.flatMap((s, k) => (k < (k % 2 ? 60 : 200) ? [add(s, 'us_equity', k % 2 ? 'global' : 'us', country(k))] : [])), ...coins.slice(0, 20).map(s => add(s, 'crypto', 'crypto', null))]);
  try {
    // Another set of companies is the largest now: too many names would go.
    cap = k => BigInt(k + 1);
    expect(await build('renewed-1', yesterday)).toEqual({ outcome: 'refused' });
    const refused = await row('renewed-1') as { ok: number; note: string }, why = /^refused: (it would replace \d+% of the names, because they are ranked in another way now); the one in force stays; it waits as (\S+); \d+ of 34 coins had a usual day$/.exec(refused.note)?.slice(1);
    expect([refused.ok, why]).toEqual([0, [expect.any(String), expect.any(String)]]);
    expect((await DB.prepare("SELECT body FROM notifications WHERE kind = 'universe_refused' AND account_id = ?").bind(account()).all()).results).toEqual([{ body: `Building a new list was stopped: ${why![0]!}. The new list waits for you on Agents. Pentad goes on with the list it has.` }]);
    expect(await DB.prepare('SELECT COUNT(*) AS n FROM universe_members WHERE valid_to IS NULL AND universe_version = ?').bind('v1').first('n')).toBe(150);
    // The change of the ranking is let through by hand, and by nothing else.
    expect(await build('renewed-2', yesterday, why![1])).toEqual({ outcome: 'saved' });
    expect(await row('renewed-1')).toMatchObject({ ok: 0 }); // the refusal of the same day stays on record beside it
    expect(await row('renewed-2')).toMatchObject({ ok: 1, items: 150, note: `let in by hand: the list ${why![1]!}` });
    expect(await build('renewed-2b', yesterday, '2026-01-01-0000000000000000')).toEqual({ outcome: 'refused' });
    expect(await DB.prepare("SELECT body FROM notifications WHERE title = 'The list of names was not let in'").first('body')).toBe('There is no list of that name: build again and read it. Nothing was changed.');
    // Once only: the next rebuild is ranked the same way, so nothing waits.
    cap = k => BigInt(1000 - k);
    expect(await build('renewed-3', yesterday)).toEqual({ outcome: 'refused' });
    expect(await row('renewed-3')).toMatchObject({ ok: 0, note: expect.stringMatching(/^refused: it would replace \d+% of the names; the one in force stays; \d+ of 34 coins had a usual day$/) as string });
    // The same order, and one company was German and is American now.
    const one = seed.stocks.length - (seed.stocks.length % 2 ? 2 : 1);
    cap = k => BigInt(k + 1); country = k => (k % 2 && k !== one ? 'DE' : 'US');
    expect(await build('renewed-4', yesterday)).toEqual({ outcome: 'saved' });
    expect(await row('renewed-4')).toMatchObject({ ok: 1, items: 150, note: expect.stringContaining(`changed country: ${seed.stocks[one]!}`) as string });
    const words = async (id: string): Promise<{ kind: string; body: string } | null> => DB.prepare("SELECT kind, body FROM notifications WHERE account_id = ? AND title = 'A new list of names is in use' ORDER BY rowid DESC LIMIT 1 OFFSET ?").bind(account(), Number(id)).first();
    // The month's own, and it changed names: told, and nobody is asked whether it was them.
    const largest = [...seed.stocks].reverse().find(s => s !== seed.stocks[one] && country(seed.stocks.indexOf(s)) === 'US')!, before = seed.stocks.indexOf(largest);
    cap = k => BigInt(k === before ? 1 : k + 2);
    expect(await build('renewed-5', yesterday)).toEqual({ outcome: 'saved' });
    expect(await words('0')).toEqual({ kind: 'list_renewed', body: expect.stringMatching(/^The list built on \d+ \w+: 1 in, 1 out\.$/) as string });
    // Asked for in the app: the held name that goes out is counted, and the Owner is asked whether it was them.
    const next = [...seed.stocks].reverse().find(s => ![largest, seed.stocks[one]].includes(s) && country(seed.stocks.indexOf(s)) === 'US')!, gone = seed.stocks.indexOf(next);
    await DB.prepare("INSERT INTO equity_snapshots (id, account_id, taken_at, reason, value_cents, cash_cents, invested_cents, positions_json, created_at) VALUES (?1, ?1, ?2, 'close', 1, 1, 0, ?3, ?2)").bind(account(), new Date().toISOString(), JSON.stringify([{ symbol: next }])).run();
    cap = k => BigInt([before, gone].includes(k) ? 1 : k + 2);
    expect(await build(`universe-asked-${yesterday}-1`, yesterday)).toEqual({ outcome: 'saved' });
    expect(await words('0')).toEqual({ kind: 'list_let_in', body: expect.stringMatching(/^The list built on \d+ \w+: 1 in, 1 out, 1 of them held\. Not you\? Open Pentad and stop all trading\.$/) as string });
    expect([(await words('2'))?.kind, await words('3')]).toEqual(['list_renewed', null]); // `renewed-4`, and nothing for the refused ones
  } finally { for (const s of spies) s.mockRestore(); }
});

const fakeWorkflow = (): { workflow: NonNullable<Env['DAILY_RUN']>; ids: string[]; params: unknown[] } => {
  const ids: string[] = [], params: unknown[] = [];
  return { ids, params, workflow: { create: async ({ id, params: given }: { id: string; params?: unknown }) => { if (ids.includes(id)) throw new Error('taken'); ids.push(id); params.push(given); }, get: async (id: string) => { if (!ids.includes(id)) throw new Error('none'); return {}; } } as unknown as NonNullable<Env['DAILY_RUN']> };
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
  expect(config.triggers.crons).toEqual(['15 20 * * *', '15 21 * * *', '30 6 * * 7', '20 3 * * *', '* * * * *', '*/5 * * * *', EVERY_QUARTER]);
  const all = [config, ...Object.values(config.env)];
  expect(all.map(e => e.workflows.map(w => w.binding))).toEqual(all.map(() => ['DAILY_RUN', 'BUILD_UNIVERSE', 'REPLAY', 'EXPORT_DATABASE']));
  expect(new Set(all.flatMap(e => e.workflows.map(w => w.name))).size).toBe(12); // a name is the account's, not the Worker's
  const daily = fakeWorkflow(), universe = fakeWorkflow(), copies = fakeWorkflow();
  const env = makeEnv({ DATA_SOURCE: 'live', DAILY_RUN: daily.workflow, BUILD_UNIVERSE: universe.workflow, EXPORT_DATABASE: copies.workflow });
  await onSchedule('15 20 * * *', Date.parse('2027-01-02T20:15:00Z'), env);
  await onSchedule('15 21 * * *', Date.parse('2027-01-02T21:15:00Z'), env);
  await onSchedule('30 6 * * 7', Date.parse('2027-01-02T06:30:00Z'), env); // the weekly report has nothing to report on yet
  await onSchedule('20 3 * * *', Date.parse('2027-01-02T03:20:00Z'), env);
  // The evening is told what it was started with: it ends when that is not so any more.
  expect(daily.params).toEqual([{ londonDate: '2027-01-02', settings: 'live fake paper model-small model-large abc123' }]);
  expect([daily.ids, universe.ids, copies.ids]).toEqual([['daily-2027-01-02'], ['universe-2027-01-02'], ['export-2027-01-02']]);
});

test("the month's list and the week's report come on a Saturday by Cloudflare's count, every cron of the config has its work, and an unknown one starts nothing and says so", async () => {
  const { triggers: { crons } } = JSON.parse(wranglerText.replace(/^\s*\/\/.*$/gm, '')) as { triggers: { crons: string[] } }, weekly = crons.filter(c => !c.endsWith(' *'));
  expect(weekly).toHaveLength(1);
  const [minute, hour] = weekly[0]!.split(' ').map(Number), week = Array.from({ length: 7 }, (_, k) => Date.UTC(2027, 1, 1 + k, hour, minute)), due = week.filter(ms => isDue(weekly[0]!, ms));
  expect(due.map(ms => new Date(ms).toISOString())).toEqual(['2027-02-06T06:30:00.000Z']); // the first Saturday of February
  const { workflow, ids } = fakeWorkflow(), env = makeEnv({ DATA_SOURCE: 'live', BUILD_UNIVERSE: workflow });
  for (const ms of week.filter(ms => ms !== due[0])) await expect(onSchedule(weekly[0]!, ms, env)).rejects.toMatchObject({ name: 'NotSaturday' });
  for (const cron of ['30 6 * * 6', '30 6 * * *', '']) await expect(onSchedule(cron, due[0]!, env)).rejects.toMatchObject({ name: 'UnknownCron' });
  expect(ids).toEqual([]);
  // The ones that the Worker's own entry keeps never come here (src/index.ts).
  for (const cron of crons.filter(c => !['* * * * *', '*/5 * * * *', EVERY_QUARTER].includes(c))) expect(['off', 'not now'], cron).toContain(await onSchedule(cron, due[0]!, makeEnv()));
});

test('on sample data a cron starts nothing', async () => {
  const daily = fakeWorkflow();
  await worker.scheduled({ cron: '15 21 * * *', scheduledTime: Date.parse('2026-12-29T21:15:00Z'), noRetry: () => undefined }, makeEnv({ DAILY_RUN: daily.workflow }));
  expect(daily.ids).toEqual([]);
});

test('Saturday writes the report of the week that ended last night, also when the list of names cannot be started', async () => {
  const id = `${account()}sat`;
  await DB.prepare("INSERT INTO trial_segments (id, account_id, started_on, starting_cash_cents, baseline_json, benchmark_basket_json, reason, created_at) VALUES (?1, ?2, '2027-01-04', 1, '{}', '{\"members\":[]}', 'x', 'x')").bind(id, account()).run();
  const broken = { create: async () => { throw new Error('down'); }, get: async () => { throw new Error('down'); } } as unknown as NonNullable<Env['BUILD_UNIVERSE']>;
  await expect(onSchedule('30 6 * * 7', Date.parse('2027-01-16T06:30:00Z'), { ...makeEnv({ DATA_SOURCE: 'live', BUILD_UNIVERSE: broken }), DB, RAW: bindings.RAW })).rejects.toThrow('down');
  expect(await bindings.RAW.head('reports/weekly/2027-01-15.json')).not.toBeNull();
  expect(await DB.prepare("SELECT ok FROM job_runs WHERE step = 'weekly report' AND id = ?").bind(`weekly:${account()}:2027-01-15`).first('ok')).toBe(1);
});

test('a weekly report that is missing is written after the next evening run, once, and one that cannot be written changes nothing of the run', async () => {
  await member();
  const to = weekEndBefore(TODAY), start = new Date(Date.parse(to) - 4 * 86_400_000).toISOString().slice(0, 10);
  await DB.prepare("INSERT INTO trial_segments (id, account_id, started_on, starting_cash_cents, baseline_json, benchmark_basket_json, reason, created_at) VALUES (?1, ?2, ?3, 1, '{}', '{\"members\":[]}', 'x', 'x')").bind(`${account()}late`, account(), start).run();
  const evening = async (id: string): Promise<unknown> => {
    await using instance = await introspectWorkflowInstance(bindings.DAILY_RUN, id);
    await instance.modify(async m => { await m.disableSleeps(); await m.disableRetryDelays(); });
    await bindings.DAILY_RUN.create({ id, params: { londonDate: TODAY } });
    await instance.waitForStatus('complete');
    return await instance.getOutput();
  };
  const rows = async (): Promise<unknown[]> => (await DB.prepare("SELECT ok FROM job_runs WHERE step = 'weekly report' AND run_id = ? ORDER BY rowid").bind(`weekly:${account()}:${to}`).all()).results;
  const put = vi.spyOn(Object.getPrototypeOf(bindings.RAW) as R2Bucket, 'put').mockImplementation(async () => { throw new Error('down'); });
  try {
    expect(await evening('daily-late-1')).toMatchObject({ status: 'degraded' });
    expect(new Set((await rows()).map(r => (r as { ok: number }).ok))).toEqual(new Set([0])); // tried, and each try is on record
  } finally { put.mockRestore(); }
  for (const id of ['daily-late-2', 'daily-late-3']) expect(await evening(id)).toMatchObject({ status: 'degraded' });
  expect((await rows()).filter(r => (r as { ok: number }).ok === 1)).toHaveLength(1);
  expect(await bindings.RAW.head(`reports/weekly/${to}.json`)).not.toBeNull();
}, 60_000);
