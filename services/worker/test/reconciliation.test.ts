// `GET /api/reconciliation` (APP-239): the last comparison that finished, what it found, and nothing that changes anything.
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Reconciliation } from '@pentad/shared/schemas';
import { reconcile } from '../src/broker/reconcile.ts';
import type { App } from '../src/env.ts';
import { reconciliation } from '../src/routes/reconciliation.ts';
import { bench, db, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv } from './helpers.ts';

const START = '2026-12-29T21:46:00.000Z';
beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(START) }); await db.prepare('DELETE FROM accounts').run(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const read = async (b: Bench | null): Promise<Reconciliation> => Reconciliation.parse(await (await new Hono<App>().get('/r', reconciliation(() => b?.desk ?? null)).request('/r', {}, makeEnv({ DATA_SOURCE: 'live' }))).json());
const start = async (): Promise<Bench> => {
  const b = await bench(START);
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  return b;
};
const compare = async (b: Bench): Promise<string> => {
  b.clock.now = new Date(Date.parse(b.clock.now) + 60_000).toISOString(); vi.setSystemTime(new Date(b.clock.now));
  await reconcile(b.desk, b.account);
  return b.clock.now;
};
const none = { side: null, price: null, qty: null, symbol: null };

test('APP-239: never compared, then everything matches', async () => {
  const b = await start(), nothing = { mode: 'paper', sample: false, connected: true, state: 'never', compared_at: null, failed_at: null, differences: [], orders: [], rounds: 0, questions: [], switch_on: false };
  expect(await read(b)).toEqual({ as_of: START, ...nothing });
  const at = await compare(b);
  expect(await read(b)).toEqual({ ...nothing, as_of: at, state: 'match', compared_at: at });
  expect(await read(null)).toMatchObject({ connected: false, state: 'match', compared_at: at }); // the journal still knows
  await db.prepare('DELETE FROM accounts').run();
  expect(await read(null)).toMatchObject({ connected: false, state: 'never' });
});

test('APP-239: every open difference, how often it was found, and that trading stopped', async () => {
  const b = await start();
  await compare(b);
  b.broker.outside({ ...none, kind: 'other', amountCents: -1n }, false);
  b.broker.outside({ ...none, kind: 'other', symbol: 'WHOL', qty: d('1'), amountCents: null }, false);
  const figures = [{ kind: 'cash', alpaca_cents: 9_999_999, pentad_cents: 10_000_000 }, { kind: 'holding', symbol: 'WHOL', alpaca_qty: '1', pentad_qty: '0' }];
  await compare(b);
  expect(await read(b)).toMatchObject({ state: 'apart', rounds: 1, differences: figures, switch_on: false });
  const at = await compare(b);
  expect(await read(b)).toMatchObject({ state: 'apart', rounds: 2, compared_at: at, failed_at: null, differences: figures, switch_on: true });
  // Taken over by the Owner: neither a match nor a difference until the next comparison.
  await b.insert('external_events', { id: `${b.account}:accepted`, account_id: b.account, kind: 'accepted', symbol: null, amount_cents: -1, detail_json: '{"change":null}', broker_time: null, created_at: b.clock.now });
  expect(await read(b)).toMatchObject({ state: 'accepted', rounds: 0, differences: [], switch_on: true });
});

test('APP-239: a try that came to no end does not stand for a match: the one before it keeps its time', async () => {
  const b = await start(), down = vi.spyOn(b.broker, 'positions').mockRejectedValue(new Error('down')), first = await compare(b);
  expect(await read(b)).toMatchObject({ state: 'never', compared_at: null, failed_at: first });
  down.mockRestore();
  const good = await compare(b);
  vi.spyOn(b.broker, 'positions').mockRejectedValue(new Error('down'));
  const failed = await compare(b);
  expect(await read(b)).toMatchObject({ state: 'match', compared_at: good, failed_at: failed });
});

test('APP-239: what was done outside waits for the answer, and looking changes nothing', async () => {
  const b = await start();
  await compare(b); await compare(b); // what comes in at the very moment of the start is part of it
  b.broker.outside({ ...none, kind: 'deposit', amountCents: 5_000n });
  await compare(b);
  const count = (): Promise<unknown> => db.prepare('SELECT (SELECT COUNT(*) FROM owner_actions) AS a, (SELECT COUNT(*) FROM switch_events) AS s, (SELECT COUNT(*) FROM external_events) AS e, (SELECT COUNT(*) FROM job_runs) AS j').first(), before = await count();
  expect(await read(b)).toMatchObject({ state: 'match', questions: [{ text: 'A transfer was made outside Pentad.' }] });
  expect(await count()).toEqual(before);
});
