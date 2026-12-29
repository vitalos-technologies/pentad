// OPS-041: what a week took, as /api/health gives it. The weekly report's line is tested in pipeline/weekly.test.ts.
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Health } from '@pentad/shared/schemas';
import { london } from '../src/run/schedule.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(() => { serveKeys(); });
afterEach(() => { vi.restoreAllMocks(); });

test('OPS-041: health gives what the last seven London days took, and nothing from before', async () => {
  const spend = async (): Promise<Health['spend']> => Health.parse(await (await ask('/api/health')).json()).spend;
  const day = (back: number): string => new Date(Date.parse(london(Date.now()).date) - back * 86_400_000).toISOString().slice(0, 10), before = (await spend())!;
  expect([before.from, before.to]).toEqual([day(6), day(0)]);
  const add = (table: string, row: Record<string, string | number>): Promise<unknown> => bindings.DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
  for (const [k, back] of [6, 7].entries()) { // the first of the seven, and the day before it
    const d = day(back), run = `took-${k}`;
    await add('ai_spend', { id: `${run}a`, london_date: d, model: 'm', reserved_micro: 900, settled_micro: 200, created_at: 't' });
    await add('ai_spend', { id: `${run}b`, london_date: d, model: 'm', reserved_micro: 30, created_at: 't' }); // not settled: at its worst
    await add('runs', { id: run, account_id: run, london_date: d, universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: 't' });
    for (const [n, outcome] of ['ok', 'rejected', 'error', 'reused'].entries()) await add('agent_calls', { id: `${run}${n}`, run_id: run, symbol: 'A', agent: 'fundamentals', model: 'm', prompt_version: 'p', sheet_hash: 'h', outcome, created_at: `${d}T21:20:00.000Z` });
    for (let n = 0; n < 2; n++) await add('raw_fetches', { id: `${run}f${n}`, provider: n ? 'sec' : 'alpaca', endpoint: 'x', params_hash: 'x', status: 200, bytes: 1, fetched_at: `${d}T21:16:0${n}.000Z` });
    for (const [n, step] of ['workflow steps', 'prices 1'].entries()) await add('job_runs', { id: `${run}j${n}`, run_id: run, step, started_at: `${d}T21:15:00.000Z`, finished_at: `${d}T21:40:00.000Z`, ok: 1, items: 41, dropped: 0, created_at: `${d}T21:40:00.000Z` });
  }
  const now = (await spend())!;
  expect([now.ai_micro_usd - before.ai_micro_usd, now.model_calls - before.model_calls, now.provider_calls - before.provider_calls, now.workflow_steps - before.workflow_steps]).toEqual([230, 3, 2, 41]);
  expect(now.database_bytes).toBeGreaterThan(0);
});

test('a week that cannot be added up is null, and nothing else in health changes with it', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const db = new Proxy(bindings.DB, { get: (target, name) => (name === 'prepare' ? (sql: string) => { if (sql.includes('ai_spend')) throw new Error('too slow'); return target.prepare(sql); } : (Reflect.get(target, name) as (...a: unknown[]) => unknown).bind(target)) });
  const read = async (env = makeEnv()): Promise<{ status: number; body: Health }> => { const res = await ask('/api/health', { env }); return { status: res.status, body: Health.parse(await res.json()) }; };
  const usual = await read(), without = await read(makeEnv({ DB: db }));
  expect(usual.body.spend).not.toBeNull();
  expect(without).toEqual({ status: usual.status, body: { ...usual.body, as_of: without.body.as_of, spend: null } });
  expect(log.mock.calls.join()).toContain('health spend');
});
