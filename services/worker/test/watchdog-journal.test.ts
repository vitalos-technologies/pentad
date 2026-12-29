// The nightly look at the whole journal (OPS-001). In a file of its own: it needs a journal that no other test has written to.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import type { Env } from '../src/env.ts';
import { checkJournal, stands, watchdog } from '../src/ops/watchdog.ts';
import { onD1, onR2, sealJournal } from '../src/storage/manifest.ts';
import { all } from './broker/bench.ts';
import { makeEnv } from './helpers.ts';

const db = bindings.DB, A = 'acc', live = (): Env => makeEnv({ DATA_SOURCE: 'live' }), day = (md: string): string => `2030-${md}`;
const put = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const told = async (): Promise<string[]> => (await all<{ t: string }>("SELECT title || ': ' || body AS t FROM notifications ORDER BY rowid")).map(r => r.t);
const state = async (name: 'journal'): Promise<string | undefined> => (await stands(db)).signals[name]?.state;
const MISSED = "Pentad's records were not checked: The nightly check of all records has not worked for more than a day. Trading goes on as before.";
const look = (at: string): Promise<void> => watchdog(live(), at);

test('the whole journal: off without a seal, good when it holds, late when the night was missed, and a row that was changed stops trading', async () => {
  await put('accounts', { id: A, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00.000Z' });
  const e = live(), seal = (date: string): Promise<unknown> => sealJournal({ query: onD1(db), files: onR2(e.RAW), put: async (key, text) => { await e.RAW.put(key, text); }, add: async row => { await put('journal_manifests', row); } }, date, `${date}T21:50:00.000Z`);
  expect(await checkJournal(e, day('01-05T03:20:00.000Z'))).toEqual(null);
  await look(day('01-05T03:25:00.000Z'));
  expect(await state('journal')).toBe('off');
  await seal(day('01-05'));
  const good = (await checkJournal(e, day('01-06T03:20:00.000Z')))!;
  expect(good).toMatchObject({ manifests: 1, faults: 0 });
  await look(day('01-06T03:25:00.000Z'));
  expect([await state('journal'), (await stands(db)).journal]).toEqual(['ok', good]);
  await look(day('01-07T05:25:00.000Z'));
  expect(await state('journal')).toBe('unknown');
  // Nobody else would say that the nightly look stays away: once a day, and for as long as it does.
  await look(day('01-07T09:00:00.000Z'));
  expect(await told()).toEqual([MISSED]);
  await look(day('01-08T09:00:00.000Z'));
  expect(await told()).toEqual([MISSED, MISSED]);
  await db.prepare('DELETE FROM notifications').run();

  // A run that was never sealed may be an honest failure: it is told and shown every day, and trading goes on. After three days it is called what it is.
  await put('runs', { id: 'r', account_id: A, london_date: day('01-05'), universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: day('01-05T22:00:00.000Z') });
  await put('run_events', { id: 'r:complete', run_id: 'r', status: 'complete', note: null, created_at: day('01-05T22:10:00.000Z') });
  await checkJournal(e, day('01-07T05:26:00.000Z')); await checkJournal(e, day('01-07T05:26:30.000Z'));
  await look(day('01-07T05:27:00.000Z'));
  expect([await state('journal'), await told(), await all('SELECT 1 FROM switch_events')]).toEqual(['bad', ["Pentad's records do not add up: An evening was not sealed as it should be. The next one should put that right. Trading goes on."], []]);
  await checkJournal(e, day('01-08T03:20:00.000Z'));
  expect([(await told()).slice(1), await all('SELECT 1 FROM switch_events')]).toEqual([["Pentad's records do not add up: An evening has not been sealed for 3 days. That is no passing fault any more and needs a look. Trading goes on."], []]);
  await db.prepare('DELETE FROM notifications').run();

  // Somebody with the database in hand changes the file on record.
  const { key } = (await all<{ key: string }>('SELECT r2_key AS key FROM journal_manifests'))[0]!;
  await e.RAW.put(key, '{}');
  await checkJournal(e, day('01-08T05:30:00.000Z'));
  await look(day('01-08T05:35:00.000Z'));
  expect(await state('journal')).toBe('bad');
  expect((await all<{ state: string; cause: string }>('SELECT state, cause FROM switch_events WHERE account_id = ?', A)).at(-1)).toEqual({ state: 'on', cause: 'journal' });
  expect(await told()).toEqual(["Trading stopped: Pentad's records do not add up. Nothing is traded until that is explained."]);
  // Trading is stopped already, so the switch has nothing new to say. The Owner still hears of it, once.
  await db.prepare('DELETE FROM notifications').run();
  await checkJournal(e, day('01-09T03:20:00.000Z')); await checkJournal(e, day('01-10T03:20:00.000Z'));
  expect(await told()).toEqual(["Pentad's records do not add up: Nothing is traded until that is explained."]);

  // It found something and then stayed away: that is told as well, and what it found stands.
  await db.prepare('DELETE FROM notifications').run();
  await look(day('01-11T05:19:00.000Z'));
  expect([await state('journal'), await told()]).toEqual(['bad', []]);
  await look(day('01-11T05:21:00.000Z'));
  expect([await state('journal'), await told()]).toEqual(['bad', [MISSED]]);
});
