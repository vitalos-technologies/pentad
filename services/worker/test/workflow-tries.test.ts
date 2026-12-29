// Cloudflare's own count of a step's tries, which publish trusts to know its last one (run/deciding.ts). In a file of its own,
// because the broker's desk is replaced for all of it.
import { introspectWorkflowInstance } from 'cloudflare:test';
import { env as bindings } from 'cloudflare:workers';
import { expect, test, vi } from 'vitest';
import type { Desk } from '../src/broker/state.ts';
import { london } from '../src/run/schedule.ts';
import { all, bench } from './broker/bench.ts';

const given = vi.hoisted((): { desk: unknown } => ({ desk: null }));
vi.mock('../src/broker/desk.ts', async original => ({ ...await original<object>(), deskFor: () => given.desk as Desk | null }));

test('an account that stays away in the real runtime: publish waits three times, publishes at the fourth try, and the run is not whole', async () => {
  const now = new Date().toISOString(), today = london(Date.now()).date;
  const b = await bench(now), DB = bindings.DB;
  await DB.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES (?, 'owner@example.invalid', '2026-01-01T00:00:00.000Z')").bind('tries').run(); // not the bench's own, which has a run of its own date
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('m', 'v1', 'AAA', 'Alpha', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
  b.broker.account = async () => { throw new Error('down'); };
  given.desk = b.desk;
  await using instance = await introspectWorkflowInstance(bindings.DAILY_RUN, `daily-${today}`);
  await instance.modify(async m => { await m.disableSleeps(); await m.disableRetryDelays(); });
  await bindings.DAILY_RUN.create({ id: `daily-${today}`, params: { londonDate: today } });
  await instance.waitForStatus('complete');
  const { runId, status } = await instance.getOutput() as { runId: string; status: string };
  expect(status).toBe('degraded');
  expect(await all("SELECT id, ok FROM job_runs WHERE run_id = ? AND step = 'publish_waits' ORDER BY rowid", runId)).toEqual([1, 2, 3].map(k => ({ id: `${runId}:publish_waits:${k}`, ok: 1 })));
  expect(await all("SELECT ok, note FROM job_runs WHERE run_id = ? AND step = 'publish'", runId)).toEqual([{ ok: 0, note: expect.stringMatching(/; the account could not be read whole$/) as string }]);
  expect(await all('SELECT id FROM publications WHERE id = ?', runId)).toHaveLength(1);
});
