// JRN-002: the check itself (causes.ts). It is used on an order's whole way (broker/chain.test.ts) and on every row of the dress rehearsal.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import journal from '../../../config/journal-tables.json';
import { WITHOUT_CAUSE, withoutCause } from './causes.ts';

const db = env.DB;
const add = (table: string, row: Record<string, string | number | null>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();

test('JRN-002: every table of the journal has a rule for where its rows come from; a new one fails here until it has', () => {
  expect(Object.keys(WITHOUT_CAUSE).sort()).toEqual([...journal.tables].sort());
});

test('JRN-002: a row that points at nothing is found, and the same row with its cause is not', async () => {
  expect(await withoutCause(db)).toEqual({ lost: {}, seen: [] }); // the rule of each table is SQL that runs
  const t = 't', verdict = { symbol: 'A', signal: '=', label: 'x', created_at: t }, call = { account_id: 'a', symbol: 'A', action: 'buy', reason: 'r', held: 0, opened: 1, created_at: t };
  const grade = { symbol: 'A', action: 'buy', reference_price: '1', mark_price: '1', move_bps: 0, band_bps: 200, horizon_days: 5, days_elapsed: 1, grade: 'right', final: 0, created_at: t };
  await add('runs', { id: 'r', account_id: 'a', london_date: '2026-12-29', universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: t });
  await add('runs', { id: 'bad', account_id: 'a', london_date: '2026-12-30', universe_version: 'v', rules_hash: '', prompt_version: 'p', created_at: t });
  for (const run of ['r', 'nobody']) {
    await add('run_events', { id: `e-${run}`, run_id: run, status: 'running', created_at: t });
    await add('agent_calls', { id: `ac-${run}`, run_id: run, symbol: 'A', agent: 'sentiment', model: 'm', prompt_version: 'p', sheet_hash: 'h', outcome: 'ok', created_at: t });
    await add('verdicts', { ...verdict, id: `v-${run}`, run_id: run, check_name: 'technicals' });
    await add('calls', { ...call, id: `c-${run}`, run_id: run });
    await add('grades', { ...grade, id: `g-${run}`, subject_kind: 'call', subject_id: run === 'r' ? 'c-r' : 'gone' });
    await add('job_runs', { id: `j-${run}`, run_id: run === 'r' ? 'r' : null, step: 'prices', started_at: t, ok: 1, created_at: t });
  }
  await add('orders', { id: 'o-lost', account_id: 'a', client_order_id: 'o-lost', broker: 'fake', mode: 'paper', symbol: 'A', side: 'sell', purpose: 'stop', order_type: 'stop', time_in_force: 'day', qty: '1', created_at: t });
  await add('orders', { id: 'o-outside', account_id: 'a', client_order_id: 'o-outside', broker: 'fake', mode: 'paper', symbol: 'A', side: 'sell', purpose: 'external', order_type: 'market', time_in_force: 'day', qty: '1', created_at: t });
  await add('switch_events', { id: 's', account_id: 'a', state: 'on', cause: '', created_at: t });
  expect(await withoutCause(db)).toMatchObject({ lost: { runs: 1, run_events: 1, agent_calls: 1, verdicts: 1, calls: 1, grades: 1, job_runs: 1, orders: 1, switch_events: 1 } });
});
