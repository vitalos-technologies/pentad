// What the nightly look makes of a seal that is not on record (OPS-001). In a file of its own: it takes the journal's guards away.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import type { Env } from '../src/env.ts';
import { checkJournal } from '../src/ops/watchdog.ts';
import { onD1, onR2, sealJournal } from '../src/storage/manifest.ts';
import { all } from './broker/bench.ts';
import { makeEnv } from './helpers.ts';

const db = bindings.DB, A = 'acc', live = (): Env => makeEnv({ DATA_SOURCE: 'live' }), day = (md: string): string => `2030-${md}`;
const put = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const told = async (): Promise<string[]> => (await all<{ t: string }>("SELECT title || ': ' || body AS t FROM notifications ORDER BY rowid")).map(r => r.t);

test('a seal without its record is told and stops nothing; a row changed under it stops trading the same night', async () => {
  const e = live(), rows = async (sql: string): Promise<unknown> => db.prepare(sql).run();
  // What no part of Pentad can do.
  for (const { name } of await all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN ('journal_manifests', 'run_events', 'switch_events')")) await rows(`DROP TRIGGER ${name}`);
  await put('accounts', { id: A, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00.000Z' });
  await put('run_events', { id: 'r:complete', run_id: 'r', status: 'complete', note: null, created_at: day('01-12T21:40:00.000Z') });
  await sealJournal({ query: onD1(db), files: onR2(e.RAW), put: async (key, text) => { await e.RAW.put(key, text); }, add: async row => { await put('journal_manifests', row); } }, day('01-12'), day('01-12T21:50:00.000Z'));
  await rows('DELETE FROM journal_manifests');
  await checkJournal(e, day('01-13T03:20:00.000Z'));
  expect([(await told()).length, (await told())[0], await all('SELECT 1 FROM switch_events')]).toEqual([1, expect.stringContaining('Trading goes on.'), []]);
  await rows("UPDATE run_events SET note = 'other' WHERE id = 'r:complete'");
  await checkJournal(e, day('01-13T03:21:00.000Z'));
  expect(await all('SELECT state, cause FROM switch_events')).toEqual([{ state: 'on', cause: 'journal' }]);
  expect((await told())[1]).toBe("Trading stopped: Pentad's records do not add up. Nothing is traded until that is explained.");
});
