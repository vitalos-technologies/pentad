#!/usr/bin/env node
// Schema check (DBS-001, DBS-002, JRN-001): the migrations apply to an empty SQLite database, and every journal
// table rejects UPDATE, DELETE and REPLACE. Rows written before a migration are still there, unchanged, after it, and no
// migration takes a journal guard away or changes journal rows. Uses Node's built-in SQLite (Node 22.13 or later). No dependencies.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { BEFORE_FIRST_DEPLOY, breaksTheCodeBefore, filledColumns, grownSinceDeploy, journalChanges, liveOrder, madeOf, shapeOf } from './migration_rules.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(process.argv[2] ?? path.join(root, 'packages/db/migrations'));
// Every table is a journal table unless it is named here (docs/46-database.md section 2), so a new one without its
// triggers fails.
const { tables: MANIFESTED, announced, manifests } = JSON.parse(fs.readFileSync(path.join(root, 'config/journal-tables.json'), 'utf8'));
const KNOWN_JOURNAL = [...MANIFESTED, manifests];
const PROVIDER = ['universe_members', 'raw_fetches', 'bars_daily', 'news_items', 'news_symbols', 'sec_filings', 'company_facts', 'earnings_events', 'analyst_recs', 'economic_events', 'coin_stats', 'list_reads'];
const ORDINARY = ['accounts', 'watchlist_items', 'followed_names', 'saved_news', 'price_alerts', 'move_watches', 'reminders', 'notifications', 'push_subscriptions', 'push_deliveries', 'notification_settings', 'idempotency_keys', 'ai_spend', 'broker_rounds', 'signals', 'intel_stories', 'intel_findings', 'intel_alert_prefs', 'intel_quiet_hours'];
// The Intelligence Engine's own rows (ADR-037): added and never changed, but no part of the journal and of its manifests.
const INTEL = ['intel_fetches', 'intel_articles', 'intel_mentions', 'intel_counts', 'intel_insiders', 'intel_events', 'intel_macro', 'intel_moods', 'intel_readings', 'intel_reports', 'intel_shadow_days', 'intel_shadow_trades', 'intel_notices', 'intel_news_sheets', 'intel_news_articles', 'intel_news_decisions', 'intel_news_drops', 'intel_news_notes'];

const db = new DatabaseSync(':memory:');
const files = fs.readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort();
if (!files.length) { console.error('no migrations found'); process.exit(1); }
const fails = [];
// Asked of this repository alone, not of a folder of migrations that a test hands over.
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
if (!process.argv[2]) {
  const grown = grownSinceDeploy(BEFORE_FIRST_DEPLOY, git);
  if (grown === null && process.env.GITHUB_ACTIONS) fails.push('the history is not all here, so it cannot be told whether the list of spared migrations has grown');
  for (const f of grown ?? []) fails.push(`${f} was put on the list of spared migrations after the first deploy (scripts/migration_rules.mjs)`);
}
/** A passkey that was removed proves nothing (migration 0012), so the rows that say so go in after the ones that use it. */
const removalsLast = (a, b) => (a === 'passkey_removals') - (b === 'passkey_removals');

// Each migration by itself, on a database that already holds a row in every journal table and in every provider table that has
// its guards by then (from 0011 on). A universe's last day is set by the app, never by a migration.
{
  const old = new DatabaseSync(':memory:');
  const guarded = t => old.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(`${t}_no_delete`) !== undefined;
  const isJournal = t => (PROVIDER.includes(t) ? guarded(t) : !ORDINARY.includes(t) && !t.startsWith('sqlite_'));
  const journal = () => old.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name).filter(isJournal).sort(removalsLast);
  files.forEach((f, k) => {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    const guards = old.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type = 'trigger'").all().filter(t => isJournal(t.tbl_name)).map(t => t.name);
    for (const what of journalChanges(sql, journal(), guards)) fails.push(`${f}: ${what}`);
    const shape = shapeOf(old);
    old.exec('PRAGMA ignore_check_constraints = ON');
    const before = journal().map(t => {
      const cols = old.prepare(`PRAGMA table_info(${t})`).all();
      // Of a run: its mark stays empty, and a run with this id is there (migration 0024).
      if (t === 'proposals') old.prepare("INSERT INTO runs (id, account_id, london_date, kind, universe_version, rules_hash, prompt_version, created_at) VALUES (?1, ?2, 'd', ?1, 'v', 'h', 'p', 't')").run(`run ${f}`, `before ${f}`);
      try { old.prepare(`INSERT INTO ${t} VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => (/INT/i.test(c.type) ? k : t === 'passkeys' && c.name === 'via' ? null : c.name === 'qty' ? String(k + 1) : t === 'proposals' && c.name === 'origin' ? null : t === 'proposals' && c.name === 'run_id' ? `run ${f}` : `before ${f}`))); } catch (e) { fails.push(`${t}: could not hold a row before ${f} (${e.message})`); }
      const read = `SELECT rowid AS row, ${cols.map(c => c.name).join(', ')} FROM ${t} ORDER BY rowid`;
      return { t, read, rows: old.prepare(read).all().map(r => JSON.stringify(r)) };
    });
    old.exec('PRAGMA ignore_check_constraints = OFF');
    try { old.exec(sql); } catch (e) { fails.push(`${f}: does not apply to a database that holds a journal (${e.message})`); }
    for (const what of filledColumns(shape, shapeOf(old), before.map(b => b.t))) fails.push(`${f}: ${what}`);
    if (!BEFORE_FIRST_DEPLOY.includes(f)) for (const what of breaksTheCodeBefore(shape, shapeOf(old), sql)) fails.push(`${f}: ${what}. The code before it still has to run (OPS-012)`);
    for (const { t, read, rows } of before) {
      let after = [];
      try { after = old.prepare(read).all().map(r => JSON.stringify(r)); } catch { /* the table or a column is gone: every row is missing */ }
      if (rows.some(r => !after.includes(r))) fails.push(`${f}: changed or lost journal rows in ${t}`);
    }
  });
}
for (const f of files) try { db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { fails.push(`${f}: does not apply to an empty database (${e.message})`); report(); }
// A new database takes them by their numbers, the live ones as they came into main. Both have to end as the same.
const order = process.argv[3]?.split(',') ?? (process.argv[2] ? null : liveOrder(files, 'packages/db/migrations', git));
if (order) {
  const live = new DatabaseSync(':memory:');
  let at = '';
  try { for (const f of order) { at = f; live.exec(fs.readFileSync(path.join(dir, f), 'utf8')); } } catch (e) { fails.push(`${at}: does not apply to the live databases, which had others before it (${e.message})`); at = null; }
  const ours = madeOf(db), theirs = madeOf(live);
  if (at !== null) for (const x of new Set([...ours, ...theirs])) if (!ours.includes(x) || !theirs.includes(x)) { const [type, name] = JSON.parse(x); fails.push(`the ${type} ${name} is another one on the live databases, which had the migrations in the order ${order.slice(-5).join(', ')}`); }
}

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name);
const JOURNAL = tables.filter(t => !PROVIDER.includes(t) && !ORDINARY.includes(t) && !INTEL.includes(t) && !t.startsWith('sqlite_'));
for (const t of KNOWN_JOURNAL) if (!JOURNAL.includes(t)) fails.push(`journal table ${t} is gone`);
for (const t of announced) if (tables.includes(t) || KNOWN_JOURNAL.includes(t) || !/^[a-z][a-z_]*$/.test(t)) fails.push(`${t} is announced in config/journal-tables.json and is here already, or is no name: the pull request that brings a table moves it from announced to tables`);
for (const t of JOURNAL) if (!KNOWN_JOURNAL.includes(t)) fails.push(`${t} is a new table: name it in this script as journal, provider data, the engine's or ordinary rows`);
for (const t of [...PROVIDER, ...ORDINARY, ...INTEL]) if (!tables.includes(t)) fails.push(`${t} is listed as not a journal table and does not exist`);

const IMMUTABLE = /journal is immutable/;
const refused = (t, what, sql, ...values) => refusedFor(IMMUTABLE, t, what, sql, ...values);
const refusedFor = (reason, t, what, sql, ...values) => {
  try { db.prepare(sql).run(...values); fails.push(`${t}: ${what} was allowed`); } catch (e) { if (!reason.test(e.message)) fails.push(`${t}: ${what} failed for the wrong reason (${e.message})`); }
};
// A passkey needs a proof for adding one, and a proof needs a passkey and a question (migration 0012): one set for each row below.
db.exec('PRAGMA ignore_check_constraints = ON');
const proof = (id, account, purpose, subject = null, generation = 1) => {
  db.prepare("INSERT INTO passkeys (id, account_id, host, public_key, name, generation, created_at) VALUES (?, ?, ?, 'k', 'n', ?, 't')").run(`key-${id}`, account, account, generation);
  db.prepare("INSERT INTO passkey_challenges (id, account_id, purpose, subject_id, mode, host, generation, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'z', 't')").run(id, account, purpose, subject, account, account, generation);
  db.prepare("INSERT INTO passkey_uses (id, challenge_id, passkey_id, sign_count, created_at) VALUES (?, ?, ?, 0, ?)").run(`use-${id}`, id, `key-${id}`, account);
};
for (const tag of [1, 2, 5]) proof(`add${tag}`, `v${tag}`, 'add', null, tag);
db.prepare("INSERT INTO passkey_challenges (id, account_id, purpose, mode, host, generation, expires_at, created_at) VALUES ('v5', 'v5', 'x', 'v5', 'v5', 5, 'z', 't')").run();
// A reset needs a code that was typed back; the first two rows of each table do that for the first two resets.
db.exec("INSERT INTO passkey_codes (id, account_id, code_hash, generation, created_at) VALUES ('c5', 'v5', 'h5', 5, 't')");
db.exec("INSERT INTO passkey_codes_typed (id, code_id, created_at) VALUES ('t5', 'c5', 't')");
// A proposal comes from a run of its account (migration 0024).
const cameFrom = (run, account) => db.prepare("INSERT INTO runs (id, account_id, london_date, kind, universe_version, rules_hash, prompt_version, created_at) VALUES (?, ?, 'd', ?, 'v', 'h', 'p', 't')").run(run, account, run);
for (const tag of [1, 2, 3, 4, 5]) cameFrom(`run${tag}`, `v${tag}`);
cameFrom('r', 'a');
db.exec('PRAGMA ignore_check_constraints = OFF');
for (const t of JOURNAL.toSorted(removalsLast)) {
  // An end is of an incident that exists (migration 0019), so that only the clash can be what refuses these.
  if (t === 'incident_ends') for (const tag of [1, 2, 3, 4, 5]) db.exec(`INSERT INTO incidents (id, account_id, mode, kind, about, seen_at, created_at) SELECT 'v${tag}', 'v', 'paper', 'k', 'end${tag}', '2026-12-29T15:00:00Z', 't' WHERE NOT EXISTS (SELECT 1 FROM incidents WHERE id = 'v${tag}')`);
  const cols = db.prepare(`PRAGMA table_info(${t})`).all();
  const names = cols.map(c => c.name);
  // A quantity has to be one, here as above (migration 0008).
  const row = tag => cols.map(c => (/INT/i.test(c.type) ? tag : t === 'proposals' && c.name === 'origin' ? null : t === 'proposals' && c.name === 'run_id' ? `run${tag}` : t === 'passkeys' && c.name === 'via' ? `add${tag}` : t === 'passkey_uses' && c.name === 'passkey_id' ? `key-add${tag}` : t === 'passkey_resets' && c.name === 'code_id' && tag === 5 ? 'c5' : c.name === 'qty' ? String(tag) : `v${tag}`));
  const insert = (verb, extra = []) => `${verb} INTO ${t} (${[...extra, ...names].join(', ')}) VALUES (${[...extra, ...names].map(() => '?').join(', ')})`;
  // Any value is accepted here: this is about the triggers.
  db.exec('PRAGMA ignore_check_constraints = ON');
  try { db.prepare(insert('INSERT')).run(...row(1)); db.prepare(insert('INSERT')).run(...row(2)); } catch (e) { fails.push(`${t}: could not insert two different rows (${e.message})`); continue; }
  const before = JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all());
  // A publication is of a run that exists (migration 0014), so that only the clash can be what refuses these.
  if (t === 'publications') for (const tag of [3, 4, 5]) db.exec(`INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('v${tag}', 'v${tag}', 'v${tag}', 'v', 'h', 'p', 't')`);

  for (const c of names) refused(t, `UPDATE of ${c}`, `UPDATE ${t} SET ${c} = ${c}`);
  refused(t, 'DELETE', `DELETE FROM ${t}`);
  // The seal names each row by its key, and SQLite takes a text key without a value unless the column or a guard says no (migration 0028).
  const keyed = cols.filter(c => c.pk).map(c => c.name), nameless = row(5).map((v, k) => (keyed.includes(names[k]) ? null : v));
  if (!keyed.length) fails.push(`${t} has no primary key`);
  refusedFor(/a journal row needs its key|NOT NULL constraint|publication refused/, t, 'INSERT without its key', insert('INSERT'), ...nameless);
  for (const verb of ['INSERT OR IGNORE', 'INSERT OR REPLACE']) { try { db.prepare(insert(verb)).run(...nameless); } catch { /* refused, as it should be. What matters is that no such row is there */ } }
  if (keyed.some(k => db.prepare(`SELECT 1 FROM ${t} WHERE ${k} IS NULL`).get())) fails.push(`${t}: a row without its key was taken`);
  // A row that clashes on one key only, for the primary key and for each UNIQUE key by itself.
  const indexes = db.prepare(`PRAGMA index_list(${t})`).all().filter(x => x.unique);
  const unique = indexes.filter(x => !x.partial).map(x => db.prepare(`PRAGMA index_info(${x.name})`).all().map(c => c.name));
  if (!unique.length) fails.push(`${t} has no key`);
  for (const key of unique) {
    const old = row(1), clash = row(3).map((v, k) => (key.includes(names[k]) ? old[k] : v));
    for (const verb of ['INSERT OR REPLACE', 'REPLACE']) refused(t, `${verb} on ${key.join(' and ')}`, insert(verb), ...clash);
  }
  refused(t, 'INSERT OR REPLACE on rowid', insert('INSERT OR REPLACE', ['rowid']), 1, ...row(4));
  for (const rowid of [-1, 0]) refused(t, `INSERT with rowid ${rowid}`, insert('INSERT', ['rowid']), rowid, ...row(5));
  // A key that holds only for some rows: WHERE column IN ('a','b').
  for (const { name } of indexes.filter(x => x.partial)) {
    const { sql } = db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name);
    const [, column, list] = /WHERE (\w+) IN \(([^)]+)\)$/.exec(sql) ?? [];
    if (!column) { fails.push(`${t}: this script cannot read the rule of ${name}`); continue; }
    const values = list.split(',').map(v => v.trim().slice(1, -1));
    const key = db.prepare(`PRAGMA index_info(${name})`).all().map(c => c.name);
    const own = new Set(unique.flat());
    // The second row is the first again under its own ids, so only the partial key can clash.
    const first = value => row(6).map((v, k) => (names[k] === column ? value : names[k] === 'side' ? 'buy' : v));
    const second = (from, value) => row(7).map((v, k) => (names[k] === column ? value : own.has(names[k]) ? v : from[k]));
    db.exec('SAVEPOINT partial');
    // Orders and confirmations need a proposal the Owner said yes to (migration 0004), and that one a run and a call (migration 0024).
    db.exec("INSERT INTO runs (id, account_id, london_date, kind, universe_version, rules_hash, prompt_version, created_at) VALUES ('v6', 'v6', 'v6', 'v6v6', 'v', 'h', 'p', 't')");
    db.exec("INSERT INTO calls (rowid, id, run_id, account_id, symbol, action, reason, held, opened, created_at) VALUES (600, 'v6v6', 'v6', 'v6', 'v6', 'buy', 'r', 0, 0, 't')");
    db.exec(`INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, limit_price, stop_price, max_cost_cents, reference_price, initial_status, mode, created_at) VALUES ('v6', 'v6', 'v6', 'v6v6', 'v6', 'buy', '6', 'v6', 'v6', 'v6', 6, '1', 'awaiting_approval', 'v6', 't')`);
    // The newest event has to be an approval (migration 0007).
    db.exec("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES ('approved', 'v6', 'approved', 't')");
    // And the yes a passkey's proof for it (migration 0012).
    proof('six', 'v6', 'confirm', 'v6');
    if (t !== 'proposal_events') db.exec("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES ('yes', 'v6', 'confirmed', 'v6')");
    const old = first(values[0]);
    db.prepare(insert('INSERT')).run(...old);
    for (const value of values) for (const verb of ['INSERT OR REPLACE', 'REPLACE']) refusedFor(value === values[0] ? IMMUTABLE : /journal is immutable|order refused/, t, `${verb} on ${key.join(' and ')} with ${column} ${value}`, insert(verb), ...second(old, value));
    db.exec('ROLLBACK TO partial; RELEASE partial');
  }
  if (JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all()) !== before) fails.push(`${t}: its rows changed`);
  db.exec('PRAGMA ignore_check_constraints = OFF');
}
// Provider data is kept as it came: no change, no removal, and a clash is refused (migration 0011).
const KEPT = /provider data is kept/;
db.exec('PRAGMA ignore_check_constraints = ON');
for (const t of PROVIDER.filter(p => tables.includes(p))) {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all(), names = cols.map(c => c.name);
  const row = tag => cols.map(c => (c.name === 'valid_to' ? null : /INT/i.test(c.type) ? tag : `v${tag}`));
  for (const tag of [1, 2]) db.prepare(`INSERT INTO ${t} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...row(tag));
  const all = () => JSON.stringify(db.prepare(`SELECT rowid AS place, * FROM ${t} ORDER BY rowid`).all()), before = all();
  for (const c of names) refusedFor(KEPT, t, `UPDATE of ${c}`, `UPDATE ${t} SET ${c} = ${c}`);
  refusedFor(KEPT, t, 'DELETE', `DELETE FROM ${t}`);
  const keys = db.prepare(`PRAGMA index_list(${t})`).all().filter(x => x.unique).map(x => db.prepare(`PRAGMA index_info(${x.name})`).all().map(c => c.name));
  if (!keys.length) fails.push(`${t} has no key`);
  const sqlFor = (verb, extra = []) => `${verb} INTO ${t} (${[...extra, ...names].join(', ')}) VALUES (${[...extra, ...names].map(() => '?').join(', ')})`;
  for (const verb of ['INSERT OR REPLACE', 'REPLACE', 'INSERT OR IGNORE', 'INSERT']) {
    for (const key of keys) refusedFor(KEPT, t, `${verb} on ${key.join(' and ')}`, sqlFor(verb), ...row(3).map((v, k) => (key.includes(names[k]) ? row(1)[k] : v)));
    refusedFor(KEPT, t, `${verb} on rowid`, sqlFor(verb, ['rowid']), 1, ...row(4));
  }
  for (const rowid of [-1, 0]) refusedFor(KEPT, t, `INSERT with rowid ${rowid}`, `INSERT INTO ${t} (rowid, ${names.join(', ')}) VALUES (?, ${names.map(() => '?').join(', ')})`, rowid, ...row(5));
  if (all() !== before) fails.push(`${t}: its rows changed`);
}
db.exec('PRAGMA ignore_check_constraints = OFF');
db.exec('PRAGMA ignore_check_constraints = ON');
for (const t of INTEL.filter(p => tables.includes(p))) {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all();
  db.prepare(`INSERT INTO ${t} VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => (/INT/i.test(c.type) ? 1 : 'v')));
  for (const c of cols) refusedFor(/kept as it came/, t, `UPDATE of ${c.name}`, `UPDATE ${t} SET ${c.name} = ${c.name}`);
  refusedFor(/kept as it came/, t, 'DELETE', `DELETE FROM ${t}`);
}
db.exec('PRAGMA ignore_check_constraints = OFF');
// A universe that ends gets its last day once, and nothing else of it changes.
try { db.exec("UPDATE universe_members SET valid_to = '2027-01-02'"); } catch (e) { fails.push(`a universe should end once (${e.message})`); }
for (const again of ["'2027-02-06'", 'NULL']) refusedFor(KEPT, 'universe_members', 'a second end', `UPDATE universe_members SET valid_to = ${again}`);

// A table that is not in the journal list must still be changeable (the triggers are not too broad).
db.exec("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES ('a', 1, 'AAA', 't')");
try { db.exec("UPDATE watchlist_items SET symbol = 'BBB' WHERE slot = 1"); db.exec('DELETE FROM watchlist_items'); } catch (e) { fails.push(`watchlist_items should be changeable (${e.message})`); }

// What a call cost is written once (AGT-006), and never as less than nothing or as anything but a whole number.
db.exec("INSERT INTO ai_spend (id, london_date, model, reserved_micro, created_at) VALUES ('a', 'd', 'm', 5, 't')");
for (const bad of ['-1', '0.5', "'x'"]) refusedFor(/CHECK constraint/, 'ai_spend', `a cost of ${bad}`, `UPDATE ai_spend SET settled_micro = ${bad}`);
try { db.exec('UPDATE ai_spend SET settled_micro = 3'); } catch (e) { fails.push(`ai_spend should be settled once (${e.message})`); }
for (const again of ['4', 'NULL']) refusedFor(/settled once/, 'ai_spend', 'a second settling', `UPDATE ai_spend SET settled_micro = ${again}`);
// And a row stays, with what was set aside for it.
refusedFor(/rows stay/, 'ai_spend', 'DELETE', 'DELETE FROM ai_spend');
for (const c of ['id', 'london_date', 'model', 'reserved_micro', 'created_at']) refusedFor(/keeps what was reserved/, 'ai_spend', `UPDATE of ${c}`, `UPDATE ai_spend SET ${c} = ${c}`);
for (const verb of ['INSERT OR REPLACE', 'REPLACE', 'INSERT OR IGNORE']) refusedFor(/has this call already/, 'ai_spend', verb, `${verb} INTO ai_spend (id, london_date, model, reserved_micro, created_at) VALUES ('a', 'd', 'm', 0, 't')`);

// A proposal says whether it is for paper or live.
const proposal = mode => `INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES ('m', 'r', 'a', 'c', 's', 'buy', '1', 'limit', '1', 'awaiting_approval', ${mode}, 't')`;
refusedFor(/paper or live/, 'proposals', 'one without a mode', proposal('NULL'));

// The first passkey needs no proof, and there is one first (ADR-018), also after it was removed.
const passkey = (id, account, via, generation = 1) => `INSERT INTO passkeys (id, account_id, host, public_key, name, via, generation, created_at) VALUES ('${id}', '${account}', 'h', 'k', 'n', ${via}, ${generation}, 't')`;
const given = ["INSERT INTO passkey_challenges (id, account_id, purpose, mode, host, generation, expires_at, created_at) VALUES ('c', 'a', 'add', 'paper', 'h', 1, 'u', 's')", "INSERT INTO passkey_uses (id, challenge_id, passkey_id, sign_count, created_at) VALUES ('u', 'c', 'one', 0, 't')"];
try { for (const sql of [passkey('one', 'a', 'NULL'), ...given, passkey('two', 'a', "'c'"), passkey('other', 'b', 'NULL')]) db.exec(sql); } catch (e) { fails.push(`passkeys: a passkey that is allowed was refused (${e.message})`); }
db.exec("INSERT INTO passkey_removals (id, passkey_id, created_at) VALUES ('r', 'other', 't')");
for (const account of ['a', 'b']) refusedFor(/has had one/, 'passkeys', 'a second first one', passkey('three', account, 'NULL'));
for (const bad of ['0', '-1', '1.5', "'x'"]) refusedFor(/CHECK constraint/, 'passkeys', `generation ${bad}`, passkey('five', 'c', 'NULL', bad));
refusedFor(/NOT NULL constraint/, 'passkeys', 'one without a generation', passkey('six', 'c', 'NULL', 'NULL'));
refusedFor(IMMUTABLE, 'passkeys', 'a second one with the same proof', passkey('four', 'a', "'c'"));

// The same incident is one until it is over; an end has its incident, comes after it was seen, and comes once (migration 0019).
const incident = (id, about, seen = '2026-12-29T15:00:00Z', kind = 'no_stop', account = 'a') => `INSERT INTO incidents (id, account_id, mode, kind, about, seen_at, created_at) VALUES ('${id}', '${account}', 'paper', '${kind}', '${about}', '${seen}', 't')`;
const end = (of, at) => `INSERT INTO incident_ends (id, incident_id, over_at, created_at) VALUES ('end-${of}', '${of}', '${at}', 't')`;
db.exec(incident('i1', 'o1'));
refusedFor(/the same one is not over/, 'incidents', 'a second one that is not over', incident('i2', 'o1'));
refusedFor(/not of an incident/, 'incident_ends', 'an end of nothing', end('nobody', '2026-12-29T16:00:00Z'));
refusedFor(/seen before it/, 'incident_ends', 'an end before the start', end('i1', '2026-12-29T14:59:59.999Z'));
// The same second with and without its thousandths: as text the later one would come first.
try { for (const sql of [end('i1', '2026-12-29T15:00:00.500Z'), incident('i2', 'o1'), incident('i3', 'o2'), incident('i4', 'o1', undefined, 'late'), incident('i6', 'o1', undefined, undefined, 'b')]) db.exec(sql); } catch (e) { fails.push(`incidents: one that is allowed was refused (${e.message})`); }
refusedFor(IMMUTABLE, 'incident_ends', 'a second end', `INSERT INTO incident_ends (id, incident_id, over_at, created_at) VALUES ('again', 'i1', '2026-12-29T17:00:00Z', 't')`);
// The seal tells rows apart by their id, and SQLite takes a text key without one unless the column says no.
refusedFor(/NOT NULL constraint failed: incidents.id/, 'incidents', 'one without an id', incident('none', 'o7').replace("'none'", 'NULL'));
refusedFor(/NOT NULL constraint failed: incident_ends.id/, 'incident_ends', 'an end without an id', end('i2', '2026-12-29T16:00:00Z').replace("'end-i2'", 'NULL'));
for (const bad of ['', 'No stop', 'a-b']) refusedFor(/CHECK constraint/, 'incidents', `the kind "${bad}"`, incident('i5', 'o5', undefined, bad));
for (const bad of ['soon', '', '12', 'now', '2026-12-29', '2026-13-29T15:00:00Z']) {
  refusedFor(/CHECK constraint/, 'incidents', `seen at "${bad}"`, incident('i5', 'o5', bad));
  refusedFor(/CHECK constraint|seen before it/, 'incident_ends', `over at "${bad}"`, end('i2', bad));
}

function report() {
  console.error(`schema check FAILED (${fails.length}):`);
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
if (fails.length) report();
console.log(`schema check passed: ${files.length} migration(s), ${tables.length} tables, ${JOURNAL.length} journal tables immutable, ${PROVIDER.length} provider tables and ${INTEL.length} of the engine's kept`);
