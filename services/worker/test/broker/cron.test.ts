// BRK-024, OPS-001: the two crons reach their work through the Worker itself.
import { expect, test, vi } from 'vitest';
import type { Desk } from '../../src/broker/state.ts';
import { makeEnv } from '../helpers.ts';
import { all, bench } from './bench.ts';

const desk = vi.hoisted(() => ({ now: null as Desk | null }));
vi.mock('../../src/broker/desk.ts', () => ({ deskFor: () => desk.now }));
vi.resetModules(); // the Worker may be loaded already, with the real one
const { default: worker } = await import('../../src/index.ts');

test('the minute\'s cron runs a round when there is a desk, and does nothing without one', async () => {
  const b = await bench();
  const cron = (name: string): unknown => worker.scheduled({ cron: name, scheduledTime: Date.parse(b.clock.now), noRetry: () => undefined }, makeEnv({ DATA_SOURCE: 'live' }));
  const rounds = (): Promise<unknown[]> => all('SELECT good_at IS NOT NULL AS good FROM broker_rounds');
  await cron('* * * * *');
  expect(await rounds()).toEqual([]);
  desk.now = b.desk;
  await cron('* * * * *');
  expect(await rounds()).toEqual([{ good: 1 }]);
  // The other one tells the Owner when no round has worked while something needs watching, and that this evening had no run.
  const id = await all<{ id: string }>('SELECT id FROM accounts'), account = id[0]!.id;
  await b.insert('orders', { id: 'open', account_id: account, client_order_id: 'open', broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'stop', order_type: 'market', time_in_force: 'day', qty: '1', created_at: '2026-01-01T00:00:00Z' });
  await b.insert('order_events', { id: 'open-1', order_id: 'open', status: 'created', created_at: '2026-01-01T00:00:00Z' });
  b.clock.now = '2026-12-30T21:46:00Z';
  await cron('*/5 * * * *');
  expect(await all('SELECT title FROM notifications WHERE account_id = ? ORDER BY title', account)).toEqual([{ title: 'Daily run incomplete' }, { title: 'Pentad is not watching your orders' }]);
});
