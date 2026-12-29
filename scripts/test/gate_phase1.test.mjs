// The Phase 1 gate checks: what makes each pass, and that nothing missing ever passes.
import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { CHECKS as ALL, reader, targetOf } from '../gate_data.mjs';
import { CHECKS as CODE, fromTap, problemsIn } from '../gate_worker_tests.mjs';

const root = path.join(import.meta.dirname, '..', '..');
/** Those of the paper trial have a file of their own (gate_trial.test.mjs). */
const CHECKS = Object.fromEntries(Object.entries(ALL).filter(([name]) => targetOf(name) === 'preview'));
const LIMITS = { GATE_UNIVERSE_US: '2', GATE_UNIVERSE_GLOBAL: '1', GATE_UNIVERSE_CRYPTO: '1', GATE_HISTORY_COVERAGE_MIN_PCT: '75', GATE_DROPPED_CALLS_MAX: '0', GATE_TECHNICALS_COVERAGE_MIN_PCT: '75', GATE_REPLAY_MIN_SESSIONS: '3' };
const KEY = 'reports/replay/replay-2026-12-28T213000.json';
const REPORT = { sessions: 3, line: [{}, {}, {}], bookProblems: [], result: { valueCents: '123456789' } };
const files = (report = REPORT) => async key => (key === KEY && report !== null ? Buffer.from(typeof report === 'string' ? report : JSON.stringify(report)) : null);
const NAMES = [['AAA', 'us', 'NYSE', null], ['BBB', 'us', 'NASDAQ', null], ['CCC', 'global', 'NYSE', null], ['BTC/USD', 'crypto', 'CRYPTO', '0.01']];

/** A database as a good evening leaves it: four names, the last without its 200 days. */
function world() {
  const db = new DatabaseSync(':memory:');
  const dir = path.join(root, 'packages/db/migrations');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  // A case is made by changing a row, which provider data refuses. scripts/schema_check.mjs tests that guard.
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%provider data is kept%'").all()) db.exec(`DROP TRIGGER ${name}`);
  for (const [symbol, grp, exchange, step] of NAMES) {
    db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, exchange, rank, qty_step, price_step, valid_from) VALUES (?, 'v', ?, ?, ?, ?, 'S', ?, 1, '1', ?, '2026-12-01')").run(symbol, symbol, symbol, grp === 'crypto' ? 'crypto' : 'us_equity', grp, exchange, step);
    for (let k = 0; k < (symbol === 'BTC/USD' ? 199 : 200); k++) db.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?, ?, '1', '1', '1', '1', '1', 'sip', 'x')").run(symbol, new Date(k * 86400000).toISOString().slice(0, 10));
  }
  db.exec(`INSERT INTO runs (id, account_id, london_date, us_session_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('daily-a-2026-12-28', 'a', '2026-12-28', '2026-12-28', 'v', 'h', 'p', 'x');
    INSERT INTO run_events (id, run_id, status, created_at) VALUES ('e1', 'daily-a-2026-12-28', 'running', 'x'), ('e2', 'daily-a-2026-12-28', 'complete', 'x');`);
  for (const [symbol] of NAMES) db.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, created_at) VALUES (?, 'daily-a-2026-12-28', ?, 'technicals', ?, 'x', 'x')").run(symbol, symbol, symbol === 'BTC/USD' ? 'none' : '=');
  for (const p of ['alpaca', 'finnhub', 'sec', 'coingecko']) db.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) VALUES (?, ?, 'x', 'x', 200, 1, '2026-12-28T21:20:00.000Z')").run(p, p);
  db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, ok, items, dropped, note, created_at) VALUES ('replay', 'replay', 'replay', 'x', 1, 4, 0, ?, 'x')").run(`report: ${KEY}; left out: A: no prices`);
  return db;
}
const check = async (name, change = '', limits = LIMITS, file = files()) => { const db = world(); if (change) db.exec(change); return (await CHECKS[name](async sql => db.prepare(sql).all(), limits, file)).problems; };

test('a good evening passes them all', async () => { for (const name of Object.keys(CHECKS)) assert.deepEqual(await check(name), [], name); });

test('an empty database passes none', async () => {
  for (const name of Object.keys(CHECKS)) assert.notDeepEqual(await check(name, 'DROP TABLE universe_members; CREATE TABLE universe_members (symbol, name, grp, exchange, sector, price_step, valid_to); DELETE FROM raw_fetches; DROP TRIGGER runs_no_delete; DELETE FROM runs; DROP TRIGGER job_runs_no_delete; DELETE FROM job_runs;'), [], name);
});

test('the checks send single SELECTs to the preview database and nothing else', async () => {
  for (const name of Object.keys(CHECKS)) {
    const db = world(), sent = [];
    const cf = { request: async (method, to, { sql }) => { sent.push([method, to]); assert.match(sql, /^SELECT [^;]*$/, name); return [{ results: db.prepare(sql).all() }]; } };
    assert.deepEqual((await CHECKS[name](reader(cf, 'id'), LIMITS, files())).problems, [], name);
    assert.ok(sent.length && sent.every(([method, to]) => method === 'POST' && to === 'd1/database/id/query'), name);
  }
  const nothing = { request: async () => assert.fail('it was sent') };
  for (const sql of ['DELETE FROM runs', 'SELECT 1; DELETE FROM runs', 'WITH a AS (SELECT 1) DELETE FROM runs', 'PRAGMA table_info(runs)', ' select 1', 'SELECT 1;', 'UPDATE runs SET id = 1', '', undefined, ['SELECT 1', 'DELETE FROM runs'], { toString: () => 'SELECT 1' }]) await assert.rejects(reader(nothing, 'id')(sql), /only reads/, String(sql));
  // Nothing in the file reaches Cloudflare but the guard above and the search for the database.
  const code = fs.readFileSync(path.join(root, 'scripts/gate_data.mjs'), 'utf8');
  assert.deepEqual([code.match(/cf\.request\(/g)?.length, code.match(/cf\.list\(/g)?.length, code.match(/fetch\(/g)], [1, 1, null]);
});

// Discover's check has none: gates/phase-2.yaml asks only that it answers.
test('no threshold, no pass', async () => { for (const name of Object.keys(CHECKS).filter(n => n !== 'discover')) await assert.rejects(check(name, '', {}), /not set/); });

const UNIVERSE = [
  ["UPDATE universe_members SET valid_to = '2026-12-02' WHERE symbol = 'AAA'", /us has 1 names, not 2/],
  ["UPDATE universe_members SET symbol = 'USDC/USD' WHERE symbol = 'BTC/USD'", /an excluded coin: USDC/],
  ["UPDATE universe_members SET exchange = 'OTC' WHERE symbol = 'CCC'", /not on NYSE or Nasdaq: CCC/],
  ["UPDATE universe_members SET sector = NULL WHERE symbol = 'CCC'", /without a sector: CCC/],
  ["UPDATE universe_members SET price_step = NULL WHERE symbol = 'BTC/USD'", /without its price step/],
  ["UPDATE universe_members SET symbol = 'AAA' WHERE symbol = 'BBB'", /there twice: AAA, AAA/],
];
for (const [change, says] of UNIVERSE) test(`universe: ${says.source}`, async () => assert.match((await check('universe', change)).join(), says));

test('history: just under the share that is needed fails', async () => {
  assert.deepEqual(await check('history', '', { ...LIMITS, GATE_HISTORY_COVERAGE_MIN_PCT: '75' }), []);
  assert.match((await check('history', '', { ...LIMITS, GATE_HISTORY_COVERAGE_MIN_PCT: '75.1' })).join(), /75.0% have 200 days.*BTC\/USD/);
});

const many = (n, at) => `WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < ${n}) INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT 'm' || x, 'finnhub', 'x', 'x', 200, 1, ${at} FROM c;`;
const COLLECT = [
  ["INSERT INTO run_events (id, run_id, status, created_at) VALUES ('e3', 'daily-a-2026-12-28', 'degraded', 'x')", /degraded, not complete/],
  ["INSERT INTO job_runs (id, run_id, step, started_at, ok, dropped, created_at) VALUES ('j', 'daily-a-2026-12-28', 'news: dropped', 'x', 0, 3, 'x')", /3 calls were dropped, 0 are allowed/],
  ["DELETE FROM raw_fetches WHERE provider = 'sec'", /sec was never asked/],
  [many(61, "'2026-12-28T10:00:30.000Z'"), /finnhub: 61 calls in the minute 2026-12-28T10:00, 60 allowed/],
  [many(5001, "'2026-12-28T' || printf('%02d:%02d', x / 60 % 24, x % 60) || ':00.000Z'"), /finnhub: 5002 calls in the day 2026-12-28, 5000 allowed/],
  ["INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('daily-a-2026-12-29', 'a', '2026-12-29', 'v', 'h', 'p', 'x')", /market was closed/],
];
for (const [change, says] of COLLECT) test(`collect: ${says.source}`, async () => assert.match((await check('collect', change)).join('\n'), says));
test('collect: a name left out is not a dropped call', async () => {
  assert.deepEqual(await check('collect', "INSERT INTO job_runs (id, run_id, step, started_at, ok, dropped, created_at) VALUES ('j', 'daily-a-2026-12-28', 'gaps in shares', 'x', 1, 3, 'x')"), []);
});

test('technicals: just under the share that is needed fails, and the names without a signal are said', async () => {
  assert.match((await check('technicals', '', { ...LIMITS, GATE_TECHNICALS_COVERAGE_MIN_PCT: '75.1' })).join(), /75.0% got a signal.*BTC\/USD/);
  const later = "INSERT INTO runs (id, account_id, london_date, us_session_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('daily-a-2026-12-29', 'a', '2026-12-29', '2026-12-29', 'v', 'h', 'p', 'x');";
  assert.deepEqual(await check('technicals', later), []); // tonight's is not over: the last finished one counts
  assert.match((await check('technicals', `${later} INSERT INTO run_events (id, run_id, status, created_at) VALUES ('e3', 'daily-a-2026-12-29', 'degraded', 'x')`)).join(), /0.0% got a signal/);
});
for (const [change, says] of [
  ["DELETE FROM bars_daily WHERE symbol = 'CCC'", /no name of global has two recent closes/],
  ["DELETE FROM bars_daily WHERE symbol = 'BTC/USD' AND session_date < (SELECT MAX(session_date) FROM bars_daily WHERE symbol = 'BTC/USD')", /no name of crypto/],
  ['UPDATE universe_members SET sector = NULL', /no sector/],
]) test(`discover: ${says.source}`, async () => assert.match((await check('discover', change)).join(), says));

test('a named test that failed, was skipped or is not there fails the gate', () => {
  const report = (...tests) => ({ success: tests.every(t => t.status !== 'failed'), testResults: [{ assertionResults: tests }] });
  assert.deepEqual(problemsIn(report({ title: 'a', status: 'passed' }), ['a']), []);
  assert.deepEqual(problemsIn(report({ title: 'a', status: 'skipped' }), ['a']), ['did not run and pass: a']);
  assert.deepEqual(problemsIn(report({ title: 'a', status: 'passed' }, { title: 'b', status: 'failed' }), ['a']), ['failed: b']);
  assert.deepEqual(problemsIn({}, ['a']), ['did not run and pass: a']);
  for (const { must, core } of Object.values(CODE)) assert.ok((must ?? core.must).length > 2);
  // Node's own runner says the same in TAP.
  const tap = ['TAP version 13', '# Subtest: a', 'ok 1 - a', '    ok 1 - inside', 'ok 2 - b # SKIP not today', 'ok 3 - c \\# 10%', 'ok 4 - d # TODO', ''].join('\n');
  assert.deepEqual(problemsIn(fromTap(tap, true), ['a', 'b', 'c # 10%', 'd', 'inside']), ['did not run and pass: b', 'did not run and pass: d', 'did not run and pass: inside']);
  assert.deepEqual(problemsIn(fromTap('not ok 1 - a\nok 2 - b\n', false), ['b']), ['failed: a']);
  assert.deepEqual(problemsIn(fromTap('', false), []), ['the test run did not finish well']);
});

test('a gate check that proves "never" passes for a limit of zero only, and one that counts needs its number', () => {
  const run = (name, env) => spawnSync('node', ['scripts/gate_worker_tests.mjs', name], { cwd: root, encoding: 'utf8', env: { ...process.env, GATE_RISK_CASES_MIN: undefined, ...env } });
  for (const [env, says] of [[{}, /GATE_RISK_CASES_MIN is not set/], [{ GATE_RISK_CASES_MIN: '100000' }, /cases passed, and GATE_RISK_CASES_MIN is 100000/]]) { const r = run('risk', env); assert.equal(r.status, 1); assert.match(r.stderr, says); }
  assert.equal(run('risk', { GATE_RISK_CASES_MIN: '60' }).status, 0);
  assert.equal(CODE['money-paths'].zero, 'GATE_DUPLICATE_ORDERS_MAX');
});

const REPLAY = [
  [/no replay has run yet/, 'DROP TRIGGER job_runs_no_delete; DELETE FROM job_runs'],
  [/did not come to a good end/, "INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES ('later', 'later', 'replay', 'x', 0, 'the books do not balance on 3 counts', 'x')"],
  [/did not come to a good end/, "INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES ('later', 'later', 'replay', 'x', 1, 'report: ../../d1/database', 'x')"],
  [/no report in R2/, '', null], [/cannot be read/, '', '{"sessions": 3'], [/not in the shape/, '', 'null'], [/not in the shape/, '', { ...REPORT, sessions: '3' }], [/not in the shape/, '', { ...REPORT, sessions: 300 }], [/not in the shape/, '', { ...REPORT, bookProblems: undefined }],
  [/shorter than the gate asks for/, '', { ...REPORT, sessions: 2, line: [{}, {}] }], [/do not balance on every day/, '', { ...REPORT, bookProblems: ['2026-12-28: cash is 123456789, the trades give 1'] }],
];
for (const [says, change, report] of REPLAY) test(`replay-balance: ${says.source}, and no figure of the report is said`, async () => {
  const said = (await check('replay-balance', change, LIMITS, files(report))).join();
  assert.match(said, says);
  assert.doesNotMatch(said, /\d{2}/);
});
test('replay-balance says that it passed and nothing else', async () => {
  const db = world();
  assert.deepEqual(await CHECKS['replay-balance'](async sql => db.prepare(sql).all(), LIMITS, files()), { problems: [], said: 'passed' });
});
