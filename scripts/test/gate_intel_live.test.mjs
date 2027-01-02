// The gate of Phase 13 that looks at production: nothing missing ever passes, and nothing but counts leaves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SOURCES, alertsCounted, intelLive } from '../gate_intel_live.mjs';

const root = path.join(import.meta.dirname, '../..'), NOW = Date.parse('2027-01-09T12:00:00Z'), ALL = Object.values(SOURCES).flat(), ON = { gdelt: true, sec: true, macro: true };
/** Every source answered once on each of these days, but those that `but` leaves out. */
function world(days, but = () => false) {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(root, 'packages/db/migrations/0027_intelligence.sql'), 'utf8'));
  const add = (source, at, ok, kept = 0, note = null) => db.prepare('INSERT INTO intel_fetches (id, source, slot, ok, kept, note, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(`${source}:${at}:${ok}`, source, at, ok, kept, note, at, at);
  for (const day of days) for (const s of ALL) if (!but(s, day)) add(s, `2027-01-${day}T10:00:00.000Z`, 1, 2);
  return { add, db, ask: (on = ON) => intelLive(async sql => db.prepare(sql).all(), NOW, on) };
}
const WEEK = ['02', '03', '04', '05', '06', '07', '08'];

test('seven days that are over, each with an answer from every source: then it passes, and today is not waited for', async () => {
  assert.equal((await world(WEEK).ask()).problem, null);
  assert.equal((await world([...WEEK, '09']).ask()).problem, null);
  assert.match((await world(WEEK.slice(1)).ask()).problem, /^waiting: 6 of 7 days .* on 2027-01-02 there was nothing from gdelt, sec, fear_greed, treasury, fed, bls, bea$/);
  assert.match((await world([]).ask()).problem, /^waiting: 0 of 7 days .*Quiet since yesterday: gdelt, sec,/);
});

test('one source that did not answer breaks the row, a failed try is no answer, and one that is switched off is not waited for', async () => {
  const w = world(WEEK, (s, day) => s === 'bls' && day >= '07');
  w.add('bls', '2027-01-08T11:00:00.000Z', 0, 0, 'bls refused (200)');
  w.add('sec', '2027-01-09T11:00:00.000Z', 0, 0, 'the filing of NOVA did not come');
  const { problem, told } = await w.ask();
  assert.equal(problem, 'waiting: 0 of 7 days in a row on which every source answered; on 2027-01-08 there was nothing from bls. Quiet since yesterday: bls');
  assert.ok(told.includes('bls: 0 of 1 tries answered since yesterday, 0 rows kept, the last answer 4440 minutes ago; the last try failed: bls refused (200)'), told.join('\n'));
  assert.ok(!told.join().includes('NOVA')); // SEC's reason can name a company: it stays in the database
  assert.equal((await w.ask({ ...ON, macro: false })).problem, null);
  assert.equal((await w.ask({})).problem, 'every source is switched off');
});

test('the scores are counted too: of each name the newest, and no sector or market among them', async () => {
  const w = world(WEEK), put = (subject, reading, value, at) => w.db.prepare('INSERT INTO intel_readings (id, subject, reading, value, freshness, why, parts, evidence, sum_version, as_of, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(`${subject}${reading}${at}`, subject, reading, value, 'recent', 'x', '[]', '[]', '1', at, at);
  assert.equal((await w.ask()).told.at(-1), 'scores: none yet');
  put('NOVA', 'overall', 12, 'a'); put('NOVA', 'overall', null, 'b'); put('MERI', 'overall', 3, 'b'); put('MERI', 'news', 3, 'b'); put('market', 'overall', 3, 'b'); put('sector:Energy', 'overall', 3, 'b');
  w.add('readings', '2027-01-09T11:30:00.000Z', 1);
  w.db.exec("INSERT INTO intel_findings (id, kind, subject, level, strength, body, opened_at, changed_at, closed_at) VALUES ('1', 'risk', 'NOVA', 'high', 60, '{}', 'a', 'a', NULL), ('2', 'risk', 'MERI', 'high', 60, '{}', 'a', 'a', 'b')");
  assert.equal((await w.ask()).told.at(-1), 'scores: 1 of 2 names have one and the others say that they have none, 1 have one for their news, 1 risks and 0 opportunities are open, worked out 30 minutes ago');
});

test('INT-064: what the alerts would have told is counted by day, without a name', async () => {
  const w = world([]), ask = () => alertsCounted(async sql => w.db.prepare(sql).all(), NOW);
  assert.deepEqual(await ask(), ['alerts: not counted yet']);
  w.add('alerts_counted', '2027-01-08T10:00:00.000Z', 1, 2, 'sentiment:NOVA:down|high|1|4|0|0\nnews:MERI|elevated|1|3|0|0');
  w.add('alerts_counted', '2027-01-08T11:00:00.000Z', 1, 3, 'sentiment:KITE:up|elevated|0|1|2|0\nevents:KITE:contract|elevated|0\nsource:sec:none|elevated|0');
  w.add('alerts_counted', '2027-01-09T10:00:00.000Z', 1);
  assert.deepEqual(await ask(), [
    'alerts on 2027-01-08, looked 2 times and sent to nobody: 5 would have been told, 2 of them to the phone; 2 sentiment, 1 events, 1 news, 1 source; 4 elevated, 1 high; 3 rest on news, and without a filing or a trade on at least 3 known sites',
    'alerts on 2027-01-09, looked 1 times and sent to nobody: 0 would have been told',
  ]);
});

test('the sources are those the engine has, FRED left out because it is never asked', () => {
  const code = ['gdelt', 'sec', 'macro'].map(f => fs.readFileSync(path.join(root, `services/worker/src/intel/${f}.ts`), 'utf8')).join('\n');
  const jobs = [...new Set([...code.matchAll(/^\s*(?:one\('|\{? ?source: ')(\w+)'/gm)].map(m => m[1]))].filter(s => s !== 'fred');
  assert.deepEqual(jobs.sort(), [...ALL].sort());
});
