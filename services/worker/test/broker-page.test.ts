// `GET /api/broker` (APP-244): one word from a closed list, what the account allows, and nothing that names the account.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { BrokerPage } from '@pentad/shared/schemas';
import { KEYS_REFUSED, NOT_PAPER } from '../src/broker/alpaca.ts';
import { BrokerError } from '../src/broker/broker.ts';
import { reconcile } from '../src/broker/reconcile.ts';
import type { App } from '../src/env.ts';
import { brokerPage } from '../src/routes/broker.ts';
import { cash } from '../src/routes/cash.ts';
import { bench, db, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); await db.prepare('DELETE FROM accounts').run(); });
const ask = (b: Bench | null, path: string, env: object = {}): Promise<Response> => Promise.resolve(new Hono<App>().get('/broker', brokerPage(() => b?.desk ?? null)).get('/cash', cash(() => b?.desk ?? null)).request(path, {}, makeEnv({ DATA_SOURCE: 'live', ...env })));
const read = async (b: Bench | null): Promise<BrokerPage> => BrokerPage.parse(await (await ask(b, '/broker')).json());
const start = async (): Promise<Bench> => {
  const b = await bench();
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  await reconcile(b.desk, b.account);
  return b;
};
const good = (b: Bench, at: string): Promise<unknown> => db.prepare('INSERT INTO broker_rounds (account_id, started_at, good_at) VALUES (?1, ?2, ?2) ON CONFLICT (account_id) DO UPDATE SET good_at = ?2').bind(b.account, at).run();

test('APP-244: a good answer: what the account allows, the buying power of the Cash ledger and the last comparison', async () => {
  const b = await start(), now = b.clock.now;
  expect(await read(b)).toEqual({
    as_of: now, mode: 'paper', sample: false, state: 'ok', answered_at: now, live_locked: true, allows: { trading: true, fractions: true, shorting: false, borrowing: false },
    buying_power_cents: 10_000_000, compared: { state: 'match', compared_at: now, failed_at: null },
  });
  const ledger = await (await ask(b, '/cash')).json<{ buying_power_cents: number }>();
  expect(ledger.buying_power_cents).toBe((await read(b)).buying_power_cents);
});

test('APP-244: each way that it can stand has its word; without an answer nothing is guessed, and the last good one keeps its time', async () => {
  const b = await start(), account = await b.broker.account(), at = '2026-12-29T21:40:00.000Z';
  await good(b, at);
  const like = async (answer: () => Promise<unknown>): Promise<BrokerPage> => { Object.assign(b.broker, { account: answer }); return read(b); };
  for (const [state, error] of [['no_answer', new Error('x')], ['keys_refused', new BrokerError('refused', KEYS_REFUSED)], ['wrong_kind', new BrokerError('refused', NOT_PAPER)]] as const) {
    expect(await like(() => Promise.reject(error))).toMatchObject({ state, answered_at: at, allows: null, buying_power_cents: null });
  }
  expect(await like(async () => ({ ...account, canTrade: false }))).toMatchObject({ state: 'blocked', allows: { trading: false } });
  expect(await like(async () => ({ ...account, noShorting: false }))).toMatchObject({ state: 'not_safe', allows: { shorting: true, borrowing: false } });
  expect(await like(async () => ({ ...account, marginMultiplier: d('2'), fractions: null }))).toMatchObject({ state: 'not_safe', allows: { shorting: false, borrowing: true, fractions: null } });
  expect(await read(null)).toMatchObject({ state: 'not_set_up', answered_at: null, allows: null, buying_power_cents: null, compared: { state: 'match' } });
});

test('APP-244: an answer holds no field for a number or a key: an account that brings one along gives it to nobody', async () => {
  const b = await start(), account = await b.broker.account();
  b.broker.account = async () => ({ ...account, accountNumber: 'PA-made-up', id: 'made-up' });
  const text = JSON.stringify(await (await ask(b, '/broker', { ALPACA_KEY_ID: 'made-up', ALPACA_SECRET_KEY: 'made-up' })).json());
  expect(text).not.toContain('made-up');
  expect(text).not.toContain(b.account); // nor Pentad's own id for it
});
