#!/usr/bin/env node
// Schema check (DBS-001, DBS-002, JRN-001): the migrations apply to an empty SQLite database, and every journal
// table rejects UPDATE, DELETE and REPLACE. Rows written before a migration are still there, unchanged, after it, and no
// migration takes a journal guard away or changes journal rows. Uses Node's built-in SQLite (Node 22.13 or later). No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { journalChanges } from './migration_rules.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(process.argv[2] ?? path.join(root, 'packages/db/migrations'));
// Every table is a journal table unless it is named here (docs/46-database.md section 2), so a new one without its
// triggers fails.
const KNOWN_JOURNAL = ['runs', 'run_events', 'job_runs', 'fact_sheets', 'agent_calls', 'verdicts', 'candidates', 'calls', 'rejected_actions', 'proposals', 'proposal_events', 'risk_reviews', 'owner_actions', 'orders', 'order_events', 'fills', 'external_events', 'equity_snapshots', 'trial_segments', 'grades', 'switch_events', 'loss_days', 'listed_splits', 'listed_events', 'journal_manifests'];
const PROVIDER = ['universe_members', 'raw_fetches', 'bars_daily', 'news_items', 'news_symbols', 'sec_filings', 'company_facts', 'earnings_events', 'analyst_recs', 'economic_events', 'coin_stats'];
const ORDINARY = ['accounts', 'watchlist_items', 'saved_news', 'price_alerts', 'reminders', 'notifications', 'push_subscriptions', 'idempotency_keys', 'ai_spend'];

const db = new DatabaseSync(':memory:');
const files = fs.readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort();
if (!files.length) { console.error('no migrations found'); process.exit(1); }
const fails = [];

// Each migration by itself, on a database that already holds a row in every journal table.
{
  const old = new DatabaseSync(':memory:');
  const isJournal = t => !PROVIDER.includes(t) && !ORDINARY.includes(t) && !t.startsWith('sqlite_');
  const journal = () => old.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name).filter(isJournal);
  files.forEach((f, k) => {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    const guards = old.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type = 'trigger'").all().filter(t => isJournal(t.tbl_name)).map(t => t.name);
    for (const what of journalChanges(sql, journal(), guards)) fails.push(`${f}: ${what}`);
    old.exec('PRAGMA ignore_check_constraints = ON');
    const before = journal().map(t => {
      const cols = old.prepare(`PRAGMA table_info(${t})`).all();
      try { old.prepare(`INSERT INTO ${t} VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => (/INT/i.test(c.type) ? k : `before ${f}`))); } catch (e) { fails.push(`${t}: could not hold a row before ${f} (${e.message})`); }
      const read = `SELECT rowid AS row, ${cols.map(c => c.name).join(', ')} FROM ${t} ORDER BY rowid`;
      return { t, read, rows: old.prepare(read).all().map(r => JSON.stringify(r)) };
    });
    old.exec('PRAGMA ignore_check_constraints = OFF');
    try { old.exec(sql); } catch (e) { fails.push(`${f}: does not apply to a database that holds a journal (${e.message})`); }
    for (const { t, read, rows } of before) {
      let after = [];
      try { after = old.prepare(read).all().map(r => JSON.stringify(r)); } catch { /* the table or a column is gone: every row is missing */ }
      if (rows.some(r => !after.includes(r))) fails.push(`${f}: changed or lost journal rows in ${t}`);
    }
  });
}
for (const f of files) try { db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { fails.push(`${f}: does not apply to an empty database (${e.message})`); report(); }

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name);
const JOURNAL = tables.filter(t => !PROVIDER.includes(t) && !ORDINARY.includes(t) && !t.startsWith('sqlite_'));
for (const t of KNOWN_JOURNAL) if (!JOURNAL.includes(t)) fails.push(`journal table ${t} is gone`);
for (const t of JOURNAL) if (!KNOWN_JOURNAL.includes(t)) fails.push(`${t} is a new table: name it in this script as journal, provider data or ordinary rows`);
for (const t of [...PROVIDER, ...ORDINARY]) if (!tables.includes(t)) fails.push(`${t} is listed as not a journal table and does not exist`);

const IMMUTABLE = /journal is immutable/;
const refused = (t, what, sql, ...values) => refusedFor(IMMUTABLE, t, what, sql, ...values);
const refusedFor = (reason, t, what, sql, ...values) => {
  try { db.prepare(sql).run(...values); fails.push(`${t}: ${what} was allowed`); } catch (e) { if (!reason.test(e.message)) fails.push(`${t}: ${what} failed for the wrong reason (${e.message})`); }
};
for (const t of JOURNAL) {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all();
  const names = cols.map(c => c.name);
  const row = tag => cols.map(c => (/INT/i.test(c.type) ? tag : `v${tag}`));
  const insert = (verb, extra = []) => `${verb} INTO ${t} (${[...extra, ...names].join(', ')}) VALUES (${[...extra, ...names].map(() => '?').join(', ')})`;
  // Any value is accepted here: this is about the triggers.
  db.exec('PRAGMA ignore_check_constraints = ON');
  try { db.prepare(insert('INSERT')).run(...row(1)); db.prepare(insert('INSERT')).run(...row(2)); } catch (e) { fails.push(`${t}: could not insert two different rows (${e.message})`); continue; }
  const before = JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all());

  for (const c of names) refused(t, `UPDATE of ${c}`, `UPDATE ${t} SET ${c} = ${c}`);
  refused(t, 'DELETE', `DELETE FROM ${t}`);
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
    // Orders and confirmations need a proposal the Owner said yes to (migration 0004).
    db.exec(`INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, created_at) VALUES ('v6', 'r', 'v6', 'c', 'v6', 'buy', '1', 'limit', '1', 'awaiting_approval', 't')`);
    if (t !== 'proposal_events') db.exec("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES ('yes', 'v6', 'confirmed', 't')");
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

function report() {
  console.error(`schema check FAILED (${fails.length}):`);
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
if (fails.length) report();
console.log(`schema check passed: ${files.length} migration(s), ${tables.length} tables, ${JOURNAL.length} journal tables immutable, ${PROVIDER.length} provider tables kept`);
