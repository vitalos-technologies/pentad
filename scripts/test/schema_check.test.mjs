import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
  ['a universe that can end twice', 'DROP TRIGGER universe_members_ends_once;', /universe_members: a second end was allowed/],
  ['an update trigger that watches one column', "DROP TRIGGER runs_no_update; CREATE TRIGGER runs_no_update BEFORE UPDATE OF id ON runs BEGIN SELECT RAISE(ABORT, 'journal is immutable: runs'); END;", /runs: UPDATE of kind was allowed/],
]) test(`caught: ${what}`, () => { const { status, stderr } = check(sql); assert.equal(status, 1); assert.match(stderr, says); });
