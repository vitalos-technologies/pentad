// System health (APP-247): five parts, each by itself, in states from a closed list and with the last time each went well.
import { env as bindings } from 'cloudflare:workers';
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { PartState, System } from '@pentad/shared/schemas';
import type { AccountCheck, Check } from '../src/broker/connect.ts';
import type { App } from '../src/env.ts';
import { systemWith } from '../src/routes/system.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

let me = '', made = 0;
const db = bindings.DB, NOW = '2026-12-30T22:00:00.000Z';
const ago = (minutes: number): string => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();
const add = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const stands = (s: AccountCheck['stands'] | null): Check => async () => (s === null ? null : { at: NOW, stands: s });
const live = makeEnv({ DATA_SOURCE: 'live' });
const answer = async (check: Check = stands('ok'), env = live): Promise<System> => System.parse(await (await new Hono<App>().get('/s', systemWith(check)).request('/s', {}, env)).json());
const part = async (name: System['parts'][number]['part'], check?: Check): Promise<[string, string | null]> => { const p = (await answer(check)).parts.find(x => x.part === name)!; return [p.state, p.last_good_at]; };
/** The journal keeps every test's rows, so each test has an account of its own. */
const account = (): Promise<unknown> => { me = `acc${++made}`; return add('accounts', { id: me, owner_email: `${me}@example.invalid`, created_at: ago(9_999 + made) }); };
const evening = async (date: string, steps: Record<string, readonly [ok: number, at: string]>): Promise<void> => {
  const id = `daily-${me}-${date}`;
  await add('runs', { id, account_id: me, london_date: date, universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: ago(1) });
  for (const [step, [ok, at]] of Object.entries(steps)) await add('job_runs', { id: `${id}:${step}`, run_id: id, step, started_at: at, finished_at: at, ok, note: 'https://an.address says SOME_KEY failed', created_at: at });
};
let n = 0;
const compared = (rounds: number, at: string, ok = 1, over = {}): Promise<unknown> => add('job_runs', { id: `r${n++}`, step: 'reconcile', agent: me, started_at: at, finished_at: at, ok, created_at: at, note: ok ? JSON.stringify({ open: false, next_open: '2026-12-31T14:30:00Z', next_close: '2026-12-31T21:00:00Z', held_since: null, coins: false, differences: [], rounds, account: null, ...over }) : null });
const phone = (last: string | null): Promise<unknown> => add('push_subscriptions', { id: `${me}:d`, account_id: me, endpoint: `https://push.example.invalid/${me}`, p256dh: 'p', auth: 'a', created_at: ago(5_000), last_ok_at: last });

beforeEach(async () => { await db.batch([db.prepare('DELETE FROM accounts'), db.prepare('DELETE FROM push_deliveries')]); vi.restoreAllMocks(); serveKeys(); vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(NOW) }); return () => { vi.useRealTimers(); }; });

test('before there is an account nothing is in use, and a database that doesn\'t answer makes nothing look well', async () => {
  expect((await answer(stands(null))).parts.map(p => [p.part, p.state, p.last_good_at])).toEqual(['prices', 'research', 'broker', 'comparison', 'notifications'].map(p => [p, 'off', null]));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const broken = { ...live, DB: { prepare: () => { throw new Error('D1 at https://an.address'); } } as unknown as D1Database };
  expect(new Set((await answer(stands('ok'), broken)).parts.map(p => p.state))).toEqual(new Set(['unknown']));
});

test('prices and research each by its own step of the last evening, with the last time that step went well', async () => {
  await account();
  expect([await part('prices'), await part('research')]).toEqual([['off', null], ['off', null]]);
  await evening('2026-12-29', { 'price check': [1, ago(1_450)], 'research result': [1, ago(1_440)] });
  expect(await part('prices')).toEqual(['ok', ago(1_450)]);
  await evening('2026-12-30', { 'price check': [0, ago(10)], 'research result': [1, ago(5)] });
  expect([await part('prices'), await part('research')]).toEqual([['bad', ago(1_450)], ['ok', ago(5)]]);
  vi.setSystemTime(Date.parse(NOW) + 27 * 3_600_000); // nothing has come since
  expect([await part('prices'), await part('research')]).toEqual([['bad', ago(1_450)], ['late', ago(5)]]);
});
test('an evening that broke off before its prices were looked at is not "not in use"', async () => {
  await account(); await evening('2026-12-30', {});
  expect([await part('prices'), await part('research')]).toEqual([['bad', null], ['bad', null]]);
});

test('the broker: none, well, each thing wrong with its account, a watch that stands still, and an answer that never came', async () => {
  await account();
  expect(await part('broker', stands(null))).toEqual(['off', null]);
  expect(await part('broker')).toEqual(['ok', NOW]);
  await add('broker_rounds', { account_id: me, started_at: ago(30), ended_at: ago(30), good_at: ago(30) });
  for (const s of ['wrong_kind', 'keys_refused', 'blocked', 'not_safe', 'no_answer'] as const) expect(await part('broker', stands(s)), s).toEqual(['bad', ago(30)]);
  expect(await part('broker', () => Promise.reject(new Error('x')))).toEqual(['unknown', null]);
});

test('the comparison: only one that was finished and found nothing is well', async () => {
  await account();
  expect(await part('comparison', stands(null))).toEqual(['off', null]);
  expect(await part('comparison')).toEqual(['unknown', null]);
  await compared(0, ago(20));
  expect(await part('comparison')).toEqual(['ok', ago(20)]); // the market is closed, so none is due
  await compared(1, ago(4));
  expect(await part('comparison')).toEqual(['unknown', ago(20)]); // one round may be a passing thing
  await compared(2, ago(3));
  expect(await part('comparison')).toEqual(['bad', ago(20)]);
  await compared(0, ago(2));
  expect(await part('comparison')).toEqual(['ok', ago(2)]);
  await compared(0, ago(1), 0);
  expect(await part('comparison')).toEqual(['unknown', ago(2)]); // it could not be finished
  await add('switch_events', { id: 's', account_id: me, state: 'on', cause: 'reconciliation', detail: 'x', created_at: ago(1) });
  expect(await part('comparison')).toEqual(['bad', ago(2)]);
});
test('a comparison that is due and does not come is late', async () => {
  await account(); await compared(0, ago(20), 1, { next_open: ago(15) });
  expect(await part('comparison')).toEqual(['late', ago(20)]);
});

test('notifications: no phone, one that was never reached, one that gets them, and one that does not', async () => {
  await account();
  expect(await part('notifications')).toEqual(['off', null]);
  await phone(null);
  expect(await part('notifications')).toEqual(['unknown', null]);
  await db.prepare('UPDATE push_subscriptions SET last_ok_at = ?').bind(ago(60)).run();
  expect(await part('notifications')).toEqual(['ok', ago(60)]);
  await add('push_deliveries', { notification_id: 'n', subscription_id: `${me}:d`, tries: 2, tried_at: ago(5) });
  expect((await part('notifications'))[0]).toBe('ok');
  await db.prepare('UPDATE push_deliveries SET tries = 3').run();
  expect(await part('notifications')).toEqual(['bad', ago(60)]);
});

test('the answer holds the five parts, states of the list and times, and nothing that was stored beside them', async () => {
  await account(); await evening('2026-12-30', { 'price check': [0, ago(10)], 'research result': [0, ago(5)] }); await compared(2, ago(3)); await phone(ago(60));
  const got = await answer(stands('keys_refused'));
  for (const p of got.parts) { expect(Object.keys(p).sort()).toEqual(['last_good_at', 'part', 'state']); expect(PartState.options).toContain(p.state); }
  expect(JSON.stringify(got)).not.toMatch(/https?:|KEY|refused|example|acc\d|daily-/i);
});

test('it is the Owner\'s own: signed out it is closed', async () => {
  expect((await ask('/api/system', { jwt: null })).status).toBe(401);
  expect((await ask('/api/system')).status).toBe(200);
});
