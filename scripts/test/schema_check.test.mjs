import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { breaksTheCodeBefore, grownSinceDeploy, journalChanges, liveOrder, shapeOf } from '../migration_rules.mjs';

const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const spawnCheck = (extra, order) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-'));
  try {
    fs.cpSync(path.join(scripts, '../packages/db/migrations'), dir, { recursive: true });
    for (const [name, sql] of Object.entries(extra)) fs.writeFileSync(path.join(dir, name), sql);
    return spawnSync(process.execPath, [path.join(scripts, 'schema_check.mjs'), dir, ...(order ? [order(fs.readdirSync(dir).sort()).join()] : [])], { encoding: 'utf8' });
  } finally { fs.rmSync(dir, { recursive: true }); }
};
const check = extra => spawnCheck({ '9999_extra.sql': extra });
test('the schema as it is passes', () => assert.equal(check('').status, 0));
test('a journal table may gain a column that is empty in its old rows, and an ordinary one any (DBS-006)', () => {
  assert.equal(check("-- The code before: it does not write the new columns, and each may be empty.\nALTER TABLE runs ADD COLUMN extra TEXT; ALTER TABLE calls ADD COLUMN extra TEXT DEFAULT NULL; ALTER TABLE reminders ADD COLUMN extra INTEGER NOT NULL DEFAULT 0;").stderr.replace(/^.*(?:ExperimentalWarning|trace-warnings).*\n?/gm, ''), '');
});
for (const [what, sql, says] of [
  ['a new table without triggers', 'CREATE TABLE extra (id TEXT PRIMARY KEY, note TEXT);', /extra: UPDATE of note was allowed/],
  ['one journal table swapped for another', 'DROP TABLE fills; CREATE TABLE fills2 (id TEXT PRIMARY KEY);', /journal table fills is gone/],
  ['the guard on a proposal ended twice taken away', 'DROP TRIGGER proposal_events_one_end;', /proposal_events: INSERT OR REPLACE on proposal_id with status confirmed was allowed/],
  ['the guard on a second order taken away', 'DROP TRIGGER orders_one_order;', /orders: INSERT OR REPLACE on proposal_id with purpose entry was allowed/],
  ['the guard on low rowids taken away', 'DROP TRIGGER calls_rowid;', /calls: INSERT with rowid -1 was allowed/],
  ['the guard on a row without its key taken away (JRN-003)', 'DROP TRIGGER fills_has_key;', /fills: INSERT without its key was allowed[\s\S]*fills: a row without its key was taken/],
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
  ['a column of the journal with a default', "ALTER TABLE runs ADD COLUMN extra TEXT DEFAULT 'x';", /adds the column extra to the journal table runs/],
  ['a column of the journal that is never empty', "ALTER TABLE fills ADD COLUMN extra INTEGER NOT NULL DEFAULT 0;", /adds the column extra to the journal table fills/],
  ['a column of the journal worked out from others', 'ALTER TABLE calls ADD COLUMN extra TEXT GENERATED ALWAYS AS (symbol) VIRTUAL;', /adds the column extra to the journal table calls/],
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
-- The code before: it never changes a fill, the guard of 0001 already refuses it.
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

test('a migration leaves room for the code before it: nothing taken away, and a new rule says why that code keeps to it (OPS-012)', () => {
  const found = sql => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE reminders (id TEXT PRIMARY KEY, a TEXT, b TEXT DEFAULT \'x\'); CREATE TABLE orders (id TEXT, a TEXT); CREATE VIEW v AS SELECT id, a FROM orders; CREATE TRIGGER t0 BEFORE DELETE ON orders BEGIN SELECT RAISE(ABORT, \'no\'); END;');
    const before = shapeOf(db);
    db.exec(sql);
    return breaksTheCodeBefore(before, shapeOf(db), sql).join('; ');
  };
  const why = '-- The code before: it never writes 1, since 0012 the app asks first.\n';
  for (const fine of [
    "CREATE TABLE more (a TEXT NOT NULL); CREATE TRIGGER t BEFORE INSERT ON more BEGIN SELECT RAISE(ABORT, 'x'); END; CREATE UNIQUE INDEX u ON more(a);",
    'ALTER TABLE orders ADD COLUMN b TEXT;', "ALTER TABLE orders ADD b TEXT NOT NULL DEFAULT 'x';", 'CREATE INDEX i ON orders(a);',
    'DROP VIEW v; CREATE VIEW v AS SELECT id, a, 1 AS more FROM orders;', "-- DROP TABLE orders\nSELECT 'DROP TABLE orders';", 'DROP TRIGGER t0;',
    `${why}CREATE TABLE r2 (id TEXT PRIMARY KEY, a TEXT, b TEXT DEFAULT 'x', c TEXT); INSERT INTO r2 (id, a, b) SELECT id, a, b FROM reminders; DROP TABLE reminders; ALTER TABLE r2 RENAME TO reminders;`,
  ]) assert.equal(found(fine), '', fine);
  // The reason is for a rule alone: with it, each of these is still refused.
  for (const [bad, says] of [
    ['DROP TABLE reminders;', /takes away reminders/], ['DROP VIEW IF EXISTS "v";', /takes away v/], ['DROP VIEW v; CREATE TABLE v (id TEXT, a TEXT);', /takes away v/],
    ['ALTER TABLE reminders DROP COLUMN a;', /takes the column a away from reminders/], ['ALTER TABLE main.reminders RENAME COLUMN a TO c;', /takes the column a away/], ['ALTER TABLE reminders RENAME TO other;', /takes away reminders/],
    ['CREATE TABLE r2 (id TEXT PRIMARY KEY, a TEXT); INSERT INTO r2 SELECT id, a FROM reminders; DROP TABLE reminders; ALTER TABLE r2 RENAME TO reminders;', /takes the column b away from reminders/],
    ['DROP TABLE reminders; CREATE TABLE reminders (id TEXT PRIMARY KEY, other TEXT);', /takes the column a away/], ['DROP VIEW v; CREATE VIEW v AS SELECT id FROM orders;', /takes the column a away from v/],
    ['ALTER TABLE orders ADD COLUMN c TEXT NOT NULL DEFAULT NULL;', /adds the column c to orders/], ['ALTER TABLE orders ADD COLUMN c TEXT NOT NULL DEFAULT (null);', /adds the column c to orders/],
    ["DROP TABLE reminders; CREATE TABLE reminders (id TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT DEFAULT 'x');", /changes the column a/], ['DROP TABLE reminders; CREATE TABLE reminders (id TEXT PRIMARY KEY, a TEXT, b TEXT);', /changes the column b/],
  ]) assert.match(found(why + bad), says, bad);
  for (const rule of [
    "CREATE TRIGGER t BEFORE INSERT ON orders WHEN NEW.a = 1 BEGIN SELECT RAISE(ABORT, 'no'); END;", "DROP TRIGGER t0; CREATE TRIGGER t0 BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT, 'no'); END;",
    'CREATE UNIQUE INDEX u ON orders(a);', "CREATE UNIQUE INDEX u ON orders(a) WHERE id = '1';", "ALTER TABLE orders ADD COLUMN c TEXT CHECK (c IS NOT NULL);",
    "DROP TABLE orders; CREATE TABLE orders (id TEXT, a TEXT CHECK (a <> '1'));",
  ]) {
    assert.match(found(rule), /new rule on orders and no line/, rule);
    assert.match(found(`-- The code before: yes\n${rule}`), /no line/); // too short to be a reason
    assert.equal(found(why + rule), '', rule);
  }
});
test('only the files of the first deploy are spared, by name and not by number', () => {
  const says = name => spawnCheck({ [name]: 'DROP TABLE reminders;' }).stderr;
  for (const name of ['0012_x.sql', '0014_x.sql', '9999_x.sql']) assert.match(says(name), new RegExp(`${name}: takes away reminders`), name);
});
test('the list of spared migrations stops growing with the first word that lets anything deploy, and "off" later does not open it again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grown-'));
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const commit = (word, list) => {
    fs.writeFileSync(path.join(dir, '.github/deploy-expected'), `${word}\n`);
    fs.writeFileSync(path.join(dir, 'scripts/migration_rules.mjs'), `export const BEFORE_FIRST_DEPLOY = [\n  ${list.map(f => `'${f}'`).join(', ')},\n];\n`);
    git('add', '-A'); git('commit', '-qm', 'x', '--allow-empty');
  };
  const grown = list => grownSinceDeploy(list, git);
  try {
    git('init', '-q'); fs.mkdirSync(path.join(dir, '.github')); fs.mkdirSync(path.join(dir, 'scripts'));
    commit('off', ['1.sql']); commit('off', ['1.sql', '2.sql']);
    assert.deepEqual(grown(['1.sql', '2.sql', '3.sql']), []); // nothing has deployed yet
    // The branch with the word began before 2.sql was on the list; main has it by the time of the merge.
    git('checkout', '-qb', 'word', 'HEAD~1'); fs.writeFileSync(path.join(dir, '.github/deploy-expected'), 'preview\n'); git('commit', '-qam', 'x');
    git('checkout', '-q', '-'); git('merge', '-q', '--no-ff', '--no-edit', 'word');
    assert.deepEqual([grown(['1.sql', '2.sql']), grown(['2.sql']), grown(['1.sql', '3.sql'])], [[], [], ['3.sql']]);
    commit('off', ['1.sql', '2.sql', '3.sql']); commit('on', ['1.sql', '2.sql', '3.sql']);
    assert.deepEqual(grown(['1.sql', '2.sql', '3.sql']), ['3.sql']);
    const shallow = `${dir}-shallow`;
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${dir}`, shallow], { stdio: 'ignore' });
    try { assert.equal(grownSinceDeploy(['3.sql'], (...a) => execFileSync('git', ['-C', shallow, ...a], { encoding: 'utf8' })), null); } finally { fs.rmSync(shallow, { recursive: true }); }
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the live databases had the migrations in another order than a new one: a difference is caught, whichever file makes it (DBS-001)', () => {
  // 9002 came into main first, and 9001 after it.
  const turned = files => [...files.filter(f => f !== '9001_a.sql'), '9001_a.sql'], view = n => `DROP VIEW v_run_status; CREATE VIEW v_run_status AS SELECT run_id, status, ${n} AS extra FROM run_events;`;
  const why = '-- The code before: it reads and writes none of this.\n', two = (a, b) => spawnCheck({ '9001_a.sql': why + a, '9002_b.sql': why + b }, turned);
  assert.match(two(view(1), view(2)).stderr, /the view v_run_status is another one on the live databases/);
  assert.match(two('ALTER TABLE reminders ADD COLUMN one TEXT;', 'ALTER TABLE reminders ADD COLUMN two TEXT;').stdout, /schema check passed/); // the same columns, in another place
  // Right by the numbers, and impossible where the second came first.
  assert.match(two('ALTER TABLE reminders ADD COLUMN one TEXT;', 'CREATE INDEX idx_one ON reminders(one);').stderr, /9002_b\.sql: does not apply to the live databases/);
});
test('the order of the live databases is that of the merges, and by the numbers within one', () => {
  const git = (shallow, log) => (...args) => (args[0] === 'rev-parse' ? shallow : log);
  assert.deepEqual(liveOrder(['0001_a.sql', '0002_b.sql', '0003_c.sql', '0004_d.sql'], 'm', git('false\n', 'm/0001_a.sql\n\nm/0003_c.sql\n\nm/0002_b.sql\nm/0000_gone.sql\n')), ['0001_a.sql', '0003_c.sql', '0002_b.sql', '0004_d.sql']);
  assert.equal(liveOrder(['0001_a.sql'], 'm', git('true\n', '')), null);
});
