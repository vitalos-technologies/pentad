// The gate of Phase 13 that looks at production: nothing missing ever passes, and nothing but counts leaves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { SOURCES, alertsCounted, intelLive, listFits, oneDayOfNews, sealed } from '../gate_intel_live.mjs';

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

test('INT-020: how many of the list are not the company we described, and never which', async () => {
  const entities = { names: [['NOVA', 'Novaline Systems'], ['MERI', 'Meridian Foods']].map(([symbol, name]) => ({ symbol, name, legal: [], names: [], former: [], unclear: [] })) }, asks = [];
  const line = members => listFits(async sql => { asks.push(sql); return members; }, entities);
  assert.equal(await line([{ symbol: 'NOVA', name: 'Novaline Systems, Inc. Common Stock' }, { symbol: 'MERI', name: 'Meridian Foods' }]), "the list: 0 of 2 names don't fit what we wrote about them");
  const two = await line([{ symbol: 'NOVA', name: 'Another Firm Inc' }, { symbol: 'MERI', name: 'Meridian Foods' }, { symbol: 'KITE', name: 'Kite Energy' }]);
  assert.equal(two, "the list: 2 of 3 names don't fit what we wrote about them, so no story counts for those");
  assert.match(asks[0], /valid_to IS NULL/); // only today's list
});

test('the sources are those the engine has, FRED left out because it is never asked', () => {
  const code = ['gdelt', 'sec', 'macro'].map(f => fs.readFileSync(path.join(root, `services/worker/src/intel/${f}.ts`), 'utf8')).join('\n');
  const jobs = [...new Set([...code.matchAll(/^\s*(?:one\('|\{? ?source: ')(\w+)'/gm)].map(m => m[1]))].filter(s => s !== 'fred');
  assert.deepEqual(jobs.sort(), [...ALL].sort());
});

test('one day of news from both sides: the same story once, names on the list only, and no name in the line', async () => {
  const db = new DatabaseSync(':memory:'), query = async sql => db.prepare(sql).all();
  db.exec("CREATE TABLE universe_members (symbol TEXT, valid_to TEXT); CREATE TABLE news_items (id TEXT, provider TEXT, provider_id TEXT, kind TEXT, published_at TEXT, fetched_at TEXT); CREATE TABLE news_symbols (news_id TEXT, symbol TEXT)");
  db.exec(fs.readFileSync(path.join(root, 'packages/db/migrations/0027_intelligence.sql'), 'utf8'));
  assert.equal(await oneDayOfNews(query), 'one day of news: none from the evening run yet');
  db.exec("INSERT INTO universe_members VALUES ('NOVA', NULL), ('MERI', NULL), ('ORBT', NULL), ('OLDX', '2026-12-01')");
  const story = (n, at, symbols, provider = 'alpaca', id = `s${n}`) => { db.prepare('INSERT INTO news_items VALUES (?, ?, ?, ?, ?, ?)').run(id, provider, String(n), 'news', at, '2027-01-08T21:20:00.000Z'); for (const s of symbols) db.prepare('INSERT INTO news_symbols VALUES (?, ?)').run(id, s); };
  const article = (n, title, symbol, state = 'counts') => { db.prepare('INSERT INTO intel_articles (id, url, site, owner_key, standing, title_key, sig, seen_at, fetched_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)').run(`a${n}`, 'u', 's', 'o', title, 'x', '2027-01-08T12:00:00.000Z', 'x'); db.prepare('INSERT INTO intel_mentions VALUES (?, ?, 90, ?, ?, ?)').run(`a${n}`, symbol, state, 'w', '2027-01-08T12:00:00.000Z'); };
  for (let n = 1; n <= 5; n++) story(n, '2027-01-08T10:00:00.000Z', n === 1 ? ['NOVA', 'MERI', 'ORBT', 'OLDX'] : ['NOVA']);
  story(5, '2027-01-08T10:00:00.000Z', ['NOVA'], 'alpaca', 'again'); story(6, '2027-01-07T10:00:00.000Z', ['MERI']); story(7, '2027-01-08T10:00:00.000Z', ['MERI'], 'finnhub');
  for (let n = 1; n <= 3; n++) article(n, `title ${n}`, 'MERI');
  article(4, 'title 3', 'MERI'); article(5, 'title 5', 'ORBT', 'aside'); article(6, 'title 6', 'OLDX');
  assert.equal(await oneDayOfNews(query), 'one day of news until 2027-01-08T21:20: Alpaca has 3 names with a story, 1 with three, 1 with five, from 5 stories of which 1 are about more than three names; GDELT has 1 names with a story, 1 with three, 0 with five; 1 names have five at Alpaca alone');
});

test('the day of news is in the public log only for the one who has the key, and never in the clear', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pentad-')), file = name => path.join(dir, name), line = 'one day of news until 2027-01-08T21:20: Alpaca has 3 names with a story';
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=test', '-keyout', file('k'), '-out', file('c')], { stdio: 'ignore' });
    const said = sealed(line, file('c')), secret = said.replace(/^one day of news: counted, encrypted here: /, '');
    assert.match(said, /^one day of news: counted, encrypted here: [A-Za-z0-9+/=]+$/);
    const read = spawnSync('openssl', ['cms', '-decrypt', '-binary', '-inform', 'DER', '-recip', file('c'), '-inkey', file('k')], { input: Buffer.from(secret, 'base64') });
    assert.equal(read.stdout.toString().trim(), line);
    assert.equal(sealed('short', file('c')).length, said.length);
    assert.equal(sealed(line, file('none')), 'one day of news: counted, and not shown, because it could not be encrypted');
    assert.match(sealed(line), /encrypted here: /);
  } finally { fs.rmSync(dir, { recursive: true }); }
  const gate = fs.readFileSync(path.join(root, 'scripts/gate_intel_live.mjs'), 'utf8');
  assert.equal(gate.match(/oneDayOfNews\(/g).length, 2);
  assert.match(gate, /sealed\(await oneDayOfNews\(query\)\)/);
});
