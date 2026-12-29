// API-010 and docs/47-api.md section 3, through the sign-in's own neighbours: the key, the body and what the Owner is told.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { ApproveResult, ConfirmResult, SkipResult } from '@pentad/shared/schemas/changes';
import { deskFor } from '../../src/broker/desk.ts';
import type { App } from '../../src/env.ts';
import { idempotent } from '../../src/idempotency.ts';
import { proposalChanges } from '../../src/routes/proposal-changes.ts';
import { ask, makeEnv, serveKeys } from '../helpers.ts';
import { ownPhone, tapping } from '../passkeys.ts';
import { EVENING, all, bench, db, pid, type Bench } from './bench.ts';

// The limit of ten changes a minute has its own test (api.test.ts). Here it would only count the tests.
beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await db.prepare('DELETE FROM idempotency_keys').run(); });

const BODY = { qty: '9.895', limit_price: '414', stop_price: '379.60', max_cost_cents: 409_653 };
const ORIGIN = 'https://pentad-preview.example.workers.dev';
const caller = (b: Bench, signedIn: Date | null = new Date()) => {
  const app = new Hono<App>().use('*', async (c, next) => { if (signedIn) c.set('tokenIssuedAt', signedIn); await next(); }).use('*', idempotent).route('/api/proposals', proposalChanges(() => b.desk));
  return tapping((path, body = {}, key = pid().padEnd(16, 'x')) =>
    ask(`/api/proposals/${path}`, { app, method: 'POST', headers: { 'idempotency-key': key, origin: ORIGIN }, body: JSON.stringify(body), env: makeEnv() }), () => ownPhone(db, makeEnv().RAW, b.account, ORIGIN));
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

test('two taps at once and a later repeat, with one key or with new ones: one order, and each answer names it', async () => {
  for (const oneKey of [true, false]) {
    const b = await bench(), id = pid(), post = caller(b), key = (): string | undefined => (oneKey ? `key-${id}`.padEnd(16, 'x') : undefined);
    await b.propose(id);
    await post(`${id}/approve`);
    const send = async (): Promise<ConfirmResult> => ConfirmResult.parse(await (await post(`${id}/confirm`, BODY, key())).json());
    const [one, two] = await Promise.all([send(), send()]), later = await send();
    expect(new Set([one.order_id, two.order_id, later.order_id]).size).toBe(1);
    expect(later).toMatchObject({ outcome: 'sent', order_id: expect.any(String) });
    expect(await b.broker.openOrders()).toHaveLength(1);
  }
});

test('SEC-010: a sign-in older than a day, or of unknown age, decides nothing', async () => {
  const b = await bench(), id = pid();
  await b.propose(id);
  const day = 24 * 3_600_000;
  for (const signedIn of [new Date(Date.now() - day - 60_000), null]) for (const what of ['approve', 'confirm', 'skip']) expect((await caller(b, signedIn)(`${id}/${what}`, BODY)).status).toBe(401);
  expect(await all('SELECT 1 FROM owner_actions WHERE subject_id = ?', id)).toEqual([]);
  expect((await caller(b, new Date(Date.now() - day + 60_000))(`${id}/approve`)).status).toBe(200);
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
  expect(await all('SELECT action, subject_kind AS kind FROM owner_actions WHERE subject_id = ?', id)).toEqual([{ action: 'skip', kind: 'proposal' }]);
  for (const [path, status] of [[`${id}/approve`, 409], [`${id}/confirm`, 409], ['nothing/approve', 404]] as const) expect((await post(path, BODY)).status).toBe(status);
});

test('in the Worker itself: signed in and with a key only, and with no broker connected nothing is sent', async () => {
  const headers = { 'idempotency-key': 'k'.repeat(16), origin: ORIGIN };
  expect((await ask('/api/proposals/x/confirm', { method: 'POST', jwt: null, headers })).status).toBe(401);
  expect((await ask('/api/proposals/x/confirm', { method: 'POST', headers: { origin: ORIGIN } })).status).toBe(400);
  expect((await ask('/api/proposals/x/confirm', { method: 'POST', headers: { 'idempotency-key': 'k'.repeat(16), origin: 'https://example.invalid' } })).status).toBe(403);
  const res = await ask('/api/proposals/x/confirm', { method: 'POST', headers, body: JSON.stringify(BODY) });
  expect([res.status, deskFor(makeEnv())]).toEqual([404, null]); // passed on to the sample answers, which do not know it
});

test('with every setting as it would be with the real broker on, none can be reached', async () => {
  const env = makeEnv({ BROKER: 'alpaca', DATA_SOURCE: 'live' });
  for (const what of ['approve', 'confirm']) {
    const res = await ask(`/api/proposals/x/${what}`, { method: 'POST', headers: { 'idempotency-key': 'k'.repeat(16), origin: ORIGIN }, body: JSON.stringify(BODY), env });
    expect([res.status, deskFor(env)]).toEqual([503, null]);
  }
  for (const [input] of vi.mocked(fetch).mock.calls) expect(String(input instanceof Request ? input.url : input)).not.toContain('alpaca');
});
