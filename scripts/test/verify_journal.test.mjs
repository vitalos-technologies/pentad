// JRN-003 on the real migrations: every journal row is in exactly one manifest, and whatever is done to a row or a manifest shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { rowHash, sealJournal, sha256, verifyJournal } from '../../services/worker/src/storage/manifest.ts';
import { readerOf, verdict } from '../verify_journal.mjs';

const root = path.join(import.meta.dirname, '..', '..');
const { tables } = JSON.parse(fs.readFileSync(path.join(root, 'config/journal-tables.json'), 'utf8'));

function world() {
  const db = new DatabaseSync(':memory:'), files = new Map(), dir = path.join(root, 'packages/db/migrations');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  const query = async (sql, ...values) => { assert.match(sql, /^SELECT\s[^;]*$/); return db.prepare(sql).all(...values).map(r => ({ ...r })); };
  const file = async key => files.get(key) ?? null;
  const add = async r => { db.prepare(`INSERT INTO journal_manifests (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).run(...Object.values(r)); };
  const put = async (key, text) => { assert.ok(!files.has(key) || files.get(key) === text, 'a manifest is never written over'); files.set(key, text); };
  let n = 0;
  return {
    db, files, query, file, add, put,
    /** An event of a run, at whatever time it says it happened. */
    row: (id = `r${++n}`, at = 'x') => db.prepare("INSERT INTO run_events (id, run_id, status, note, created_at) VALUES (?, 'run', 'running', 'n', ?)").run(id, at),
    grade: id => db.prepare("INSERT INTO switch_events (id, account_id, state, cause, created_at) VALUES (?, 'a', 'on', 'owner', 'x')").run(id),
    seal: (date, over = {}) => sealJournal({ query, file, put, add, ...over }, date, `${date}T21:40:00.000Z`),
    verify: () => verifyJournal(query, file),
    /** What no part of Pentad can do. */
    force: sql => { for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all()) db.exec(`DROP TRIGGER ${name}`); db.exec(sql); },
  };
}
const said = v => v.faults.map(f => `${f.date} ${f.table ?? 'manifest'}: ${f.what}`);
/** Three evenings with rows between them. */
async function three() {
  const w = world();
  w.row('a1'); w.row('a2'); w.grade('g1'); await w.seal('2027-01-04');
  w.row('b1'); await w.seal('2027-01-05');
  w.row('c1'); w.row('c2'); await w.seal('2027-01-06');
  return w;
}

test('three evenings: every row once, chained, and the check finds nothing', async () => {
  const w = await three(), v = await w.verify();
  assert.deepEqual(v, { manifests: 3, rows: 6, waiting: 0, faults: [] });
  const all = [...w.files.values()].map(t => JSON.parse(t)), ids = all.flatMap(m => m.rows.map(r => r[1]));
  assert.deepEqual(ids.sort(), ['a1', 'a2', 'b1', 'c1', 'c2', 'g1']);
  assert.deepEqual(all.map(m => m.previous), [null, await sha256([...w.files.values()][0]), await sha256([...w.files.values()][1])]);
  assert.equal(verdict(v), 'the journal adds up: 3 manifests, 6 rows, 0 rows wait for the next one');
});

test('every journal table is in it', async () => {
  const w = world(); await w.seal('2027-01-04');
  assert.deepEqual(Object.keys(JSON.parse([...w.files.values()][0]).upto), tables);
});

test('a row that comes later is in the next one, whatever day it says it is from', async () => {
  const w = world(); w.row('a'); await w.seal('2027-01-04');
  w.row('late', '2027-01-04T21:00:00.000Z');
  assert.equal((await w.verify()).waiting, 1);
  await w.seal('2027-01-05');
  assert.deepEqual([...w.files.values()].map(t => JSON.parse(t).rows.map(r => r[1])), [['a'], ['late']]);
});

test('two runs on one day: the rows of the second are in the next one', async () => {
  const w = world(); w.row('a'); assert.deepEqual(await w.seal('2027-01-04'), { state: 'sealed', rows: 1 });
  w.row('b'); assert.deepEqual(await w.seal('2027-01-04'), { state: 'already today' });
  assert.deepEqual(await w.seal('2027-01-03'), { state: 'already today' }); // nor for a day before
  await w.seal('2027-01-05');
  assert.deepEqual(await w.verify(), { manifests: 2, rows: 2, waiting: 0, faults: [] });
});

test('a run that dies before its manifest, or between the file and its record, loses nothing', async () => {
  const w = world(); w.row('a'); await w.seal('2027-01-04'); w.row('b'); // the 5th dies
  w.row('c');
  await assert.rejects(w.seal('2027-01-06', { add: async () => { throw new Error('died'); } }));
  w.row('d'); await w.seal('2027-01-06');
  assert.deepEqual(await w.verify(), { manifests: 2, rows: 4, waiting: 0, faults: [] });
  assert.equal(w.files.size, 3); // the file without a record stays, and is nobody's
});

test('rows that come while a manifest is made are for the next one', async () => {
  const w = world(); w.row('a'); let once = true;
  const query = async (sql, ...v) => { const got = await w.query(sql, ...v); if (once && sql.includes('MAX(rowid)')) { once = false; w.row('during'); } return got; };
  assert.deepEqual(await w.seal('2027-01-04', { query }), { state: 'sealed', rows: 1 });
  assert.equal((await w.verify()).waiting, 1);
});

test('more rows than one page', async () => {
  const w = world(); for (let k = 0; k < 1234; k++) w.row();
  assert.deepEqual(await w.seal('2027-01-04'), { state: 'sealed', rows: 1234 });
  assert.deepEqual((await w.verify()).faults, []);
});

const FAULTS = [
  ['a row changed', w => w.force("UPDATE run_events SET note = 'other' WHERE id = 'b1'"), ['2027-01-05 run_events: a row was changed']],
  ['a value taken away', w => w.force("UPDATE run_events SET note = NULL WHERE id = 'b1'"), ['2027-01-05 run_events: a row was changed']],
  ['a row removed', w => w.force("DELETE FROM run_events WHERE id = 'a2'"), ['2027-01-04 run_events: a row is gone']],
  ['a row slipped in', w => w.force("DELETE FROM run_events WHERE id = 'a2'; INSERT INTO run_events (rowid, id, run_id, status, created_at) VALUES (2, 'x', 'run', 'running', 'x')"), ['2027-01-04 run_events: a row is gone', '2027-01-04 run_events: a row was slipped in']],
  ['a file changed', w => { const [k, t] = [...w.files][1]; w.files.set(k, t.replace('"b1"', '"b9"')); }, ['2027-01-05 manifest: the manifest was changed']],
  ['a file gone', w => { w.files.delete([...w.files.keys()][1]); }, ['2027-01-05 manifest: the manifest is gone']],
  ['a manifest taken out of the middle', w => w.force("DELETE FROM journal_manifests WHERE london_date = '2027-01-05'"), ['2027-01-06 manifest: the chain breaks: it does not follow the manifest before it', '2027-01-06 run_events: it does not begin where the one before it ends']],
];
for (const [what, does, says] of FAULTS) test(`found: ${what}`, async () => { const w = await three(); does(w); assert.deepEqual(said(await w.verify()), says); });

test('a row changed and its manifest made again to fit: the next one no longer follows', async () => {
  const w = await three(); w.force("UPDATE run_events SET note = 'other' WHERE id = 'b1'");
  const [key, text] = [...w.files][1], m = JSON.parse(text);
  m.rows[0][2] = await rowHash('run_events', w.db.prepare("SELECT * FROM run_events WHERE id = 'b1'").get());
  const forged = JSON.stringify(m); w.files.set(key, forged); w.db.prepare('UPDATE journal_manifests SET manifest_hash = ? WHERE r2_key = ?').run(await sha256(forged), key);
  assert.deepEqual(said(await w.verify()), ['2027-01-06 manifest: the chain breaks: it does not follow the manifest before it']);
});

test('nothing is built on what does not fit', async () => {
  for (const does of [w => w.force("UPDATE run_events SET note = 'other' WHERE id = 'c1'"), w => w.files.delete([...w.files.keys()][2])]) {
    const w = await three(); does(w); w.row('d1');
    assert.equal((await w.seal('2027-01-07')).state, 'broken');
    assert.equal((await w.verify()).manifests, 3);
  }
});

test('a column added later changes no hash', async () => {
  const w = await three(); w.db.exec('ALTER TABLE run_events ADD COLUMN extra TEXT');
  assert.deepEqual((await w.verify()).faults, []);
  assert.notEqual(await rowHash('run_events', { id: 'a', extra: '' }), await rowHash('run_events', { id: 'a' })); // empty is not absent
  assert.notEqual(await rowHash('runs', { id: 'a' }), await rowHash('calls', { id: 'a' }));
});

test('the log says where and how often, and never which row', () => {
  const fault = id => ({ date: '2027-01-05', table: 'calls', what: 'a row was changed', id });
  assert.throws(() => verdict({ manifests: 3, rows: 1, waiting: 0, faults: [fault('run:NOVA'), fault('run:KITE')] }), e => /2027-01-05 calls: a row was changed \(2 times\)/.test(e.message) && !/NOVA|KITE/.test(e.message));
  assert.throws(() => verdict({ manifests: 0, rows: 0, waiting: 5, faults: [] }), /no manifest yet/);
});

test('it only reads', async () => {
  const query = readerOf({ request: async () => assert.fail('it was sent') }, 'id');
  for (const sql of ['DELETE FROM runs', 'SELECT 1; DELETE FROM runs', ['SELECT 1'], '']) await assert.rejects(query(sql), /only reads/);
});
