import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { journalChanges } from '../migration_rules.mjs';

const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = extra => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-'));
  try {
    fs.cpSync(path.join(scripts, '../packages/db/migrations'), dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '9999_extra.sql'), extra);
    return spawnSync(process.execPath, [path.join(scripts, 'schema_check.mjs'), dir], { encoding: 'utf8' });
  } finally { fs.rmSync(dir, { recursive: true }); }
};
test('the schema as it is passes', () => assert.equal(check('').status, 0));
for (const [what, sql, says] of [
  ['a new table without triggers', 'CREATE TABLE extra (id TEXT PRIMARY KEY, note TEXT);', /extra: UPDATE of note was allowed/],
  ['one journal table swapped for another', 'DROP TABLE fills; CREATE TABLE fills2 (id TEXT PRIMARY KEY);', /journal table fills is gone/],
  ['the guard on a proposal ended twice taken away', 'DROP TRIGGER proposal_events_one_end;', /proposal_events: INSERT OR REPLACE on proposal_id with status confirmed was allowed/],
  ['the guard on a second order taken away', 'DROP TRIGGER orders_one_order;', /orders: INSERT OR REPLACE on proposal_id with purpose entry was allowed/],
  ['the guard on low rowids taken away', 'DROP TRIGGER calls_rowid;', /calls: INSERT with rowid -1 was allowed/],
  ['a guard against REPLACE taken away', 'DROP TRIGGER switch_events_no_replace;', /switch_events: INSERT OR REPLACE on id was allowed/],
  ['a new UNIQUE key the guard does not know', 'CREATE UNIQUE INDEX u ON fills(filled_at);', /fills: INSERT OR REPLACE on filled_at was allowed/],
  ['the guard on stored prices taken away', 'DROP TRIGGER bars_daily_no_update;', /bars_daily: UPDATE of close was allowed/],
  ['the guard against removing news taken away', 'DROP TRIGGER news_items_no_delete;', /news_items: DELETE was allowed/],
  ['the guard against writing over a filing taken away', 'DROP TRIGGER sec_filings_no_replace;', /sec_filings: INSERT OR REPLACE on accession was allowed/],
  ['a new column of the universe that its guard does not know', 'ALTER TABLE universe_members ADD COLUMN extra TEXT;', /universe_members: UPDATE of extra was allowed/],
  ['stored prices changed behind a guard that is put back', "DROP TRIGGER bars_daily_no_update; UPDATE bars_daily SET close = '1'; CREATE TRIGGER bars_daily_no_update BEFORE UPDATE ON bars_daily BEGIN SELECT RAISE(ABORT, 'provider data is kept: bars_daily'); END;", /9999_extra\.sql: takes away the guard bars_daily_no_update[\s\S]*has UPDATE on the journal table bars_daily[\s\S]*changed or lost journal rows in bars_daily/],
  ['news removed behind a guard that is put back', "DROP TRIGGER news_items_no_delete; DELETE FROM news_items; CREATE TRIGGER news_items_no_delete BEFORE DELETE ON news_items BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_items'); END;", /changed or lost journal rows in news_items/],
  ['the end of a universe set by a migration', "UPDATE universe_members SET valid_to = '2027-01-01' WHERE valid_to IS NULL;", /has UPDATE on the journal table universe_members/],
  ['a universe that can end twice', 'DROP TRIGGER universe_members_ends_once;', /universe_members: a second end was allowed/],
  ['an update trigger that watches one column', "DROP TRIGGER runs_no_update; CREATE TRIGGER runs_no_update BEFORE UPDATE OF id ON runs BEGIN SELECT RAISE(ABORT, 'journal is immutable: runs'); END;", /runs: UPDATE of kind was allowed/],
]) test(`caught: ${what}`, () => { const { status, stderr } = check(sql); assert.equal(status, 1); assert.match(stderr, says); });

for (const [what, sql, says] of [
  ['a guard taken away', 'DROP TRIGGER runs_no_update;', /takes away the guard runs_no_update/],
  ['journal rows deleted', 'DELETE FROM calls;', /has DELETE on the journal table calls/],
  ['journal rows changed', 'UPDATE "runs" SET kind = \'x\';', /has UPDATE on the journal table runs/],
  ['journal rows replaced', 'INSERT OR REPLACE INTO runs SELECT * FROM runs;', /has REPLACE on the journal table runs/],
  ['a journal table copied, dropped and renamed back', 'CREATE TABLE fills_new AS SELECT * FROM fills WHERE 0; DROP TABLE fills; ALTER TABLE fills_new RENAME TO fills;', /changed or lost journal rows in fills/],
  ['a journal column dropped', 'ALTER TABLE fills DROP COLUMN filled_at;', /fills/],
  ['the schema edited by hand', 'PRAGMA writable_schema = ON;', /writes to the schema itself/],
]) test(`caught, with rows in the journal: ${what}`, () => { const { status, stderr } = check(sql); assert.equal(status, 1); assert.match(stderr, says); });
test('a migration may add a column, a guard and rows, and may change what is not the journal', () => {
  const { status, stderr } = check(`-- DROP TRIGGER runs_no_update; UPDATE runs
    ALTER TABLE runs ADD COLUMN note TEXT; UPDATE watchlist_items SET slot = 2; DELETE FROM reminders;
    CREATE TRIGGER fills_extra BEFORE UPDATE ON fills BEGIN SELECT RAISE(ABORT, 'journal is immutable: UPDATE fills'); END;`);
  assert.equal(stderr.replace(/^.*(ExperimentalWarning|trace-warnings).*\n/gm, ''), '');
  assert.equal(status, 0);
});
// Without the guards at their work, so each rule is seen by itself.
test('the rules read a migration as SQLite would', () => {
  const found = sql => journalChanges(sql, ['runs'], ['runs_no_update']);
  for (const sql of ['update main.runs set a = 1', 'UPDATE OR IGNORE [runs] SET a = 1', 'DELETE /* all */ FROM\n`runs`', 'REPLACE INTO runs VALUES (1)', 'DROP TRIGGER IF EXISTS runs_no_update', 'ALTER TABLE runs RENAME TO old', 'INSERT INTO runs VALUES (1) ON CONFLICT (id) DO UPDATE SET a = 1']) assert.equal(found(sql).length, 1, sql);
  for (const sql of ['UPDATE runs_other SET a = 1', "INSERT INTO runs VALUES ('UPDATE runs')", 'DROP TRIGGER other', 'INSERT INTO runs VALUES (1) ON CONFLICT DO NOTHING']) assert.deepEqual(found(sql), [], sql);
});

const GONE = "DROP TRIGGER runs_no_update; UPDATE runs SET kind = 'x'; CREATE TRIGGER runs_no_update BEFORE UPDATE ON runs BEGIN SELECT RAISE(ABORT, 'journal is immutable: runs'); END;";
test('quotes and comments are read in one pass: whichever opens first wins', () => {
  const found = sql => journalChanges(sql, ['runs'], ['runs_no_update']).length;
  // These run, so each finds the guard taken away and the rows changed.
  for (const sql of [`SELECT '--'; ${GONE}`, `SELECT '/*';\n${GONE}\nSELECT '*/';`, `SELECT "--"; ${GONE}`, `SELECT 1 AS [--]; ${GONE}`, `SELECT 1 AS \`/*\`; ${GONE} SELECT '*/';`, `SELECT 'it''s --'; ${GONE}`, `/* ' */ ${GONE} /* ' */`, `-- it's\n${GONE}`]) assert.equal(found(sql), 2, sql);
  // These do not run.
  for (const sql of [`-- ${GONE}`, `/* ${GONE} */`, `/* '\n${GONE}\n' */`, `SELECT '${GONE.replaceAll("'", "''")}';`, `SELECT 1; /* ${GONE}`, `-- '\n-- ${GONE}'`]) assert.equal(found(sql), 0, sql);
});
test('the whole check catches both tricks', () => {
  for (const sql of [`SELECT '--'; ${GONE}`, `SELECT '/*';\n${GONE}\nSELECT '*/';`]) { const { status, stderr } = check(sql); assert.equal(status, 1); assert.match(stderr, /takes away the guard runs_no_update/); }
});
test('a trigger that leaves rows out silently is refused', () => {
  const { status, stderr } = check("CREATE TRIGGER fills_quiet BEFORE INSERT ON fills WHEN NEW.id = 'x' BEGIN SELECT RAISE ( ignore ); END;");
  assert.equal(status, 1);
  assert.match(stderr, /has RAISE\(IGNORE\)/);
  assert.deepEqual(journalChanges("-- RAISE(IGNORE)\nSELECT 'RAISE(IGNORE)';", ['runs'], []), []);
});

const KINDS = [['"', '"'], ["'", "'"], ['`', '`'], ['[', ']']];
test('names in quotes are read by one rule, in all four kinds of quotes', () => {
  const found = sql => journalChanges(sql, ['runs'], ['runs_no_update']);
  for (const [open, close] of KINDS) {
    const q = word => `${open}${word}${close}`;
    // Words in quotes are never the start of a trigger, so what follows is read.
    for (const sql of [`SELECT 1 AS ${q('CREATE TRIGGER x BEGIN')}; ${GONE}`, `SELECT t.${q('CREATE')} ${q('TRIGGER')} FROM (SELECT 1 ${q('CREATE')}) t; ${GONE}`]) assert.equal(found(sql).length, 2, sql);
    for (const sql of [
      `DROP TRIGGER ${q('runs_no_update')};`, `DROP TRIGGER IF EXISTS main.${q('RUNS_no_update')};`, `UPDATE ${q('runs')} SET kind = 'x';`, `UPDATE${q('runs')}SET kind = 'x';`, `UPDATE ${q('main')}.${q('runs')} SET kind = 'x';`,
      `DELETE FROM ${q('runs')};`, `DELETE FROM${q('Runs')};`, `ALTER TABLE ${q('runs')} RENAME TO ${q('old')};`, `DROP TABLE ${q('runs')};`, `REPLACE INTO ${q('runs')} VALUES (1);`, `PRAGMA ${q('writable_schema')}=1;`,
    ]) assert.equal(found(sql).length, 1, sql);
    // A name that is only a value, or another table's, is fine.
    for (const sql of [`INSERT INTO other VALUES (${q('runs')});`, `UPDATE other SET a = ${q('runs')};`, `DELETE FROM ${q('runs_other')} WHERE a = ${q('runs')};`, `CREATE TRIGGER runs_new BEFORE UPDATE ON ${q('runs')} BEGIN SELECT RAISE(ABORT, 'journal is immutable: UPDATE runs'); END;`]) assert.deepEqual(found(sql), [], sql);
  }
});
test('the whole check catches names in quotes, on a database that runs them', () => {
  for (const [open, close] of KINDS) for (const sql of [`SELECT 1 AS ${open}CREATE TRIGGER x BEGIN${close}; ${GONE}`, `DROP TRIGGER ${open}runs_no_update${close}; ${GONE.slice(GONE.indexOf('UPDATE'))}`]) {
    const { status, stderr } = check(sql);
    assert.equal(status, 1);
    assert.match(stderr, /takes away the guard runs_no_update/, sql);
    assert.doesNotMatch(stderr, /does not apply/, sql);
  }
});
