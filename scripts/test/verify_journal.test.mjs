// JRN-003 on the real migrations: every journal row is in exactly one manifest, and whatever is done to a row or a manifest shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { rowHash, sealJournal, sha256, verifyJournal } from '../../services/worker/src/storage/manifest.ts';
import journal from '../../config/journal-tables.json' with { type: 'json' };
import { client } from '../cloudflare/lib.mjs';
import { readerOf, verdict } from '../verify_journal.mjs';

const root = path.join(import.meta.dirname, '..', '..');
const { tables } = JSON.parse(fs.readFileSync(path.join(root, 'config/journal-tables.json'), 'utf8'));

function world() {
  const db = new DatabaseSync(':memory:'), files = new Map(), dir = path.join(root, 'packages/db/migrations');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  const query = async (sql, ...values) => { assert.match(sql, /^SELECT\s[^;]*$/); return db.prepare(sql).all(...values).map(r => ({ ...r })); };
  const kept = { read: async key => files.get(key) ?? null, list: async () => [...files.keys()] };
  const add = async r => { db.prepare(`INSERT INTO journal_manifests (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).run(...Object.values(r)); };
  const put = async (key, text) => { assert.ok(!files.has(key) || files.get(key) === text, 'a manifest is never written over'); files.set(key, text); };
  let n = 0;
  return {
    db, files, query, add, put,
    /** An event of a run, at whatever time it says it happened. */
    row: (id = `r${++n}`, at = 'x') => db.prepare("INSERT INTO run_events (id, run_id, status, note, created_at) VALUES (?, 'run', 'running', 'n', ?)").run(id, at),
    grade: id => db.prepare("INSERT INTO switch_events (id, account_id, state, cause, created_at) VALUES (?, 'a', 'on', 'owner', 'x')").run(id),
    seal: (date, over = {}, now = `${date}T21:40:00.000Z`) => sealJournal({ query, files: kept, put, add, ...over }, date, now),
    verify: (now = '2027-01-06T22:00:00.000Z', newest = undefined) => verifyJournal(query, kept, now, newest),
    /** A run comes to its end. */
    ended: (id, at) => db.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES (?, 'run', 'complete', ?)").run(id, at),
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
  const newest = { date: '2027-01-06', start: (await sha256([...w.files.values()][2])).slice(0, 12) };
  assert.deepEqual(v, { manifests: 3, rows: 6, newest, waiting: 0, seals: (await Promise.all([...w.files].reverse().map(async ([k, t]) => ({ date: k.slice(8, 18), start: (await sha256(t)).slice(0, 12) })))), faults: [] });
  const all = [...w.files.values()].map(t => JSON.parse(t)), ids = all.flatMap(m => m.rows.map(r => r[1]));
  assert.deepEqual(ids.sort(), ['a1', 'a2', 'b1', 'c1', 'c2', 'g1']);
  assert.deepEqual(all.map(m => m.previous), [null, await sha256([...w.files.values()][0]), await sha256([...w.files.values()][1])]);
  assert.equal(verdict(v), `the journal adds up: 3 manifests, 6 rows, 0 rows wait for the next one. The last seals, to compare with the evening's messages on the phone:\n${v.seals.map(s => `  ${s.date}  ${s.start}`).join('\n')}`);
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
  assert.deepEqual(await w.seal('2027-01-03', {}, '2027-01-04T22:00:00.000Z'), { state: 'already today' }); // nor for a day before
  await w.seal('2027-01-05');
  const v = await w.verify();
  assert.deepEqual({ ...v, newest: 0, seals: 0 }, { newest: 0, seals: 0, manifests: 2, rows: 2, waiting: 0, faults: [] });
});

test('a run that dies before its manifest, or between the file and its record, loses nothing', async () => {
  const w = world(); w.row('a'); await w.seal('2027-01-04'); w.row('b'); // the 5th dies
  w.row('c');
  await assert.rejects(w.seal('2027-01-06', { add: async () => { throw new Error('died'); } }));
  assert.deepEqual(said(await w.verify()), ['2027-01-06 manifest: a manifest is in R2 and not on record']);
  w.row('d'); assert.deepEqual(await w.seal('2027-01-06'), { state: 'already today', putBack: ['2027-01-06'] }); // the file that was there goes on record
  assert.equal(w.files.size, 2);
  await w.seal('2027-01-07');
  const v = await w.verify('2027-01-07T22:00:00.000Z');
  assert.deepEqual({ ...v, newest: 0, seals: 0 }, { newest: 0, seals: 0, manifests: 3, rows: 4, waiting: 0, faults: [] });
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
  ['the newest record taken out', w => w.force("DELETE FROM journal_manifests WHERE london_date = '2027-01-06'"), ['2027-01-06 manifest: a manifest is in R2 and not on record']],
  ['every record taken out', w => w.force('DELETE FROM journal_manifests'), ['2027-01-04 manifest: a manifest is in R2 and not on record', '2027-01-05 manifest: a manifest is in R2 and not on record', '2027-01-06 manifest: a manifest is in R2 and not on record']],
  ['two rows that changed places', w => w.force("UPDATE run_events SET rowid = 99 WHERE id = 'c1'; UPDATE run_events SET rowid = 4 WHERE id = 'c2'; UPDATE run_events SET rowid = 5 WHERE id = 'c1'"), ['2027-01-06 run_events: the rows stand in another order']],
  ['a manifest from the future', w => w.db.exec("INSERT INTO journal_manifests VALUES ('9999-01-01', 0, 'h', 'p', 'journal/9999-01-01-h.json', 'x')"), ['9999-01-01 manifest: the chain breaks: it does not follow the manifest before it', '9999-01-01 manifest: the manifest is dated later than today', '9999-01-01 manifest: the manifest is gone']],
  ['the newest record taken out and a row it covers changed', w => w.force("DELETE FROM journal_manifests WHERE london_date = '2027-01-06'; UPDATE run_events SET note = 'other' WHERE id = 'c1'"), ['2027-01-06 manifest: a manifest is in R2 and not on record', '2027-01-06 run_events: a row was changed']],
  ['the newest record taken out and a row it covers removed', w => w.force("DELETE FROM journal_manifests WHERE london_date = '2027-01-06'; DELETE FROM run_events WHERE id = 'c1'"), ['2027-01-06 manifest: a manifest is in R2 and not on record', '2027-01-06 run_events: a row is gone']],
  ['every record taken out and the first row changed', w => w.force("DELETE FROM journal_manifests; UPDATE run_events SET note = 'other' WHERE id = 'a1'"), ['2027-01-04 manifest: a manifest is in R2 and not on record', '2027-01-04 run_events: a row was changed', '2027-01-05 manifest: a manifest is in R2 and not on record', '2027-01-06 manifest: a manifest is in R2 and not on record']],
  ['a manifest taken out of the middle', w => w.force("DELETE FROM journal_manifests WHERE london_date = '2027-01-05'"), ['2027-01-06 manifest: the chain breaks: it does not follow the manifest before it', '2027-01-06 run_events: it does not begin where the one before it ends', '2027-01-05 manifest: a manifest is in R2 and not on record']],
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
  for (const does of [w => w.force("UPDATE run_events SET note = 'other' WHERE id = 'c1'"), w => w.files.delete([...w.files.keys()][2]),
    // The newest record out, then a row of that evening changed, removed, or two swapped: only the database was touched.
    ...["UPDATE run_events SET note = 'other' WHERE id = 'c1'", "DELETE FROM run_events WHERE id = 'c2'", "UPDATE run_events SET rowid = 99 WHERE id = 'c1'; UPDATE run_events SET rowid = 4 WHERE id = 'c2'; UPDATE run_events SET rowid = 5 WHERE id = 'c1'"].map(sql => w => w.force(`DELETE FROM journal_manifests WHERE london_date = '2027-01-06'; ${sql}`)),
    w => w.db.exec("INSERT INTO journal_manifests VALUES ('9999-01-01', 0, 'h', 'p', 'k', 'x')"),
    w => w.files.set('journal/2027-01-07-0123456789abcdef.json', '{}'), w => w.files.set('journal/note.txt', 'x')]) {
    const w = await three(); does(w); w.row('d1');
    const before = w.db.prepare('SELECT COUNT(*) AS n FROM journal_manifests').get().n;
    assert.equal((await w.seal('2027-01-07')).state, 'broken');
    assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM journal_manifests').get().n, before);
    assert.ok((await w.verify()).faults.length);
  }
});

test('a record that was only taken out is put back, and the chain goes on', async () => {
  const w = await three(); w.force("DELETE FROM journal_manifests WHERE london_date >= '2027-01-05'"); w.row('d1');
  assert.deepEqual(await w.seal('2027-01-07'), { state: 'sealed', rows: 1, putBack: ['2027-01-05', '2027-01-06'] });
  assert.deepEqual([(await w.verify('2027-01-07T22:00:00.000Z')).manifests, (await w.verify('2027-01-07T22:00:00.000Z')).faults], [4, []]);
});

test('a file without a record goes on record only when it follows the last manifest', async () => {
  const forge = {
    'as it was made': m => m, // the control: only the changes below keep it out
    'another one before it': m => ({ ...m, previous: '0'.repeat(64) }),
    'none before it': m => ({ ...m, previous: null }),
    'the day of the last one': m => ({ ...m, date: '2027-01-05' }),
    'a row left out between the two': m => ({ ...m, after: { ...m.after, run_events: m.after.run_events + 1 }, rows: m.rows.slice(1) }),
  };
  for (const [what, change] of Object.entries(forge)) {
    const w = await three(); w.force("DELETE FROM journal_manifests WHERE london_date = '2027-01-06'");
    const [key, text] = [...w.files][2], made = change(JSON.parse(text)), forged = JSON.stringify(made);
    w.files.delete(key); w.files.set(`journal/${made.date}-${(await sha256(forged)).slice(0, 16)}.json`, forged);
    assert.equal((await w.seal('2027-01-07')).state, what === 'as it was made' ? 'sealed' : 'broken', what);
  }
});

test('a run that ended more than a day ago without a manifest is a fault, however few or many rows wait', async () => {
  const w = await three(); for (let k = 0; k < 1000; k++) w.row();
  assert.deepEqual(said(await w.verify('2027-03-01T00:00:00.000Z')), []); // rows alone say nothing: no run has ended since
  w.ended('e', '2027-01-07T21:30:00.000Z');
  assert.deepEqual(said(await w.verify('2027-01-08T21:29:00.000Z')), []);
  assert.deepEqual(said(await w.verify('2027-01-08T21:31:00.000Z')), ['2027-01-07 manifest: a run ended, and no manifest was made after it']);
  await w.seal('2027-01-08');
  assert.deepEqual(said(await w.verify('2027-02-01T00:00:00.000Z')), []);
});

test('the newest evenings alone: their rows, and still the whole chain and every file', async () => {
  const newest = async does => { const w = await three(); does(w); return w.verify(undefined, 1); };
  const v = await newest(() => {});
  assert.deepEqual([v.manifests, v.rows, v.faults], [3, 2, []]);
  assert.deepEqual(said(await newest(w => w.force("UPDATE run_events SET note = 'other' WHERE id = 'a1'"))), []); // for the check of all of them
  assert.deepEqual(said(await newest(w => w.force("UPDATE run_events SET note = 'other' WHERE id = 'c1'"))), ['2027-01-06 run_events: a row was changed']);
  assert.ok(said(await newest(w => w.force("DELETE FROM journal_manifests WHERE london_date = '2027-01-04'"))).includes('2027-01-04 manifest: a manifest is in R2 and not on record'));
});

test('a file is never written twice: the same one counts, another one in its place is a fault', async () => {
  const w = world(); w.row('a'); let hidden = true;
  // Two runs at once: the list is read before the other one's file is there.
  await w.seal('2027-01-04', { add: async () => {} });
  const [key, text] = [...w.files][0], files = { read: async k => w.files.get(k) ?? null, list: async () => (hidden ? [] : [key]) }, put = async () => assert.fail('written twice');
  w.files.set(key, 'other');
  assert.equal((await w.seal('2027-01-04', { files, put })).state, 'broken');
  w.files.set(key, text);
  assert.deepEqual(await w.seal('2027-01-04', { files, put }), { state: 'sealed', rows: 1 });
  hidden = false;
  assert.deepEqual(said(await w.verify('2027-01-04T22:00:00.000Z')), []);
});

test('the list of files is read to its end, and never taken for whole when it is not', async () => {
  const pages = { '': { keys: ['journal/a', 'journal/b'], cursor: 'n x' }, 'n x': { keys: ['journal/c'] } }, asked = [];
  const cf = over => client({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'acc' }, async url => {
    const q = new URL(url).searchParams, page = pages[q.get('cursor') ?? '']; asked.push(q.get('prefix'));
    return Response.json({ success: true, result: page.keys.map(key => ({ key })), result_info: { is_truncated: Boolean(page.cursor), cursor: page.cursor, ...over } });
  });
  assert.deepEqual(await cf({}).objects('b', 'journal/'), ['journal/a', 'journal/b', 'journal/c']);
  assert.deepEqual(asked, ['journal/', 'journal/']);
  await assert.rejects(cf({ is_truncated: true, cursor: undefined }).objects('b', 'journal/'), /only a part/);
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

/** A journal table of a later version, by a name this version has been told of or not. */
const LATER = name => `CREATE TABLE ${name} (id TEXT PRIMARY KEY, what TEXT);
  ${['update', 'delete'].map(v => `CREATE TRIGGER ${name}_no_${v} BEFORE ${v.toUpperCase()} ON ${name} BEGIN SELECT RAISE(ABORT, 'journal is immutable: ${name}'); END;`).join('\n')}
  CREATE TRIGGER ${name}_no_replace BEFORE INSERT ON ${name} WHEN EXISTS (SELECT 1 FROM ${name} WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: ${name}'); END;`;
/** With these tables in this version, and these announced. */
async function version({ own = tables, announced = [] }, work) {
  const was = { ...journal };
  Object.assign(journal, { tables: own, announced });
  try { return await work(); } finally { Object.assign(journal, was); }
}
/** pt04's play: one evening by this version, one by the next, which brings a table, and then back to this one. */
async function wayBack(announced, between = () => undefined) {
  const w = world();
  w.row('a1'); await version({ announced }, () => w.seal('2027-01-04'));
  w.db.exec(LATER('later_things')); w.row('b1'); w.db.exec("INSERT INTO later_things VALUES ('l1', 'x'), ('l2', 'y')");
  assert.equal((await version({ own: [...tables, 'later_things'] }, () => w.seal('2027-01-05'))).state, 'sealed');
  between(w);
  w.row('c1');
  return { w, sealed: await version({ announced }, () => w.seal('2027-01-06')), verified: await version({ announced }, () => w.verify()) };
}
test('back to the version before a new journal table: its seal still counts, the next one is made, and no row is left out or named twice', async () => {
  const { w, sealed, verified } = await wayBack(['later_things'], x => x.db.exec("INSERT INTO later_things VALUES ('l3', 'z')"));
  assert.deepEqual([sealed, said(verified), verified.waiting], [{ state: 'sealed', rows: 2 }, [], 0]);
  assert.deepEqual([...w.files.values()].flatMap(t => JSON.parse(t).rows.map(r => r[1])).sort(), ['a1', 'b1', 'c1', 'l1', 'l2', 'l3']);
  // And forward again.
  w.db.exec("INSERT INTO later_things VALUES ('l4', 'z')");
  await version({ own: [...tables, 'later_things'] }, async () => { assert.deepEqual(await w.seal('2027-01-07'), { state: 'sealed', rows: 1 }); assert.deepEqual(said(await w.verify('2027-01-07T22:00:00.000Z')), []); });
});
test('a name that nobody has announced is a fault as before, also with the guards of a journal table', async () => {
  for (const announced of [[], ['something_else']]) {
    const { sealed, verified } = await wayBack(announced);
    assert.equal(sealed.state, 'broken');
    assert.deepEqual(said(verified), ['2027-01-05 manifest: names a table that is no part of the journal']);
  }
});
test('an announced table is no weaker: a changed row, a row that is gone or slipped in shows, and so does a table without its guards or none at all', async () => {
  const off = w => { for (const v of ['update', 'delete', 'replace']) w.db.exec(`DROP TRIGGER later_things_no_${v}`); }, on = w => w.db.exec(LATER('later_things').slice(LATER('later_things').indexOf('CREATE TRIGGER')));
  const harm = { 'a row was changed': "UPDATE later_things SET what = 'other' WHERE id = 'l1'", 'a row is gone': "DELETE FROM later_things WHERE id = 'l1'", 'a row was slipped in': "UPDATE later_things SET rowid = 9 WHERE id = 'l2'; INSERT INTO later_things (rowid, id) VALUES (2, 'l9'); DELETE FROM later_things WHERE rowid = 9" };
  for (const [what, sql] of Object.entries(harm)) {
    const { sealed, verified } = await wayBack(['later_things'], w => { off(w); w.db.exec(sql); on(w); });
    assert.equal(sealed.state, 'broken', what);
    assert.ok(said(verified).includes(`2027-01-05 later_things: ${what}`), what);
  }
  for (const gone of ['DROP TRIGGER later_things_no_update', 'DROP TRIGGER later_things_no_delete', 'DROP TRIGGER later_things_no_replace', 'DROP TABLE later_things']) {
    const { sealed, verified } = await wayBack(['later_things'], w => w.db.exec(gone));
    assert.equal(sealed.state, 'broken', gone);
    const own = gone.startsWith('DROP TRIGGER') ? ['no day later_things: it is announced for the journal and has lost a guard'] : [];
    assert.deepEqual(said(verified), [...own, '2027-01-05 manifest: names a table that is no part of the journal'], gone);
  }
});
test('no table is announced and there already', () => assert.deepEqual(journal.announced.filter(t => tables.includes(t)), []));
test('an announced table that lost a guard before any seal named it is told of', async () => {
  const w = world();
  w.row('a1'); await version({ announced: ['later_things'] }, () => w.seal('2027-01-04'));
  w.db.exec(LATER('later_things')); w.db.exec('DROP TRIGGER later_things_no_delete');
  await version({ announced: ['later_things'] }, async () => assert.deepEqual(said(await w.verify()), ['no day later_things: it is announced for the journal and has lost a guard']));
  // The same words the next night: the Owner is told of a fault by its day and its number, and of this one once.
  await version({ announced: ['later_things'] }, async () => assert.deepEqual((await w.verify('2027-01-07T03:20:00.000Z')).faults, (await w.verify('2027-01-08T03:20:00.000Z')).faults));
  await version({}, async () => assert.deepEqual(said(await w.verify()), [])); // nobody has announced it: schema-check's matter, as before
});
/** Two evenings of this version with an announced table that is there. */
async function announcedEvenings() {
  const w = world();
  w.db.exec(LATER('later_things'));
  w.row('a1'); w.db.exec("INSERT INTO later_things VALUES ('l1', 'x')"); await w.seal('2027-01-04');
  w.row('b1'); w.db.exec("INSERT INTO later_things VALUES ('l2', 'y')"); await w.seal('2027-01-05');
  return w;
}
test('an announced table counts everywhere a journal table does: in what waits, in where a manifest begins, and in an evening that was cut off', () => version({ announced: ['later_things'] }, async () => {
  const w = await announcedEvenings();
  w.db.exec("INSERT INTO later_things VALUES ('l3', 'z')");
  assert.deepEqual([said(await w.verify('2027-01-05T22:00:00.000Z')), (await w.verify('2027-01-05T22:00:00.000Z')).waiting], [[], 1]);

  // Cut off between the file and its record: the next seal puts that evening on record, where it follows on.
  const add = async () => { throw new Error('cut off'); };
  await assert.rejects(w.seal('2027-01-06', { add }));
  w.db.exec("INSERT INTO later_things VALUES ('l4', 'z')");
  assert.deepEqual(await w.seal('2027-01-07'), { state: 'sealed', rows: 1, putBack: ['2027-01-06'] });
  assert.deepEqual(said(await w.verify('2027-01-07T22:00:00.000Z')), []);

  // The same, but the file leaves a row of that table out between the evening before and itself.
  const gap = await announcedEvenings();
  gap.db.exec("INSERT INTO later_things VALUES ('l3', 'z'), ('l4', 'z')");
  const before = JSON.parse([...gap.files.values()].at(-1)), previous = await sha256([...gap.files.values()].at(-1));
  const upto = { ...before.upto, later_things: 4 }, row = { id: 'l4', what: 'z' };
  const text = JSON.stringify({ version: 1, date: '2027-01-06', previous, after: { ...before.upto, later_things: 3 }, upto, rows: [['later_things', 'l4', await rowHash('later_things', row)]] }), hash = await sha256(text), key = `journal/2027-01-06-${hash.slice(0, 16)}.json`;
  gap.files.set(key, text);
  assert.equal((await gap.seal('2027-01-07')).state, 'broken');
  await gap.add({ london_date: '2027-01-06', row_count: 1, manifest_hash: hash, prev_hash: previous, r2_key: key, created_at: 'x' });
  assert.deepEqual(said(await gap.verify()), ['2027-01-06 later_things: it does not begin where the one before it ends']);
}));
test('a guard of that name on another table is none of its own', () => version({ announced: ['later_things'] }, async () => {
  const w = world();
  w.db.exec(LATER('later_things')); w.db.exec("DROP TRIGGER later_things_no_update; CREATE TRIGGER later_things_no_update BEFORE UPDATE ON signals BEGIN SELECT RAISE(ABORT, 'x'); END");
  w.row('a1'); await w.seal('2027-01-04');
  assert.deepEqual(said(await w.verify()), ['no day later_things: it is announced for the journal and has lost a guard']);
}));
