// API-010 and docs/47-api.md section 3, through the sign-in's own neighbours: the key, the body and what the Owner is told.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { ApproveResult, ConfirmResult, SkipResult } from '@pentad/shared/schemas/changes';
import type { Env } from '../../src/env.ts';
import { idempotent } from '../../src/idempotency.ts';
import { proposalChanges } from '../../src/routes/proposal-changes.ts';
import { ask, makeEnv, serveKeys } from '../helpers.ts';
import { EVENING, all, bench, pid, type Bench } from './bench.ts';

beforeEach(() => { vi.restoreAllMocks(); serveKeys(); });

const BODY = { qty: '9.895', limit_price: '414', stop_price: '379.60', max_cost_cents: 409_653 };
const caller = (b: Bench) => {
  const app = new Hono<{ Bindings: Env }>().use('*', idempotent).route('/api/proposals', proposalChanges(() => b.desk));
  return (path: string, body: unknown = {}, key = pid().padEnd(16, 'x')): Promise<Response> =>
    ask(`/api/proposals/${path}`, { app, method: 'POST', headers: { 'idempotency-key': key }, body: JSON.stringify(body), env: makeEnv() });
};

test('approve shows what confirm would send; confirm sends it; the figures are the mockup\'s', async () => {
  const b = await bench(), id = pid(), post = caller(b);
  await b.propose(id);
  const shown = ApproveResult.parse(await (await post(`${id}/approve`)).json());
  expect(shown).toMatchObject({ approved: true, risk: { passed: 5 }, reasons: [], order: {
    symbol: 'NOVA', side: 'buy', order_type: 'limit', time_in_force: 'day', qty: '9.895', limit_price: '414', stop_price: '379.6', max_cost_cents: 409_653,
    cash_before_cents: 10_000_000, cash_after_cents: 9_590_347, market: { open: false, next_open: '2026-12-30T14:30:00Z' } } });
  const sent = ConfirmResult.parse(await (await post(`${id}/confirm`, BODY)).json());
  expect(sent).toMatchObject({ outcome: 'sent', message: 'The broker has this order.', risk: { passed: 5 } });
  expect(await b.broker.openOrders()).toHaveLength(1);
});

test('the same key again gives the first answer; two taps at once send one order', async () => {
  const b = await bench(), id = pid(), post = caller(b), key = `key-${id}`.padEnd(16, 'x');
  await b.propose(id);
  await post(`${id}/approve`);
  const [one, two] = await Promise.all([post(`${id}/confirm`, BODY, key), post(`${id}/confirm`, BODY, key)]);
  expect([one.status, two.status].sort()).toEqual([200, 409]);
  const first = one.status === 200 ? one : two;
  expect(await (await post(`${id}/confirm`, BODY, key)).json()).toEqual(await first.json());
  expect(await b.broker.openOrders()).toHaveLength(1);
  expect(await all('SELECT 1 FROM owner_actions WHERE subject_id = ?', id)).toHaveLength(2);
});

test.each([
  ['no figures', {}], ['a figure missing', { ...BODY, stop_price: undefined }], ['one too many', { ...BODY, side: 'sell' }],
  ['not a number', { ...BODY, qty: '1e3' }], ['too exact', { ...BODY, qty: '9.8950000001' }], ['below zero', { ...BODY, qty: '-9.895' }], ['not JSON', 'x'],
])('a confirmation with %s is refused and nothing is sent', async (_, body) => {
  const b = await bench(), id = pid(), post = caller(b);
  await b.propose(id);
  await post(`${id}/approve`);
  expect((await post(`${id}/confirm`, body)).status).toBe(400);
  expect(await b.broker.openOrders()).toEqual([]);
});

test('what the Owner is told says "Nothing was sent" only when that is known', async () => {
  const say = async (happen: (b: Bench) => Promise<void> | void, body: object = BODY): Promise<string> => {
    const b = await bench(), id = pid(), post = caller(b);
    await b.propose(id);
    await post(`${id}/approve`);
    await happen(b);
    const answer = await (await post(`${id}/confirm`, body)).json<{ message?: string; error?: { message: string } }>();
    return answer.message ?? answer.error!.message;
  };
  expect(await say(() => {}, { ...BODY, max_cost_cents: 409_652 })).toContain('Nothing was sent');
  expect(await say(b => b.insert('switch_events', { id: pid(), account_id: b.account, state: 'on', cause: 'owner', created_at: EVENING }))).toBe('A check failed. Nothing was sent.');
  expect(await say(b => b.broker.misbehave('placeOrder', 'refused'))).toBe('The broker turned this order down.');
  expect(await say(b => b.broker.misbehave('placeOrder', 'lost_request'))).toContain('may have been sent');
  expect(await say(b => { b.broker.misbehave('placeOrder', 'lost_answer'); b.broker.misbehave('getOrder', 'lost_answer'); })).toContain('may have been sent');
});

test('skip, and what cannot be done afterwards', async () => {
  const b = await bench(), id = pid(), post = caller(b);
  await b.propose(id);
  SkipResult.parse(await (await post(`${id}/skip`)).json());
  for (const [path, status] of [[`${id}/approve`, 409], [`${id}/confirm`, 409], ['nothing/approve', 404]] as const) expect((await post(path, BODY)).status).toBe(status);
});

test('in the Worker itself: signed in and with a key only, and with no broker connected nothing is sent', async () => {
  const headers = { 'idempotency-key': 'k'.repeat(16) };
  expect((await ask('/api/proposals/x/confirm', { method: 'POST', jwt: null, headers })).status).toBe(401);
  expect((await ask('/api/proposals/x/confirm', { method: 'POST' })).status).toBe(400);
  const res = await ask('/api/proposals/x/confirm', { method: 'POST', headers, body: JSON.stringify(BODY) });
  expect(res.status).toBe(404); // nothing behind it yet
});
