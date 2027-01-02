// JRN-001 on D1 itself: the schema check uses Node's SQLite, which need not behave the same.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { appendOnce } from '../src/storage/journal.ts';

const on = { id: 's1', account_id: 'a', state: 'on', cause: 'owner', created_at: '2026-12-29T00:00:00Z' };
const all = async (): Promise<unknown[]> => (await env.DB.prepare('SELECT id, state FROM switch_events ORDER BY id').all()).results;

test('a row cannot be replaced, ignored over, changed or removed', async () => {
  expect(await appendOnce(env.DB, 'switch_events', on)).toBe(true);
  const before = await all();
  const values = "('s1', 'a', 'off', 'x', 't')", into = 'switch_events (id, account_id, state, cause, created_at) VALUES';
  for (const sql of [
    `INSERT OR REPLACE INTO ${into} ${values}`, `REPLACE INTO ${into} ${values}`, `INSERT OR IGNORE INTO ${into} ${values}`,
    `INSERT INTO ${into} ${values} ON CONFLICT (id) DO UPDATE SET state = 'off'`,
    "INSERT OR REPLACE INTO switch_events (rowid, id, account_id, state, cause, created_at) VALUES (1, 's2', 'a', 'on', 'x', 't')",
    "UPDATE switch_events SET state = 'off'", "UPDATE OR REPLACE switch_events SET state = 'off'", 'DELETE FROM switch_events',
  ]) await expect(env.DB.prepare(sql).run(), sql).rejects.toThrow('journal is immutable: switch_events');
  expect(await all()).toEqual(before);
  expect(before).toContainEqual({ id: 's1', state: 'on' });
});

test('a step that runs twice writes one row; a different row under its id is an error', async () => {
  const row = { ...on, id: 'twice' };
  expect([await appendOnce(env.DB, 'switch_events', row), await appendOnce(env.DB, 'switch_events', row)]).toEqual([true, false]);
  expect(await appendOnce(env.DB, 'switch_events', { ...row, created_at: '2026-12-29T00:00:01Z' })).toBe(false);
  expect(await env.DB.prepare("SELECT created_at FROM switch_events WHERE id = 'twice'").first('created_at')).toBe(on.created_at);
  await expect(appendOnce(env.DB, 'switch_events', { ...row, state: 'off' })).rejects.toThrow('a different row');
  expect((await all()).filter(r => (r as { id: string }).id === 'twice')).toHaveLength(1);
});

test('a rowid below one is refused, so it cannot block the table for good', async () => {
  for (const rowid of [-1, 0, -2]) for (const verb of ['INSERT', 'INSERT OR REPLACE']) await expect(env.DB.prepare(`${verb} INTO switch_events (rowid, id, account_id, state, cause, created_at) VALUES (?, 'low', 'a', 'on', 'x', 't')`).bind(rowid).run()).rejects.toThrow('journal is immutable');
  expect(await appendOnce(env.DB, 'switch_events', { ...on, id: 'after' })).toBe(true);
});

test('a clash on another key is refused, not taken for a repeat', async () => {
  const run = { id: 'r1', account_id: 'a', london_date: '2026-12-29', universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: 't' };
  await appendOnce(env.DB, 'runs', run);
  await expect(appendOnce(env.DB, 'runs', { ...run, id: 'r2' })).rejects.toThrow('journal is immutable: runs');
});

test('a saved list has an id, a whole version number and one account in all its versions (migration 0020)', async () => {
  const put = (over: Record<string, unknown>): Promise<unknown> => {
    const row = { id: 'l1', account_id: 'a', list_id: 'L', version: 1, name: 'To read', symbols_json: '["NOVA"]', created_at: 't', ...over };
    return env.DB.prepare(`INSERT INTO saved_lists (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
  };
  // A word sorts above every number, so as a version it would stay the newest for good.
  for (const over of [{ id: null }, { version: 1.5 }, { version: 'x' }, { version: 0 }, { version: null }, { name: '' }, { name: ' a' }, { symbols_json: '{}' }, { name: null }]) await expect(put(over), JSON.stringify(over)).rejects.toThrow(/constraint failed/i);
  await put({});
  await expect(put({ id: 'l2', version: 2, account_id: 'b' })).rejects.toThrow("another account's");
  await put({ id: 'l2', version: 2, name: null, symbols_json: '[]' }); // taken away
  expect((await env.DB.prepare("SELECT version, name FROM saved_lists WHERE list_id = 'L' ORDER BY version").all()).results).toEqual([{ version: 1, name: 'To read' }, { version: 2, name: null }]);
});
