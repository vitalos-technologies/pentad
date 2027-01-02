// DAT-060, OPS-010: a database with everything in it goes out as an export and comes back the same, guards and all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LEFT_OUT, exportLines, restorable } from '../../services/worker/src/storage/export.ts';
import { sealJournal } from '../../services/worker/src/storage/manifest.ts';
import { drill, keyFor, queryOf, readerFor, rebuild, stopAll, stopped, unpacked } from '../restore_export.mjs';

const dir = path.join(import.meta.dirname, '..', '..', 'packages/db/migrations');
const T = '2027-01-04T21:40:00.000Z';
const kept = files => ({ read: async k => files.get(k) ?? null, list: async () => [...files.keys()] });
/** The live database: as D1 has it, with its own two tables, and rows that only the right order of events lets in. */
async function live() {
  const db = new DatabaseSync(':memory:'), files = new Map();
  db.exec('CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB) WITHOUT ROWID; CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) { db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(f); }
  const add = (table, row) => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row));
  add('accounts', { id: 'a', owner_email: 'owner@example.invalid', created_at: T });
  // From a run that is there, and with its call by the time of the yes (migration 0024).
  add('runs', { id: 'r', account_id: 'a', london_date: '2027-01-04', universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: T });
  add('calls', { id: 'c', run_id: 'r', account_id: 'a', symbol: 'NOVA', action: 'buy', reason: 'r', held: 0, opened: 1, created_at: T });
  add('proposals', { id: 'p', run_id: 'r', account_id: 'a', call_id: 'c', symbol: 'NOVA', side: 'buy', qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', created_at: T });
  // A yes takes the Owner's passkey, used in the same write (migration 0012).
  add('passkeys', { id: 'k', account_id: 'a', host: 'h', public_key: 'k', name: 'Phone', generation: 1, created_at: T });
  add('passkey_challenges', { id: 'q', account_id: 'a', purpose: 'confirm', subject_id: 'p', terms_hash: 't', mode: 'paper', host: 'h', generation: 1, expires_at: T, created_at: T });
  add('passkey_uses', { id: 'u', challenge_id: 'q', passkey_id: 'k', sign_count: 0, created_at: T });
  for (const status of ['approved', 'confirmed']) add('proposal_events', { id: status, proposal_id: 'p', status, note: "It's; a \"note\"\nof two lines, 50% £ — 日本", created_at: T });
  add('orders', { id: 'o', account_id: 'a', proposal_id: 'p', client_order_id: 'x', broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'buy', purpose: 'entry', order_type: 'limit', time_in_force: 'day', qty: '1', created_at: T });
  for (let k = 0; k < 2500; k++) add('bars_daily', { symbol: `S${k}`, session_date: '2027-01-04', open: '1.10', high: '2', low: '1', close: '1.5', volume: '0', price_source: 'sip', fetched_at: T });
  for (const slot of [1, 2, 3]) add('watchlist_items', { account_id: 'a', slot, symbol: `S${slot}`, updated_at: T });
  db.exec('DELETE FROM watchlist_items WHERE slot = 2'); // a gap in the row numbers
  await sealJournal({ query: queryOf(db), files: kept(files), put: async (k, t) => { files.set(k, t); }, add: async r => { add('journal_manifests', r); } }, '2027-01-04', T);
  return { db, files, add };
}
const lines = async db => { const all = []; for await (const l of exportLines(queryOf(db), T)) all.push(l); return `${all.join('\n')}\n`; };
const contents = db => Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name NOT LIKE '!_cf%' ESCAPE '!' ORDER BY name").all().map(({ name }) => [name, db.prepare(`SELECT rowid AS place, * FROM ${name} ORDER BY rowid`).all().map(r => ({ ...r }))]));
const schema = db => db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name <> '_cf_KV' ORDER BY type, name").all().map(r => ({ ...r }));

test('it comes back the same: every row with its number, every table, index, view and guard', async () => {
  const { db } = await live(), { db: back, counts } = rebuild(await lines(db));
  assert.deepEqual(contents(back), contents(db));
  assert.deepEqual(schema(back), schema(db));
  assert.deepEqual([counts.bars_daily, counts.d1_migrations, counts._cf_KV], [2500, fs.readdirSync(dir).length, undefined]);
  assert.throws(() => back.exec("UPDATE bars_daily SET close = '9'"), /provider data is kept/);
  assert.throws(() => back.exec('DELETE FROM orders'), /journal is immutable/);
  back.exec("INSERT INTO d1_migrations (name) VALUES ('next')"); // the next migration goes on where they stopped
});

/** Where a CHECK ties columns to each other, or asks for a form, a value by hand. */
const BY_HAND = { listed_events: { amount: null }, incidents: { kind: 'no_stop', seen_at: T }, incident_ends: { over_at: T }, sec_filings: { form: '8-K', items: '4.02,9.01' }, intel_news_decisions: { why: null }, saved_lists: { name: `it's; a "text" — 日本`, symbols_json: '["NOVA","BTC/USD"]' }, notification_settings: { muted: '["proposals"]' },
  limit_changes: { from_value: 1000, to_value: 800, counts_from: T, created_at: T, use_id: null, raise_id: null, cause: null }, runs: { limits_json: null } };
/** Puts a row into every table that has none, whatever its guards say: what a CHECK allows, else a text with all that is awkward, or a number. */
function fill(db) {
  const guards = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").all();
  for (const { name } of guards) db.exec(`DROP TRIGGER ${name}`);
  for (const { name: table, sql } of db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name <> '_cf_KV'").all()) {
    if (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n) continue;
    const columns = db.prepare(`PRAGMA table_info(${table})`).all(), value = ({ name, type }) => {
      if (name in (BY_HAND[table] ?? {})) return BY_HAND[table][name];
      const allowed = new RegExp(`\\b${name}\\s+IN\\s*\\(\\s*('[^']*'|-?\\d+)`, 'i').exec(sql)?.[1];
      if (allowed) return allowed.startsWith("'") ? allowed.slice(1, -1) : Number(allowed);
      return /INT/i.test(type) ? 1 : /REAL|NUM/i.test(type) ? 1.5 : `${name}: it's; a "text"\nof two lines — 日本`;
    };
    try { db.prepare(`INSERT INTO ${table} (${columns.map(c => c.name).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...columns.map(value)); } catch (e) { throw new Error(`no row could be made for ${table}, so nothing shows that it comes back: ${e.message}`, { cause: e }); }
  }
  for (const { sql } of guards) db.exec(sql);
}

test('every table the migrations make comes back with its rows and its guards: a migration that breaks the restore fails here', async () => {
  const { db } = await live();
  fill(db);
  const { db: back, counts } = rebuild(await lines(db)), empty = Object.keys(counts).filter(t => !counts[t]);
  assert.deepEqual(empty, []);
  // The engine's largest tables come back empty: what they held is in R2 (docs/36-intelligence.md).
  assert.deepEqual([...Object.keys(counts), ...LEFT_OUT].sort(), Object.keys(contents(db)).sort());
  assert.deepEqual(contents(back), { ...contents(db), ...Object.fromEntries(LEFT_OUT.map(t => [t, []])) });
  assert.deepEqual(schema(back), schema(db));
});

test('the journal verifies on the copy, and the chain goes on from there', async () => {
  const { db, files } = await live(), text = await lines(db);
  files.set('journal/2027-01-04-made-after-the-export.json', 'x'); files.set('journal/2027-01-05-x.json', 'x');
  assert.match(await drill(text, kept(files)), /^the export of 2027-01-04T21:40:00\.000Z restores: \d+ tables, \d+ rows\. All trading is stopped in it\. After it, the journal adds up: 1 manifests, 9 rows, 0 rows wait/);
  for (const k of [...files.keys()].slice(1)) files.delete(k);
  const { db: back } = rebuild(text);
  back.exec("INSERT INTO run_events (id, run_id, status, created_at) VALUES ('new', 'r', 'running', 'x')");
  assert.deepEqual(await sealJournal({ query: queryOf(back), files: kept(files), put: async () => {}, add: async () => {} }, '2027-01-05', T), { state: 'sealed', rows: 1 });
});

test('a journal row changed in the export is found; so is one that is missing', async () => {
  const { db, files } = await live(), text = await lines(db);
  await assert.rejects(drill(text.replace('"x","fake"', '"y","fake"'), kept(files)), /2027-01-04 orders: a row was changed/);
  assert.throws(() => restorable(text.replace(/\n\[1,"o",[^\n]*/, '')), /says 1 rows of orders and holds 0/);
});

test('a manifest from before the export that its database does not know is found', async () => {
  const { db, files } = await live(), text = await lines(db);
  files.set('journal/2027-01-03-x.json', 'x');
  await assert.rejects(drill(text, kept(files)), /2027-01-03 manifest: a manifest is in R2 and not on record/);
});

test('a restore never brings trading back: every account starts stopped, whatever the export says', async () => {
  const { db, add } = await live(), state = d => d.prepare('SELECT account_id AS a, state AS s FROM v_switch_state ORDER BY account_id').all().map(r => `${r.a} ${r.s}`);
  add('accounts', { id: 'b', owner_email: 'b@example.invalid', created_at: T });
  const text = await lines(db); // before the Owner stops trading
  add('switch_events', { id: 's', account_id: 'a', state: 'on', cause: 'owner', created_at: T });
  const { db: back } = rebuild(text);
  assert.deepEqual([state(db), state(back)], [['a on'], []]);
  stopped(back, '2027-01-05T09:00:00.000Z');
  assert.deepEqual(state(back), ['a on', 'b on']);
  // What `sql` writes: the statements of the export, and this one last.
  const again = new DatabaseSync(':memory:'); again.exec([...restorable(text).statements, stopAll('2027-01-05T09:00:00.000Z')].map(s => `${s};`).join('\n'));
  assert.deepEqual(state(again), ['a on', 'b on']);
  const broken = rebuild(text).db; broken.exec('DROP VIEW v_switch_state; CREATE VIEW v_switch_state AS SELECT account_id, \'off\' AS state FROM switch_events');
  assert.throws(() => stopped(broken, T), /would not be stopped/);
});

test('the export is found by the files alone, the newest or a day', () => {
  const keys = ['exports/monthly/2027-01.ndjson.gz', 'exports/daily/2027-01-09.ndjson.gz', 'exports/daily/2027-01-10.ndjson.gz', 'exports/daily/zz.ndjson.gz', 'exports/daily/2027-01-11.ndjson.gz.old'];
  assert.equal(keyFor(keys), 'exports/daily/2027-01-10.ndjson.gz');
  assert.equal(keyFor(keys, '2027-01-09'), 'exports/daily/2027-01-09.ndjson.gz');
  assert.equal(keyFor(keys, '2027-01'), 'exports/monthly/2027-01.ndjson.gz');
  assert.throws(() => keyFor(keys, '2027-01-08'), /no export of 2027-01-08\. The daily ones go from 2027-01-09 to 2027-01-10/);
  assert.throws(() => keyFor(keys, '../x'), /a day is written/);
  assert.throws(() => keyFor([]), /there is no export yet/);
});

test('a pair for one bucket is used when it is there, whole, and the token only without it', () => {
  const pair = { R2_ACCESS_KEY_ID: 'i', R2_SECRET_ACCESS_KEY: 's', CLOUDFLARE_ACCOUNT_ID: 'a' }, ask = env => readerFor(env, given => ['pair', given], () => ['token']);
  assert.deepEqual(ask(pair), ['pair', { account: 'a', id: 'i', secret: 's' }]);
  for (const left of Object.keys(pair)) assert.throws(() => ask({ ...pair, [left]: undefined }), /belong together: set all three/, left);
  assert.deepEqual([ask({}), ask({ CLOUDFLARE_ACCOUNT_ID: 'a' })], [['token'], ['token']]);
});

test('a damaged file never prints a piece of itself', async () => {
  const text = (await lines((await live()).db)).replace(/owner@example\.invalid/g, 'SECRET-WORD'), all = text.trim().split('\n');
  const at = all.findIndex(l => l.includes('SECRET-WORD')), swap = (k, to) => all.map((l, i) => (i === k ? to(l) : l)).join('\n');
  const damaged = [
    swap(at, l => l.replace('"SECRET-WORD"', '"SECRET-WORD')), swap(at, l => l.replace('"SECRET-WORD"', 'SECRET-WORD')), swap(at, l => l.replace(/^\[1/, '["SECRET-WORD"')),
    swap(1, l => l.replace('CREATE TABLE accounts', 'CREATE TABLE SECRET-WORD accounts')), swap(1, l => l.replace('"name":"accounts"', '"name":"SECRET-WORD"')),
    swap(0, l => l.replace(T, 'SECRET-WORD')), swap(all.length - 1, l => l.replace('"accounts"', '"SECRET-WORD"')), swap(at - 1, l => l.replace('"accounts"', '"SECRET-WORD"')),
    text.replace('"SECRET-WORD"', '"SECRET\\u0000-WORD"'),
  ];
  for (const [k, d] of damaged.entries()) await assert.rejects(drill(d, kept(new Map())), e => e.message.length > 10 && !/SECRET|WORD/.test(e.message), `case ${k}`);
  assert.throws(() => unpacked(Buffer.from('SECRET-WORD')), /cannot be unpacked/);
});

test('a row that could not be put back is named as the export is written', async () => {
  // Node's SQLite reads a text only up to a zero byte, and D1 reads all of it (export.test.ts has it on D1).
  const asD1 = db => async (sql, ...v) => (await queryOf(db)(sql, ...v)).map(r => (r.symbol === 'ZERO' ? { ...r, symbol: 'a\0b' } : r));
  const end = async db => { const all = exportLines(asD1(db), T); for (;;) { const n = await all.next(); if (n.done) return n.value; } };
  const { db, add } = await live(), story = (id, headline) => add('news_items', { id, provider: 'p', provider_id: id, headline, url: 'u', published_at: T, headline_key: 'k', fetched_at: T });
  story('n1', 'é'.repeat(45_000)); story('n2', 'a text that says \\u0000 in letters');
  assert.deepEqual(await end(db), []);
  add('watchlist_items', { account_id: 'a', slot: 9, symbol: 'ZERO', updated_at: T });
  assert.deepEqual(await end(db), ['watchlist_items']);
  story('n3', 'é'.repeat(55_000));
  assert.deepEqual((await end(db)).sort(), ['news_items', 'watchlist_items']);
});

test('a file that is cut off, or something else, is refused', async () => {
  const text = await lines((await live()).db), all = text.trim().split('\n');
  for (const n of [1, 2, 5, all.length - 1]) assert.throws(() => restorable(all.slice(0, n).join('\n')), /cut off|not an export/);
  for (const other of ['', '{}', '{"pentad":"export","version":2}\n{}']) assert.throws(() => restorable(other), /not an export/);
  assert.throws(() => restorable(text.slice(0, -40)));
});

test('no statement is longer than D1 takes, and one row that would be is an error', async () => {
  const { db, add } = await live(), size = async () => Math.max(...restorable(await lines(db)).statements.map(s => Buffer.byteLength(s)));
  assert.ok(await size() <= 100_000);
  add('news_items', { id: 'n1', provider: 'p', provider_id: '1', headline: 'é'.repeat(45_000), url: 'u', published_at: T, headline_key: 'k', fetched_at: T });
  assert.ok(await size() <= 100_000);
  add('news_items', { id: 'n2', provider: 'p', provider_id: '2', headline: 'é'.repeat(55_000), url: 'u', published_at: T, headline_key: 'k', fetched_at: T });
  await assert.rejects(size(), /news_items is too long/);
});

test('rows that come while it is read are for the next one', async () => {
  const { db, add } = await live(); let once = true;
  const query = async (sql, ...v) => { const got = await queryOf(db)(sql, ...v); if (once && sql.includes('MAX(rowid)')) { once = false; add('accounts', { id: 'b', owner_email: 'b@example.invalid', created_at: T }); } return got; };
  const all = []; for await (const l of exportLines(query, T)) all.push(l);
  assert.equal(restorable(all.join('\n')).counts.accounts, 1);
});

test('passkeys come back with the generation they were made in, so raising it in R2 ends them all', async () => {
  const { db, add } = await live();
  const columns = db.prepare("SELECT name, type FROM pragma_table_info('passkeys')").all();
  add('passkeys', Object.fromEntries(columns.map(({ name, type }) => [name, name === 'generation' ? 3 : name === 'via' ? null : /INT/i.test(type) ? 1 : `v-${name}`])));
  const { db: back } = rebuild(await lines(db)), count = generation => back.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE generation = ?').get(generation).n;
  assert.deepEqual([count(3), count(4)], [1, 0]); // the number in force stands in R2 and not in here: the runbook has it raised by hand
});
