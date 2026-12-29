// BRK-003, BRK-004, ADR-006: no setting connects a broker, and how its account stands, for the Agents screen and /api/health.
import { Hono } from 'hono';
import { expect, test, vi } from 'vitest';
import { Agents, Health } from '@pentad/shared/schemas';
import { AlpacaReads } from '../../src/broker/alpaca.ts';
import type { BrokerAccount } from '../../src/broker/broker.ts';
import { checking, readerFor, type AccountCheck, type Check } from '../../src/broker/connect.ts';
import type { App } from '../../src/env.ts';
import { agentsWith } from '../../src/routes/agents.ts';
import { healthWith } from '../../src/routes/health.ts';
import { makeEnv } from '../helpers.ts';
import { d } from './market.ts';

const GOOD: BrokerAccount = { mode: 'paper', canTrade: true, noShorting: true, marginMultiplier: d('1'), cashCents: 8_444_220n, equityCents: 10_242_000n };
const env = makeEnv({ DATA_SOURCE: 'live', BROKER: 'alpaca', TRADING_MODE: 'paper' });

test('nothing is asked with any setting, the right ones and both keys included: the lock is in the code', async () => {
  for (const BROKER of ['fake', 'alpaca'] as const) for (const DATA_SOURCE of ['demo', 'recorded', 'live'] as const) for (const TRADING_MODE of ['paper', 'live'] as const) for (const APP_ENV of ['local', 'preview', 'production'] as const) {
    expect(readerFor(makeEnv({ BROKER, DATA_SOURCE, TRADING_MODE, APP_ENV, ALPACA_KEY_ID: 'k', ALPACA_SECRET_KEY: 's', LIVE_UNLOCK: 'x' }))).toBeNull();
  }
  expect(await checking(() => null)(env)).toBeNull();
});

/** The adapter itself, on what Alpaca answers for the account and its settings. */
const answered = async (account: Response, settings: object = { no_shorting: true }): Promise<AccountCheck['stands']> =>
  (await checking(() => new AlpacaReads({ setting: 'alpaca', mode: 'paper', keyId: 'k', secretKey: 's', transport: async r => (r.url.endsWith('configurations') ? Response.json(settings) : account.clone()) }))(env))!.stands;
test('how the account stands, from what Alpaca answers', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const a = { account_number: 'PA0000000000', status: 'ACTIVE', trading_blocked: false, account_blocked: false, trade_suspended_by_user: false, multiplier: '1', cash: '1', equity: '1' };
  expect(await answered(Response.json(a))).toBe('ok');
  expect(await answered(Response.json({ ...a, account_number: '123456789' }))).toBe('wrong_kind');
  expect(await answered(Response.json({ ...a, trading_blocked: true }))).toBe('blocked');
  expect(await answered(Response.json({ ...a, multiplier: '2' }))).toBe('not_safe');
  expect(await answered(Response.json(a), {})).toBe('not_safe');
  for (const status of [401, 403]) expect(await answered(new Response('{}', { status }))).toBe('keys_refused');
  for (const reply of [new Response('{}', { status: 500 }), new Response('<html>'), Response.json({})]) expect(await answered(reply)).toBe('no_answer');
});

test('a good answer counts for a minute, and after any other one the next look asks again', async () => {
  let now = Date.parse('2026-12-29T09:00:00Z');
  const account = vi.fn<() => Promise<BrokerAccount>>().mockResolvedValue(GOOD), check = checking(() => ({ account }), () => now);
  expect(await check(env)).toEqual({ at: '2026-12-29T09:00:00.000Z', stands: 'ok' });
  now += 59_999;
  expect(await check(env)).toEqual({ at: '2026-12-29T09:00:00.000Z', stands: 'ok' });
  expect(account).toHaveBeenCalledTimes(1);
  now += 1;
  account.mockRejectedValueOnce(new Error('x'));
  expect(await check(env)).toEqual({ at: '2026-12-29T09:01:00.000Z', stands: 'no_answer' });
  expect((await check(env))!.stands).toBe('ok'); // the same moment, asked again
  expect(account).toHaveBeenCalledTimes(3);
});

const stands = (s: AccountCheck['stands'] | null): Check => async () => (s === null ? null : { at: '2026-12-29T09:00:00.000Z', stands: s });
test('health says how the account stands: what is wrong with it is a problem, its silence only a warning, and no figure is in it', async () => {
  const health = async (check: Check): Promise<Health> => Health.parse(await (await new Hono<App>().get('/h', healthWith(check)).request('/h', {}, env)).json());
  expect(await health(stands(null))).toMatchObject({ ok: true, broker_account: null, problems: [] });
  expect(await health(stands('ok'))).toMatchObject({ ok: true, broker_account: 'ok', problems: [], warnings: [] });
  expect(await health(stands('no_answer'))).toMatchObject({ ok: true, broker_account: 'no_answer', problems: [], warnings: ['Alpaca did not answer for the account'] });
  for (const s of ['wrong_kind', 'keys_refused', 'blocked', 'not_safe'] as const) expect(await health(stands(s)), s).toMatchObject({ ok: false, broker_account: s, problems: [expect.any(String)] });
  const text = JSON.stringify(await health(checking(() => ({ account: () => Promise.resolve(GOOD) }))));
  expect(text).toContain('"broker_account":"ok"');
  expect(text).not.toMatch(/8444220|84442|10242000|102420/);
});

test('Agents: "Connected" is the account\'s own answer, and each thing wrong has its reason', async () => {
  const broker = async (check: Check): Promise<Agents['broker']> => Agents.parse(await (await new Hono<App>().get('/a', agentsWith(check)).request('/a', {}, env)).json()).broker;
  expect(await broker(stands(null))).toEqual({ set_up: false, connected: false, reason: 'Not set up yet', answered_at: null });
  expect(await broker(stands('ok'))).toEqual({ set_up: true, connected: true, reason: null, answered_at: '2026-12-29T09:00:00.000Z' });
  for (const [s, reason] of [['wrong_kind', 'This is not a paper account'], ['keys_refused', 'Alpaca refused the keys'], ['blocked', 'Alpaca has blocked this account'], ['not_safe', 'This account may sell short or borrow'], ['no_answer', 'Alpaca did not answer']] as const) {
    expect(await broker(stands(s))).toEqual({ set_up: true, connected: false, reason, answered_at: null });
  }
});
