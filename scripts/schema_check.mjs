#!/usr/bin/env node
// Schema check (DBS-001, DBS-002, JRN-001): the migrations apply to an empty SQLite database, and every journal
// table rejects UPDATE and DELETE. Uses Node's built-in SQLite (Node 22.13 or later). No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'packages/db/migrations');
const JOURNAL = ['runs', 'run_events', 'job_runs', 'fact_sheets', 'agent_calls', 'verdicts', 'candidates', 'calls', 'rejected_actions', 'proposals', 'proposal_events', 'risk_reviews', 'owner_actions', 'orders', 'order_events', 'fills', 'external_events', 'equity_snapshots', 'trial_segments', 'grades', 'switch_events', 'journal_manifests'];

const db = new DatabaseSync(':memory:');
const files = fs.readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort();
if (!files.length) { console.error('no migrations found'); process.exit(1); }
for (const f of files) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));

const fails = [];
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name);
for (const t of JOURNAL) {
  if (!tables.includes(t)) { fails.push(`journal table ${t} is missing`); continue; }
  const cols = db.prepare(`PRAGMA table_info(${t})`).all();
  // Insert one row with a placeholder in every NOT NULL column, with checks off so any value is accepted.
  db.exec('PRAGMA ignore_check_constraints = ON');
  const need = cols.filter(c => c.notnull || c.pk);
  const names = need.map(c => c.name).join(', ');
  const values = need.map(c => (/INT/i.test(c.type) ? '1' : "'x'")).join(', ');
  try { db.exec(`INSERT INTO ${t} (${names}) VALUES (${values})`); } catch (e) { fails.push(`${t}: could not insert a test row (${e.message})`); continue; }
  db.exec('PRAGMA ignore_check_constraints = OFF');
  const first = need[0].name;
  for (const [what, sql] of [['UPDATE', `UPDATE ${t} SET ${first} = ${first}`], ['DELETE', `DELETE FROM ${t}`]]) {
    try { db.exec(sql); fails.push(`${t}: ${what} was allowed`); } catch (e) { if (!/journal is immutable/.test(e.message)) fails.push(`${t}: ${what} failed for the wrong reason (${e.message})`); }
  }
}
// A table that is not in the journal list must still be changeable (the triggers are not too broad).
db.exec("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES ('a', 1, 'AAA', 't')");
try { db.exec("UPDATE watchlist_items SET symbol = 'BBB' WHERE slot = 1"); db.exec('DELETE FROM watchlist_items'); } catch (e) { fails.push(`watchlist_items should be changeable (${e.message})`); }

if (fails.length) { console.error(`schema check FAILED (${fails.length}):`); for (const f of fails) console.error('  - ' + f); process.exit(1); }
console.log(`schema check passed: ${files.length} migration(s), ${tables.length} tables, ${JOURNAL.length} journal tables immutable`);
