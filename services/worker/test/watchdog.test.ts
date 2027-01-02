// The watchdog (OPS-001, OPS-002): each signal's good and bad side, what is told and how often, and who watches the watchdog.
import trading from '../../../config/trading.json';
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { Agents, Health } from '@pentad/shared/schemas';
import { everyMinute } from '../src/broker/cron.ts';
import { turnOn } from '../src/broker/switch.ts';
import type { Env } from '../src/env.ts';
import { lookedWell, notNormal, readSignals, stands, watchTheWatchdog, watchdog } from '../src/ops/watchdog.ts';
import worker from '../src/index.ts';
import { runIdOf } from '../src/run/end.ts';
import { all } from './broker/bench.ts';
import { ask, makeEnv, serveKeys, noExports } from './helpers.ts';

const db = bindings.DB, A = 'acc', live = (over: Partial<Env> = {}): Env => makeEnv({ DATA_SOURCE: 'live', ...over });
const put = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const told = async (): Promise<string[]> => (await all<{ t: string }>("SELECT title || ': ' || body AS t FROM notifications ORDER BY rowid")).map(r => r.t);
const state = async (name: string): Promise<string | undefined> => (await stands(db)).signals[name as 'run']?.state;
const look = (at: string, e = live()): Promise<void> => watchdog(e, at);

let n = 0;
const member = (from: string): Promise<unknown> => put('universe_members', { id: `m${++n}`, universe_version: `v${n}`, symbol: `S${n}`, name: 'x', asset_class: 'us_equity', grp: 'us', rank: 1, qty_step: '1', valid_from: from, valid_to: null });
const run = async (date: string, ...events: [status: string, at: string][]): Promise<string> => {
  const id = runIdOf(A, date);
  await put('runs', { id, account_id: A, london_date: date, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: `${date}T21:15:00.000Z` });
  for (const [status, at] of events) await put('run_events', { id: `${id}:${status}`, run_id: id, status, note: null, created_at: at });
  return id;
};
const finished = (date: string, status = 'complete'): Promise<string> => run(date, ['running', `${date}T21:15:01.000Z`], [status, `${date}T21:40:00.000Z`]);

// Each test has days of its own year, because the journal keeps every row.
let year = 2030;
const day = (md: string): string => `${year}-${md}`;
beforeEach(async () => {
  year++;
  await noExports(db);
  await db.batch(['signals', 'notifications', 'accounts', 'broker_rounds'].map(t => db.prepare(`DELETE FROM ${t}`)));
  await put('accounts', { id: A, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00.000Z' });
});

test('a run that has not started by 21:25 UK is told once, in summer time too, and not a minute early', async () => {
  await member('2030-01-01');
  for (const [date, early, late] of [[day('01-05'), '21:24', '21:25'], [day('07-05'), '20:24', '20:25']] as const) { // July: an hour ahead of UTC
    await db.prepare('DELETE FROM notifications').run();
    await finished(new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10));
    await look(`${date}T${early}:00.000Z`);
    expect([await state('run'), await told()], date).toEqual(['ok', []]);
    await look(`${date}T${late}:00.000Z`);
    await look(`${date}T21:55:00.000Z`);
    expect([await state('run'), await told()], date).toEqual(['bad', ['Daily run incomplete: It had not started by 21:25 UK.']]);
  }
});

test('a run still going at 22:15 UK is told once; one that ends in time, or late, is not told twice', async () => {
  await member('2030-01-01');
  const date = day('01-05'), id = await run(date, ['running', `${date}T21:15:01.000Z`]);
  await look(`${date}T22:14:00.000Z`);
  expect([await state('run'), await told()]).toEqual(['ok', []]);
  await look(`${date}T22:15:00.000Z`);
  await look(`${date}T22:20:00.000Z`);
  expect([await state('run'), await told()]).toEqual(['bad', ['Daily run incomplete: It had not finished by 22:15 UK.']]);
  await put('run_events', { id: `${id}:complete`, run_id: id, status: 'complete', note: null, created_at: `${date}T22:30:00.000Z` });
  await look(`${date}T22:35:00.000Z`);
  expect([await state('run'), (await told()).length]).toEqual(['ok', 1]);
});

test('a failed run stands as bad until the next one, and says so nowhere twice: the run told it itself', async () => {
  await member('2030-01-01');
  await finished(day('01-05'), 'failed');
  await look(day('01-06T09:00:00.000Z'));
  expect([await state('run'), await told()]).toEqual(['bad', []]);
  await finished(day('01-06'));
  await look(day('01-06T21:45:00.000Z'));
  expect(await state('run')).toBe('ok');
});

test('prices, the budget and the providers are judged once for each run that ended', async () => {
  await member('2030-01-01');
  const verdicts = async (id: string, none: number): Promise<void> => { for (let k = 0; k < 20; k++) await put('verdicts', { id: `${id}-${k}`, run_id: id, symbol: `S${k}`, check_name: 'technicals', signal: 'none', label: k < none ? 'No data' : 'Above', created_at: day('01-01T00:00:00.000Z') }); };
  const fetched = (provider: string, status: number, at: string): Promise<unknown> => put('raw_fetches', { id: `f${++n}`, provider, endpoint: 'e', params_hash: 'h', status, bytes: 1, r2_key: null, fetched_at: at });
  const one = await finished(day('01-05'));
  await verdicts(one, 2); // exactly a tenth is not more than a tenth
  await fetched('finnhub', 500, day('01-05T21:20:00.000Z')); await fetched('sec', 500, day('01-05T21:20:00.000Z')); await fetched('fred', 500, day('01-05T21:20:00.000Z'));
  await look(day('01-05T21:45:00.000Z'));
  expect([await state('quality'), await state('spend'), await state('providers')]).toEqual(['ok', 'ok', 'ok']); // once is no pattern
  const two = await finished(day('01-06'));
  await verdicts(two, 3);
  await put('agent_calls', { id: `c${++n}`, run_id: two, symbol: null, agent: 'manager', model: 'm', prompt_version: 'p', sheet_hash: 'h', outcome: 'skipped_budget', created_at: day('01-06T21:30:00.000Z') });
  await fetched('finnhub', 429, day('01-06T21:20:00.000Z')); await fetched('sec', 200, day('01-06T21:20:00.000Z')); await fetched('sec', 500, day('01-06T21:21:00.000Z'));
  await look(day('01-06T21:45:00.000Z'));
  expect([await state('quality'), await state('spend'), await state('providers')]).toEqual(['bad', 'bad', 'bad']);
  // The same run is not counted again: five minutes later nothing of it is read.
  const read = vi.spyOn(db, 'prepare');
  await look(day('01-06T21:50:00.000Z'));
  expect(read.mock.calls.filter(([sql]) => /FROM (verdicts|raw_fetches|agent_calls)\b/.test(sql))).toEqual([]);
  read.mockRestore();
  expect(await state('quality')).toBe('bad');
  await verdicts(await finished(day('01-07')), 0);
  await fetched('finnhub', 200, day('01-07T21:20:00.000Z'));
  await look(day('01-07T21:45:00.000Z'));
  expect([await state('quality'), await state('spend'), await state('providers')]).toEqual(['ok', 'ok', 'ok']);
});

test('an evening that costs more than an ordinary one ever does is told, long before the limit stops it', async () => {
  await member('2030-01-01');
  const tell = trading.budgets.AI_DAILY_TELL_USD * 1_000_000, spent = (date: string, micro: number): Promise<unknown> => put('ai_spend', { id: `s${++n}`, london_date: day(date), model: 'm', reserved_micro: micro, created_at: day(`${date}T21:20:00.000Z`) });
  expect(trading.budgets.AI_DAILY_TELL_USD).toBeLessThan(trading.budgets.AI_DAILY_BUDGET_USD);
  await finished(day('01-05'));
  await spent('01-05', tell - 1); await spent('01-05', 1); await spent('01-04', tell); // exactly at the line, and another day's calls
  await look(day('01-05T21:45:00.000Z'));
  expect(await state('spend')).toBe('ok');
  await finished(day('01-06'));
  await spent('01-06', tell); await spent('01-06', 1);
  await look(day('01-06T21:45:00.000Z'));
  expect(await state('spend')).toBe('bad');
});

test('one look that fails leaves the others standing, and says that it could not be made', async () => {
  await member('2030-01-01');
  await finished(day('01-05'));
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined), prepare = db.prepare.bind(db);
  const broken = vi.spyOn(db, 'prepare').mockImplementation(sql => { if (sql.includes('FROM switch_events')) throw new Error('secret words'); return prepare(sql); });
  await look(day('01-05T21:45:00.000Z'));
  broken.mockRestore();
  expect([await state('run'), await state('stops'), await state('orders')]).toEqual(['ok', 'unknown', 'ok']);
  expect(said.mock.calls.flat().join()).not.toContain('secret words');
  said.mockRestore();
});

test('a watchdog that is late is told by the other cron, once for each time it stops', async () => {
  const at = (m: string): string => day(`01-05T${m}:00.000Z`);
  await look(at('10:00'));
  expect(await watchTheWatchdog(db, at('10:15'))).toBe(false);
  expect(await watchTheWatchdog(db, at('10:16'))).toBe(true);
  expect(await watchTheWatchdog(db, at('10:40'))).toBe(true);
  expect(await told()).toHaveLength(1);
  await look(at('10:45'));
  expect(await watchTheWatchdog(db, at('10:46'))).toBe(false);
  expect(await watchTheWatchdog(db, at('11:30'))).toBe(true);
  expect(await told()).toHaveLength(2);
});

test('a watchdog that never once finished is told as well, 15 minutes after it was due: from its table or from the account, whichever is newer', async () => {
  const notNormalNow = async (now: string): Promise<string[]> => notNormal((await readSignals(db).all<Parameters<typeof notNormal>[0][number]>()).results, Date.parse(now));
  const quarter = async (from: string): Promise<void> => {
    const at = (minutes: number): string => new Date(Date.parse(from) + minutes * 60_000).toISOString();
    expect([await watchTheWatchdog(db, at(15)), await notNormalNow(at(15))]).toEqual([false, []]);
    expect([await watchTheWatchdog(db, at(16)), await notNormalNow(at(16))]).toEqual([true, ['watchdog']]);
    expect(await watchTheWatchdog(db, at(30))).toBe(true);
    expect(await told()).toEqual(['Pentad is not watching itself: The check of the daily run, the orders and the stops has not worked for 15 minutes. Stop-losses at Alpaca stay in place.']);
  };
  // An account far older than the table: a deploy that brings the watchdog to a database in use is no alarm.
  const [came] = await all<{ at: string }>("SELECT applied_at AS at FROM d1_migrations WHERE name LIKE '%_signals.sql'");
  await quarter(`${came!.at.replace(' ', 'T')}Z`);
  // The first account made long after the deploy.
  await db.batch(['notifications', 'accounts'].map(t => db.prepare(`DELETE FROM ${t}`)));
  expect(await watchTheWatchdog(db, day('01-04T10:00:00.000Z'))).toBe(false);
  await put('accounts', { id: A, owner_email: 'owner@example.invalid', created_at: day('01-05T10:00:00.000Z') });
  await quarter(day('01-05T10:00:00.000Z'));
  await look(day('01-05T10:31:00.000Z'));
  expect([await watchTheWatchdog(db, day('01-05T10:32:00.000Z')), (await notNormalNow(day('01-05T10:32:00.000Z'))).includes('watchdog')]).toEqual([false, false]);
});

test('health and the Agents screen show how it stands, without a name that is held', async () => {
  serveKeys();
  await member('2030-01-01');
  await finished(day('01-05'), 'failed');
  await turnOn(db, A, 'no_stop', 'NOVA had no working stop-loss for 10 minutes.', day('01-05T22:00:00.000Z'));
  const now = new Date().toISOString();
  await look(now);
  const res = await (await ask('/api/health', { env: live() })).text(), health = Health.parse(JSON.parse(res));
  expect(health.signals).toMatchObject({ stops: { state: 'bad', since: now }, reconciliation: { state: 'ok' } });
  expect(health.watched_at).toBe(now);
  expect(res).not.toContain('NOVA');
  expect(Agents.parse(await (await ask('/api/agents', { env: live() })).json()).not_normal).toContain('stops');
  await db.prepare("UPDATE signals SET state = 'ok', checked_at = '2026-01-01T00:00:00.000Z'").run();
  expect(Agents.parse(await (await ask('/api/agents', { env: live() })).json()).not_normal).toEqual(['watchdog']);
});

test('without an account it looks at nothing and tells nothing, and that it runs still shows', async () => {
  await db.prepare('DELETE FROM accounts').run();
  await look(day('01-05T10:00:00.000Z'));
  expect(await stands(db)).toMatchObject({ signals: {}, watchedAt: day('01-05T10:00:00.000Z') });
  expect(await watchTheWatchdog(db, day('01-05T11:00:00.000Z'))).toBe(true);
  expect(await told()).toEqual([]);
});

test('on sample data only the round is looked at, and nothing is told', async () => {
  await look(day('01-05T22:30:00.000Z'), makeEnv());
  expect([Object.keys((await stands(db)).signals), await told()]).toEqual([['round'], []]);
  await everyMinute(makeEnv(), null);
});

test('no export that can be restored for 36 hours is bad; before the first one the age of the account counts', async () => {
  await member('2030-01-01');
  await db.prepare('UPDATE accounts SET created_at = ?').bind(day('01-05T00:00:00.000Z')).run();
  const looked = async (at: string): Promise<string | undefined> => { await look(day(at)); return state('backups'); };
  expect([await looked('01-06T12:00:00.000Z'), await looked('01-06T12:01:00.000Z')]).toEqual(['ok', 'bad']);
  const job = (id: string, at: string, ok: number): Promise<unknown> => put('job_runs', { id, run_id: id, step: 'export', started_at: at, finished_at: at, ok, created_at: at });
  await job(`export-${year}-1`, day('01-07T03:21:00.000Z'), 1);
  // One that cannot be restored is none.
  await job(`export-${year}-2`, day('01-08T03:21:00.000Z'), 0);
  expect([await looked('01-08T15:20:00.000Z'), await looked('01-08T15:22:00.000Z')]).toEqual(['ok', 'bad']);
  expect(await told()).not.toContainEqual(expect.stringMatching(/copy|export/i));
});

test('an order the broker has not said a word about for five minutes is told once: a share in market hours, a coin always', async () => {
  const mine = `orders-${year}`, at = (time: string): string => day(`01-05T${time}.000Z`), about = (id: string): string => `${mine}-${id}`;
  await db.prepare('UPDATE accounts SET id = ?').bind(mine).run();
  const order = async (id: string, symbol: string, status: string | null): Promise<void> => {
    await put('orders', { id: about(id), account_id: mine, client_order_id: about(id), broker: 'fake', mode: 'paper', symbol, side: 'sell', purpose: 'external', order_type: 'market', time_in_force: 'day', qty: '1', created_at: at('15:00:00') });
    if (status) await put('order_events', { id: `${about(id)}-e`, order_id: about(id), status, created_at: at('15:00:00') });
  };
  const market = (open: boolean, time: string): Promise<unknown> => put('job_runs', { id: about(`round-${time}`), run_id: null, step: 'reconcile', agent: mine, started_at: at(time), finished_at: at(time), ok: 1, note: JSON.stringify({ open }), created_at: at(time) });
  const silent = async (): Promise<string[]> => (await told()).filter(x => x.startsWith('No answer')); // the round over the orders rings by itself
  await market(true, '15:00:00');
  await order('share', 'NOVA', 'created');
  await order('heard', 'WHOL', 'accepted'); // it said something
  await look(at('15:04:59'));
  expect([await state('orders'), await silent()]).toEqual(['ok', []]);
  await look(at('15:05:00'));
  expect(await state('orders')).toBe('bad');
  await look(at('15:10:00'));
  const words = (symbol: string): string => `No answer about your ${symbol} order: Alpaca has not answered for 5 minutes. Look in Alpaca's own app before you order it again.`;
  expect([await state('orders'), await silent()]).toEqual(['bad', [words('NOVA')]]);
  await market(false, '15:11:00');
  await look(at('15:11:30'));
  expect(await state('orders')).toBe('ok'); // the market is shut
  // A coin's market never shuts; one that was never heard of, and one that is not known, count alike.
  await order('coin', 'COIN/USD', null);
  await order('lost', 'BASE/USD', 'unknown');
  await look(at('15:16:00'));
  expect([await state('orders'), (await silent()).slice(1).sort()]).toEqual(['bad', [words('BASE/USD'), words('COIN/USD')]]);
  for (const id of ['share', 'coin', 'lost']) await put('order_events', { id: `${about(id)}-end`, order_id: about(id), status: 'filled', created_at: at('15:17:00') });
  await look(at('15:21:00'));
  expect([await state('orders'), (await silent()).length]).toEqual(['ok', 3]);
});

test('a fault in the newest export is bad until a look finds none; so are two weekly looks that did not come', async () => {
  await member('2030-01-01');
  await db.prepare('UPDATE accounts SET created_at = ?').bind(day('01-05T00:00:00.000Z')).run();
  const job = (id: string, step: string, at: string, ok: number): Promise<unknown> => put('job_runs', { id, run_id: id, step, started_at: at, finished_at: at, ok, created_at: at });
  const looked = async (at: string): Promise<string | undefined> => { await job(`export-${at}`, 'export', day(at), 1); await look(day(at)); return state('backups'); };
  expect([await looked('01-20T00:00:00.000Z'), await looked('01-20T00:01:00.000Z')]).toEqual(['ok', 'bad']); // never looked at
  const check = (on: string, ok: number): Promise<unknown> => job(`export-check-${year}-${on}`, 'export check', day(`${on}T03:21:00.000Z`), ok);
  await check('01-21', 0); expect(await looked('01-21T04:00:00.000Z')).toBe('bad');
  await check('01-22', 1); expect(await looked('01-22T04:00:00.000Z')).toBe('ok');
  expect([await looked('02-06T03:21:00.000Z'), await looked('02-06T03:22:00.000Z')]).toEqual(['ok', 'bad']);
});

test('OPS-001: the two timers themselves: the five-minute one looks, and the every-minute one tells when that has stopped', async () => {
  serveKeys(); // nothing outside is asked
  const e = live(), cron = (name: string, time: string): Promise<unknown> => worker.scheduled({ cron: name, scheduledTime: Date.parse(day(`01-05T${time}.000Z`)), noRetry: () => undefined }, e).then(() => null, () => null);
  const late = async (): Promise<number> => (await told()).filter(t => t.startsWith('Pentad is not watching itself')).length;
  await cron('*/5 * * * *', '10:00:00');
  expect((await stands(db)).watchedAt).toBe(day('01-05T10:00:00.000Z'));
  await cron('* * * * *', '10:15:00');
  expect(await late()).toBe(0);
  await cron('* * * * *', '10:16:00');
  expect(await late()).toBe(1);
  await cron('*/5 * * * *', '10:20:00'); // it works again
  await cron('* * * * *', '10:21:00');
  expect(await late()).toBe(1);
});

test('ADR-028: money that does not agree is told once a night and names no figure; a comparison that failed is only not normal; an old one says nothing', async () => {
  const night = (md: string, ok: number, note: string | null): Promise<unknown> => put('job_runs', { id: `money-agrees-${day(md)}`, run_id: 'x', step: 'money agrees', started_at: `${day(md)}T03:20:00.000Z`, finished_at: `${day(md)}T03:20:00.000Z`, ok, items: 9, dropped: 0, cost_micro_usd: 0, note, created_at: `${day(md)}T03:20:00.000Z` });
  const said = async (at: string): Promise<unknown> => { await look(day(at)); return [await state('money'), (await told()).filter(t => !t.startsWith('Daily run'))]; }, line = 'Two amounts in Pentad do not agree: The nightly check found a screen that differs from another one or from the records. Trading goes on as before.';
  // An account of its own: one that another test has stopped already cannot be stopped again.
  await db.prepare('DELETE FROM accounts').run();
  await put('accounts', { id: 'acc-money', owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00.000Z' });
  expect(await said('01-05T03:15:00.000Z')).toEqual(['off', []]);
  await night('01-05', 1, '{"differs":[]}');
  expect(await said('01-05T03:25:00.000Z')).toEqual(['ok', []]);
  await night('01-06', 0, '{"differs":["26"]}');
  expect([await said('01-06T03:25:00.000Z'), await said('01-06T23:55:00.000Z')]).toEqual([['bad', [line]], ['bad', [line]]]);
  await night('01-07', 0, '{"differs":["26"]}');
  expect(await said('01-07T03:25:00.000Z')).toEqual(['bad', [line, line]]);
  await night('01-08', 0, null);
  expect(await said('01-08T03:25:00.000Z')).toEqual(['unknown', [line, line]]);
  expect(await said('01-09T05:20:00.001Z')).toEqual(['off', [line, line]]);
  expect(await all("SELECT 1 FROM switch_events WHERE account_id = 'acc-money'")).toEqual([]); // it stops nothing
});

test('OPS-002: a signal that could not be looked at stands in the line on Agents, as a bad one does; one that is well or off does not', () => {
  const at = day('01-05T10:00:00.000Z'), row = (name: string, state: 'ok' | 'bad' | 'off' | 'unknown') => ({ name, state, at });
  expect(notNormal([row('stops', 'unknown'), row('run', 'bad'), row('orders', 'ok'), row('spend', 'off'), row('watchdog', 'ok')], Date.parse(at))).toEqual(['run', 'stops']);
});

test('OPS-001: the look at the live version: nothing before the first, not normal after three hours without one, told after twelve and once a day', async () => {
  const said = async (md: string): Promise<unknown> => { await look(day(md)); return [await state('live_version'), (await told()).filter(t => t.startsWith('Pentad was not checked from outside')).length]; };
  expect(await said('01-05T10:00:00.000Z')).toEqual(['off', 0]);
  await lookedWell(db, day('01-05T10:00:00.000Z')).run();
  expect([await said('01-05T13:00:00.000Z'), await said('01-05T13:00:01.000Z'), await said('01-05T22:00:00.000Z')]).toEqual([['ok', 0], ['bad', 0], ['bad', 0]]);
  expect([await said('01-05T22:00:01.000Z'), await said('01-05T23:55:00.000Z'), await said('01-06T00:05:00.000Z'), await said('01-06T20:00:00.000Z')]).toEqual([['bad', 1], ['bad', 1], ['bad', 2], ['bad', 2]]);
  await lookedWell(db, day('01-06T20:01:00.000Z')).run();
  expect(await said('01-06T20:05:00.000Z')).toEqual(['ok', 2]);
  // At most once a minute.
  const kept = (): Promise<string | null> => db.prepare("SELECT checked_at AS at FROM signals WHERE name = 'live_look'").first<string>('at');
  await lookedWell(db, day('01-06T20:01:59.000Z')).run(); expect(await kept()).toBe(day('01-06T20:01:00.000Z'));
  await lookedWell(db, day('01-06T20:02:00.000Z')).run(); expect(await kept()).toBe(day('01-06T20:02:00.000Z'));
  expect((await stands(db)).signals).not.toHaveProperty('live_look'); // only its own mark, and no signal
});
