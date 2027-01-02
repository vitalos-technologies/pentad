// Saved watchlists (APP-228, APP-254): made, changed and removed by new rows, and nothing else moves with them.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { SavedLists } from '@pentad/shared/schemas';
import { changeList, makeList } from '../src/storage/lists.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const ORIGIN = 'https://pentad-preview.example.workers.dev';
let me = '', made = 0, n = 0;
const db = bindings.DB, live = makeEnv({ DATA_SOURCE: 'live' });
const add = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const send = async (method: string, path: string, body: unknown): Promise<Response> => {
  await db.prepare('DELETE FROM idempotency_keys').run(); // the limit of ten a minute has its own tests
  return ask(`/api/lists${path}`, { method, body: JSON.stringify(body), headers: { origin: ORIGIN, 'Idempotency-Key': `list-${n++}-xxxxxxxxxxxxxxxx` }, env: live });
};
const did = async (method: string, path: string, body: unknown): Promise<SavedLists> => { const res = await send(method, path, body); expect([method, res.status]).toEqual([method, 200]); return SavedLists.parse(await res.json()); };
const refused = async (method: string, path: string, body: unknown): Promise<[number, string]> => { const res = await send(method, path, body), { error } = await res.json<{ error: { code: string; message: string } }>(); expect(error.message).toMatch(/Nothing was changed/); return [res.status, error.code]; };
const read = async (): Promise<SavedLists> => SavedLists.parse(await (await ask('/api/lists', { env: live })).json());
const rows = async (sql: string): Promise<unknown[]> => (await db.prepare(sql).all()).results;

beforeEach(async () => {
  await db.prepare('DELETE FROM accounts').run(); vi.restoreAllMocks(); serveKeys();
  me = `lst${++made}`; await add('accounts', { id: me, owner_email: 'owner@example.invalid', created_at: '2026-12-01T00:00:00Z' });
  for (const [symbol, to] of [['AAA', null], ['BBB', null], ['CCC', null], ['OLD', '2026-12-20']] as const) await db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) SELECT ?1, 'v1', ?1, ?1 || ' Inc', 'us_equity', 'us', 1, '0.001', '2026-12-01', ?2 WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE id = ?1)").bind(symbol, to).run();
});

test('made, changed and removed: each is a new row, the newest counts, and every version is still there', async () => {
  const [one] = (await did('POST', '', { name: '  To read ', symbols: ['BBB', 'AAA'] })).lists;
  expect(one).toMatchObject({ version: 1, name: 'To read', names: [{ symbol: 'BBB', sub: 'BBB Inc', held: false }, { symbol: 'AAA' }] });
  const [two] = (await did('PUT', `/${one!.id}`, { version: 1, name: 'Read', symbols: ['CCC'] })).lists;
  expect([two!.id, two!.version, two!.name, two!.names.map(x => x.symbol)]).toEqual([one!.id, 2, 'Read', ['CCC']]);
  expect((await did('DELETE', `/${one!.id}`, { version: 2 })).lists).toEqual([]);
  expect((await db.prepare('SELECT version, name, symbols_json AS symbols FROM saved_lists WHERE account_id = ? ORDER BY version').bind(me).all()).results).toEqual([{ version: 1, name: 'To read', symbols: '["BBB","AAA"]' }, { version: 2, name: 'Read', symbols: '["CCC"]' }, { version: 3, name: null, symbols: '[]' }]);
  // What the Owner did is on record, without what the list is called.
  const acts = (await db.prepare("SELECT action, shown_json AS shown FROM owner_actions WHERE account_id = ? ORDER BY rowid").bind(me).all<{ action: string; shown: string }>()).results;
  expect(acts.map(a => [a.action, JSON.parse(a.shown)])).toEqual([['list_made', { version: 1, names: 2 }], ['list_changed', { version: 2, names: 1 }], ['list_removed', { version: 3, names: 0 }]]);
});

test('a change on an older version, on one that is gone or on another account\'s list changes nothing', async () => {
  const id = (await did('POST', '', { name: 'A', symbols: [] })).lists[0]!.id;
  await did('PUT', `/${id}`, { version: 1, name: 'B', symbols: [] });
  expect(await refused('PUT', `/${id}`, { version: 1, name: 'C', symbols: [] })).toEqual([409, 'changed_elsewhere']);
  expect(await refused('DELETE', `/${id}`, { version: 1 })).toEqual([409, 'changed_elsewhere']);
  await did('DELETE', `/${id}`, { version: 2 });
  for (const version of [2, 3]) expect(await refused('PUT', `/${id}`, { version, name: 'C', symbols: [] })).toEqual([409, 'changed_elsewhere']);
  await add('saved_lists', { id: `x${made}`, account_id: 'somebody', list_id: `theirs${made}`, version: 1, name: 'Theirs', symbols_json: '[]', created_at: 't' });
  expect((await read()).lists).toEqual([]);
  expect(await refused('DELETE', `/theirs${made}`, { version: 1 })).toEqual([409, 'changed_elsewhere']);
  expect(await refused('PUT', '/none', { version: 1, name: 'C', symbols: [] })).toEqual([409, 'changed_elsewhere']);
});

test('a name is plain text of 40 characters, a list holds 50 names Pentad covers, each once', async () => {
  const bad = ['', '   ', 'x'.repeat(41), 'two\nlines', 'tab\there', 'turned \u202e round', 'zero\u200bwidth', 7, null];
  for (const name of bad) expect([name, await refused('POST', '', { name, symbols: [] })]).toEqual([name, [400, 'bad_change']]);
  for (const symbols of [['AAA', 'AAA'], Array.from({ length: 51 }, (_, k) => `S${k}`), 'AAA', [7]]) expect(await refused('POST', '', { name: 'A', symbols })).toEqual([400, 'bad_change']);
  expect(await refused('POST', '', { name: 'A', symbols: [], pinned: true })).toEqual([400, 'bad_change']);
  for (const symbols of [['NONE'], ['OLD']]) expect(await refused('POST', '', { name: 'A', symbols })).toEqual([422, 'not_in_universe']);
  // Text that means something elsewhere is only text here.
  const odd = `<b>'); DROP TABLE saved_lists;--`;
  expect((await did('POST', '', { name: odd, symbols: [] })).lists[0]!.name).toBe(odd);
  expect(await refused('POST', '', { name: odd.toUpperCase(), symbols: [] })).toEqual([422, 'same_name']);
});

test('of two lists of one name at the same moment only one is kept: the statement that writes asks for the name too (pt09 on #318)', async () => {
  const now = new Date().toISOString(), both = await Promise.all([makeList(db, me, 'Read', ['AAA'], now), makeList(db, me, 'READ', ['BBB'], now)]);
  expect(both.filter(Boolean)).toHaveLength(1);
  expect(await makeList(db, me, 'Other', [], now)).toBe(true);
  const { lists } = await read(), other = lists.find(l => l.name === 'Other')!;
  expect(lists).toHaveLength(2);
  expect([await changeList(db, me, other.id, 1, 'read', [], now), await changeList(db, me, other.id, 1, 'OTHER', [], now)]).toEqual([false, true]); // its own name is free to it
  const sent = await Promise.all([1, 2].map(() => ask('/api/lists', { method: 'POST', body: JSON.stringify({ name: 'Twice', symbols: [] }), headers: { origin: ORIGIN, 'Idempotency-Key': `twice-${n++}-xxxxxxxxxxxxxxxx` }, env: live })));
  expect(sent.map(r => r.status).sort()).toEqual([200, 422]);
  expect((await sent.find(r => r.status === 422)!.json<{ error: { code: string } }>()).error.code).toBe('same_name');
});

test('a name that left the universe stays in the list it was in; twenty lists at most', async () => {
  await add('saved_lists', { id: `o${made}`, account_id: me, list_id: `old${made}`, version: 1, name: 'Old', symbols_json: '["OLD"]', created_at: 't' });
  expect((await did('PUT', `/old${made}`, { version: 1, name: 'Older', symbols: ['OLD', 'AAA'] })).lists[0]!.names.map(x => x.symbol)).toEqual(['OLD', 'AAA']);
  for (let k = 0; k < 19; k++) await did('POST', '', { name: `L${k}`, symbols: [] });
  expect(await refused('POST', '', { name: 'One more', symbols: [] })).toEqual([422, 'too_many']);
  await did('DELETE', `/old${made}`, { version: 2 });
  await did('POST', '', { name: 'One more', symbols: [] });
});

test('APP-228: a list changes no pin, no alert, no holding, no order, and nothing that is researched or may be bought', async () => {
  await add('watchlist_items', { account_id: me, slot: 1, symbol: 'AAA', updated_at: 't' });
  const others = (await rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT IN ('saved_lists', 'owner_actions', 'idempotency_keys')") as { name: string }[]).map(t => t.name);
  const all = async (): Promise<unknown[]> => Promise.all(others.map(async t => [t, await rows(`SELECT * FROM ${t}`)]));
  const before = await all(), id = (await did('POST', '', { name: 'A', symbols: ['BBB'] })).lists.at(-1)!.id;
  await did('PUT', `/${id}`, { version: 1, name: 'A', symbols: ['BBB', 'CCC'] });
  const last = await did('DELETE', `/${id}`, { version: 2 });
  expect(await all()).toEqual(before);
  expect(last.pinned).toEqual(['AAA']);
  // And no other code reads them.
  const code = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  expect(Object.entries(code).filter(([, text]) => /saved_lists|storage\/lists\.ts/.test(text)).map(([file]) => file.replace('../src/', '')).sort()).toEqual(['routes/lists.ts', 'routes/now.ts', 'storage/lists.ts']);
});

test('what a list is called gets into no log', async () => {
  const said = (['log', 'error', 'warn', 'info'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => undefined));
  const id = (await did('POST', '', { name: 'sentinel-name', symbols: [] })).lists[0]!.id;
  await did('PUT', `/${id}`, { version: 1, name: 'sentinel-two', symbols: [] });
  await refused('POST', '', { name: 'sentinel\nbad', symbols: [] });
  await did('DELETE', `/${id}`, { version: 2 });
  expect(JSON.stringify(said.map(s => s.mock.calls))).not.toContain('sentinel');
});
