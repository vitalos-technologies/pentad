// The Phase 1 gate checks: what makes each pass, and that nothing missing ever passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ENDED, KNOWN, PRACTICE } from '../manager_counts.mjs';
import { reached } from '../gate_live_run.mjs';
import { rulesHash, settingsOf } from '../../services/worker/src/run/trial-settings.ts';
import { CHECKS as ALL, reader, settingsHere } from '../gate_data.mjs';
import { UNREADABLE, breaches, tooMany } from '../breaches.mjs';
import { CHECKS as CODE, fromTap, problemsIn } from '../gate_worker_tests.mjs';

const root = path.join(import.meta.dirname, '..', '..');
/** Those of the paper trial and of the figures of money have files of their own (gate_trial.test.mjs, gate_money.test.mjs). */
const ELSEWHERE = ['money-agrees', 'trial-baseline', 'benchmark-basket', 'weekly-report', 'go-live-conditions'];
const CHECKS = Object.fromEntries(Object.entries(ALL).filter(([name]) => !ELSEWHERE.includes(name)));
const LIMITS = { GATE_UNIVERSE_US: '2', GATE_UNIVERSE_GLOBAL: '1', GATE_UNIVERSE_CRYPTO: '1', GATE_HISTORY_COVERAGE_MIN_PCT: '75', GATE_DROPPED_CALLS_MAX: '0', GATE_TECHNICALS_COVERAGE_MIN_PCT: '75', GATE_CLEAN_DRY_RUNS: '1', GATE_RULE_BREACHES_MAX: '0', GATE_REPLAY_MIN_SESSIONS: '3' };
/** Noon after the evening of `world`. */
const NEXT_DAY = Date.parse('2026-12-29T12:00:00Z');
/** What the evenings of `world` ran under, taken for this repository's own. */
const HERE = { rules: 'h', prompt: 'p' };
const REPLAYED = 'report: reports/replay/replay-2026-12-28T213000.json; sessions: 3';
const NAMES = [['AAA', 'us', 'NYSE', null], ['BBB', 'us', 'NASDAQ', null], ['CCC', 'global', 'NYSE', null], ['BTC/USD', 'crypto', 'CRYPTO', '0.01']];

const published = (db, day, note = '1 waiting for approval; 0 blocked') => db.prepare("INSERT INTO publications (id, account_id, london_date, attempt, note, created_at) VALUES (?, 'a', ?, 'x', ?, 'x')").run(`daily-a-${day}`, day, note);
/** A buy within every rule on the evening of 28 December, or with what `over` says. */
function propose(db, symbol, over = {}) {
  const p = { ...NOVA, ...over }, run = 'daily-a-2026-12-28';
  db.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, limit_price, stop_price, reference_price, initial_status, mode, created_at) VALUES (?, ?, 'a', 'c', ?, 'buy', ?, 'limit', ?, ?, ?, ?, 'dry', 'x')").run(symbol, run, symbol, p.qty, p.limit_price, p.stop_price, p.reference_price, p.status);
  if (p.checks !== null) db.prepare("INSERT INTO risk_reviews (id, proposal_id, stage, passed, checks_json, limits_json, portfolio_json, created_at) VALUES (?, ?, 'proposed', 5, ?, ?, ?, 'x')").run(symbol, symbol, p.checks, p.limits, p.portfolio);
  if (p.eligible !== null) db.prepare("INSERT INTO candidates (id, run_id, symbol, agree, eligible, score, shortlisted, created_at) VALUES (?, ?, ?, 3, ?, 1, 1, 'x')").run(symbol, run, symbol, p.eligible);
}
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
  published(db, '2026-12-28');
  propose(db, 'NOVA');
  for (const p of ['alpaca', 'finnhub', 'sec', 'coingecko']) db.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) VALUES (?, ?, 'x', 'x', 200, 1, '2026-12-28T21:20:00.000Z')").run(p, p);
  db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, ok, items, dropped, note, created_at) VALUES ('replay', 'replay', 'replay', 'x', 1, 4, 0, ?, 'x')").run(`${REPLAYED}; left out: A: no prices`);
  return db;
}
const check = async (name, change = '', limits = LIMITS) => { const db = world(); if (change) db.exec(change); return (await CHECKS[name](async sql => db.prepare(sql).all(), limits, NEXT_DAY, HERE)).problems; };

test('a good evening passes them all', async () => { for (const name of Object.keys(CHECKS)) assert.deepEqual(await check(name), [], name); });

test('an empty database passes none', async () => {
  for (const name of Object.keys(CHECKS)) assert.notDeepEqual(await check(name, 'DROP TABLE universe_members; CREATE TABLE universe_members (universe_version, symbol, name, grp, exchange, sector, price_step, valid_from, valid_to); DELETE FROM raw_fetches; DROP TRIGGER runs_no_delete; DELETE FROM runs; DROP TRIGGER job_runs_no_delete; DELETE FROM job_runs;'), [], name);
});

test('the checks send single SELECTs to the preview database and nothing else', async () => {
  for (const name of Object.keys(CHECKS)) {
    const db = world(), sent = [];
    const cf = { request: async (method, to, { sql }) => { sent.push([method, to]); assert.match(sql, /^SELECT [^;]*$/, name); return [{ results: db.prepare(sql).all() }]; } };
    assert.deepEqual((await CHECKS[name](reader(cf, 'id'), LIMITS, NEXT_DAY, HERE)).problems, [], name);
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

// The mockup's NOVA: 9.895 at no more than $414.00 in a portfolio of $102,420.00, with its stop 8% below $412.60.
const CHECKS_OK = JSON.stringify(['position_limit', 'stop_loss', 'new_trades', 'daily_loss', 'kill_switch'].map(key => ({ key, ok: true })));
const LIMITS_JSON = { maxPositionBps: '1000', stopLossBps: '800', maxNewTradesPerDay: 3, dailyLossLimitBps: '200' }, WAS = { portfolioValueCents: '10242000', killSwitchOn: false, buysStopped: false, positions: [{ symbol: 'MERI', qty: '40000000000' }] };
const NOVA = { symbol: 'NOVA', side: 'buy', qty: '9.895', limit_price: '414', stop_price: '379.6', reference_price: '412.6', status: 'awaiting_approval', eligible: 1, checks: CHECKS_OK, limits: JSON.stringify(LIMITS_JSON), portfolio: JSON.stringify(WAS) };
const config = JSON.parse(fs.readFileSync(path.join(root, 'config/trading.json'), 'utf8')), was = over => ({ portfolio: JSON.stringify({ ...WAS, ...over }) });
test('a proposal within the rules breaks none, on both sides of each limit', () => {
  for (const over of [{}, { qty: '24.739' }, { side: 'sell', symbol: 'MERI', limit_price: null, stop_price: null, eligible: 0, ...was({ buysStopped: true }) }, { stop_price: '375.5' }]) assert.deepEqual(breaches({ ...NOVA, ...over }, config), [], JSON.stringify(over));
  assert.deepEqual(breaches({ ...NOVA, status: 'blocked', qty: '100', checks: CHECKS_OK.replace('true', 'false') }, config), []); // blocked is what the gate is for
  for (const [over, says] of [
    [{ checks: null }, /no risk review/], [{ checks: CHECKS_OK.replace('true', 'false') }, /although a check failed/], [{ checks: '[]' }, /although a check failed/], [{ qty: '24.74' }, /above the position limit/],
    [{ ...was({ positions: [{ symbol: 'NOVA', qty: '20000000000' }] }) }, /above the position limit/], [was({ portfolioValueCents: null }), /cannot be measured/], [{ limit_price: null }, /cannot be measured/],
    [{ stop_price: null }, /no stop-loss/], [{ stop_price: '412.6' }, /no stop-loss/], [{ stop_price: '375' }, /no stop-loss/], [{ eligible: 0 }, /not eligible/], [{ eligible: null }, /not eligible/],
    [was({ killSwitchOn: null }), /trading was stopped/], [was({ buysStopped: true }), /loss day/], [{ side: 'sell' }, /not held/], [{ limits: JSON.stringify({ ...LIMITS_JSON, maxPositionBps: '1100' }) }, /looser limits/], [{ limits: '{}' }, /looser limits/],
  ]) { const found = breaches({ ...NOVA, ...over }, config); assert.equal(found.length, 1, `${says}: ${found}`); assert.match(found[0], says); }
});

test('a stored proposal that cannot be read is said to be so, without the value that could not be', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'config/trading.json'), 'utf8')), portfolio = JSON.parse(NOVA.portfolio);
  for (const over of [{ qty: '12,5' }, { limit_price: 'abc' }, { portfolio: JSON.stringify({ ...portfolio, portfolioValueCents: 123456.78 }) }, { checks: '[{"ok":tr' }, { limits: null }, { portfolio: null }]) assert.deepEqual(breaches({ ...NOVA, ...over }, config), [UNREADABLE], JSON.stringify(over));
  assert.doesNotMatch(UNREADABLE, /\d/);
});

/** Evenings in a row up to 28 December, the newest first in `notes`; null published nothing. */
function evenings(notes, last = 'complete', settings = () => ['h', 'p']) {
  const db = world();
  notes.forEach((note, k) => {
    const day = new Date(Date.parse('2026-12-27') - k * 86_400_000).toISOString().slice(0, 10), id = `daily-a-${day}`;
    db.prepare("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES (?, 'a', ?, ?, ?, ?, 'x')").run(id, day, `v${k}`, ...settings(k)); // each has a list of names of its own
    db.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES (?, ?, ?, 'x')").run(`${id}:e`, id, k === notes.length - 1 ? last : 'complete');
    if (note !== null) published(db, day, note);
  });
  return db;
}
const dryRuns = async (db, over = {}, now = NEXT_DAY) => (await CHECKS['dry-runs'](async sql => db.prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3', ...over }, now, HERE)).problems;
test('dry runs: the newest evenings in a row, each published on an answer; anything else is waiting and says what is missing', async () => {
  assert.deepEqual(await dryRuns(evenings(['ok', 'ok'])), []);
  assert.deepEqual(await dryRuns(evenings(['ok', 'ok', null])), []); // an older one does not count
  assert.deepEqual(await dryRuns(evenings(['ok'])), ['waiting: 2 of 3 evenings in a row have published; the evening of 2026-12-26 did not begin']);
  assert.match((await dryRuns(evenings(['ok', null]))).join(), /^waiting: 2 of 3 .*; the evening of 2026-12-26 published nothing/);
  assert.match((await dryRuns(evenings(['ok', 'ok'], 'failed'))).join(), /^waiting: 2 of 3 .*; the evening of 2026-12-26 did not finish/);
  assert.match((await dryRuns(evenings(['0 waiting; no answer from the manager', 'ok']))).join(), /^waiting: 1 of 3 .*had no answer/);
  assert.match((await dryRuns(evenings(['0 waiting; the account could not be read whole', 'ok']))).join(), /^waiting: 1 of 3 .*could not read the account/);
  const tonight = evenings(['ok', 'ok']);
  tonight.exec("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('daily-a-2026-12-29', 'a', '2026-12-29', 'v', 'h', 'p', 'x'); INSERT INTO run_events (id, run_id, status, created_at) VALUES ('t', 'daily-a-2026-12-29', 'running', 'x')");
  assert.deepEqual(await dryRuns(tonight), []); // tonight's is not over
  tonight.exec("INSERT INTO run_events (id, run_id, status, created_at) VALUES ('u', 'daily-a-2026-12-29', 'failed', 'x')");
  assert.deepEqual(await dryRuns(tonight), ['waiting: 0 of 3 evenings in a row have published; the evening of 2026-12-29 did not finish']);
});
test("dry runs: what the manager's answers came to is counted, also while the gate waits, and no name, account or word that isn't ours is in it", async () => {
  const db = evenings(['ok', 'ok'], 'failed'), id = 'daily-a-2026-12-27', all = async () => (await CHECKS['dry-runs'](async sql => db.prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3' }, NEXT_DAY)).counts;
  assert.ok(!(await all()).join().includes('2026-12-27')); // nothing says that it was a practice evening
  db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES (?, ?, 'report', 'x', 1, 'report: reports/practice/2026-12-27.md; x', 'x')").run(`${id}:report`, id);
  const before = (await all()).find(c => c.startsWith('2026-12-27'));
  const call = (symbol, action, note = null) => db.prepare("INSERT INTO calls (id, run_id, account_id, symbol, action, reason, held, opened, note, created_at) VALUES (?, ?, 'a', ?, ?, 'CANARY words', 0, 0, ?, 'x')").run(`${id}:${symbol}`, id, symbol, action, note);
  const drop = (n, symbol, action, reason) => db.prepare("INSERT INTO rejected_actions (id, run_id, symbol, action, reason, created_at) VALUES (?, ?, ?, ?, ?, 'x')").run(`${id}:r${n}`, id, symbol, action, reason);
  const asked = (n, outcome) => db.prepare("INSERT INTO agent_calls (id, run_id, agent, model, prompt_version, sheet_hash, outcome, reject_reason, created_at) VALUES (?, ?, 'manager', 'm', 'v3', 'h', ?, 'CANARY why', 'x')").run(`${id}:manager:${n}`, id, outcome);
  for (const [s, a, note] of [['CANARYA', 'buy'], ['CANARYB', 'hold'], ['CANARYC', 'hold'], ['CANARYD', 'hold', 'no decision: held by default'], ['CANARYE', 'sell']]) call(s, a, note);
  drop(1, 'CANARYF', 'hold', 'it names no check'); drop(2, 'CANARYG', 'hold', 'it names no check'); drop(3, 'CANARYH', 'CANARY', 'CANARY of somebody else');
  asked(1, 'rejected'); asked(2, 'ok');
  const told = (n, step, items) => db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, ok, items, note, created_at) VALUES (?, ?, ?, 'x', 1, ?, 'CANARYA CANARYB', 'x')").run(`${id}:${step} ${n}`, id, step, items);
  assert.match((await all()).find(c => c.startsWith('2026-12-27')), /; how its news came was not recorded yet; older news was not read yet; 0 names on the evening's list$/); // from before these rows
  told(1, 'news again', 7);
  assert.match((await all()).find(c => c.startsWith('2026-12-27')), /; no news came, so nothing could be bought; older news: 0 pages came in 0 seconds, 0 names read for the first time; 0 names on the evening's list$/);
  told(1, 'news not read', 50); told(2, 'news not read', 3); told(1, 'news was read', 1);
  // Older news: three questions, one of them left for the next evening, one that failed, and the same name read twice over. What a step dropped has a row of its own.
  const older = (step, from, to, items, note, key = step) => db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, finished_at, ok, items, note, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'x')").run(`${id}:${key}`, id, step, `2026-12-27T21:${from}.000Z`, `2026-12-27T21:${to}.000Z`, items, note);
  older('older news 1', '20:00', '20:30', 900, 'pages: 12; the older news was not whole for CANARYA'); older('older news 2', '20:31', '21:40', 70, 'pages: 3'); older('older news 3', '21:41', '21:41', 0, 'left for the next evening: the time for older news was used up');
  older('older news 2: dropped', '20:31', '29:59', 0, 'pages: 99', 'dropped'); older('older news was read', '20:30', '29:59', 9, 'CANARYA CANARYB', 'older news was read 1'); older('older news was read', '21:40', '29:59', 10, 'CANARYC', 'older news was read 2');
  const list = (version, symbol) => db.prepare("INSERT INTO universe_members (universe_version, symbol, asset_class, grp, name, rank, qty_step, valid_from) VALUES (?, ?, 'us_equity', 'us', 'CANARY Inc', 1, '1', '2026-12-01')").run(version, symbol);
  list('v0', 'CANARYA'); list('v0', 'CANARYB'); list('v1', 'CANARYC');
  const counts = await all(), here = counts.find(c => c.startsWith('2026-12-27'));
  assert.notEqual(before, undefined);
  assert.match(here, /^2026-12-27, the manager: answered, 1 answers refused whole, 0 calls failed; \d+ buys, 2 holds and 1 sells stood; 3 decisions dropped \(hold: it names no check: 2; another action: another reason: 1\); the news of 54 names did not come; older news: 15 pages came in 101 seconds, 19 names read for the first time; 2 names on the evening's list$/);
  assert.doesNotMatch(counts.join(), /CANARY|daily-|NOVA/);
});
test('dry runs: of an evening on the real account nothing is counted in public, whatever was sold or held', async () => {
  const db = evenings(['ok', 'ok']), id = 'daily-a-2026-12-27';
  db.prepare("INSERT INTO calls (id, run_id, account_id, symbol, action, reason, held, opened, created_at) VALUES ('s', ?, 'a', 'CANARYA', 'sell', 'x', 1, 1, 'x')").run(id);
  db.prepare("INSERT INTO rejected_actions (id, run_id, symbol, action, reason, created_at) VALUES ('h', ?, 'CANARYB', 'buy', 'already held', 'x')").run(id);
  db.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES ('p', ?, 'a', 's', 'CANARYA', 'sell', '1', 'market', '1', 'awaiting_approval', 'paper', 'x')").run(id);
  const { counts } = await CHECKS['dry-runs'](async sql => db.prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3' }, NEXT_DAY);
  assert.deepEqual(counts.slice(0, -2).map(c => c.slice(0, 10)), ['2026-12-28']); // that one's proposal is a practice one
  assert.ok(fs.readFileSync(path.join(root, 'services/worker/src/routes/rows.ts'), 'utf8').includes(`export const PRACTICE = "${PRACTICE}";`));
});
test('a name that left the list for an evening and is back is counted once, and one that only came, only left or came back later is not', async () => {
  const db = evenings([]), said = async () => (await CHECKS['dry-runs'](async sql => db.prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3' }, NEXT_DAY)).counts.at(-2);
  db.exec("UPDATE universe_members SET valid_to = '2026-12-30' WHERE valid_to IS NULL");
  const list = (version, from, to, names) => names.forEach(s => db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) VALUES (?, ?, ?, ?, 'us_equity', 'us', 1, '1', ?, ?)").run(`${version}:${s}`, version, s, s, from, to));
  const evening = (day, version) => db.prepare("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES (?, 'b', ?, ?, 'h', 'p', 'x')").run(`daily-b-${day}`, day, version);
  list('l1', '2026-12-30', '2026-12-31', ['STAYS', 'BACK', 'GONE']); list('l2', '2026-12-31', '2027-01-02', ['STAYS', 'GONE', 'CAME']); list('l3', '2027-01-02', null, ['STAYS', 'BACK', 'CAME', 'NEW']);
  evening('2026-12-30', 'l1');
  assert.match(await said(), /: 0$/);
  evening('2027-01-02', 'l2'); // stored as it has to be
  assert.match(await said(), /: 0$/);
  evening('2026-12-31', 'l2'); evening('2027-01-01', 'l2');
  assert.match(await said(), /^names on the list now [^A-Z]*: 1$/);
});
test('the last build of the list is said by when and how it ended, never by what its row says, and beside it since when the list is in force', async () => {
  const db = evenings([]), said = async () => (await CHECKS['dry-runs'](async sql => db.prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3' }, NEXT_DAY)).counts.at(-1), { since, names } = db.prepare('SELECT MAX(valid_from) AS since, COUNT(*) AS names FROM universe_members WHERE valid_to IS NULL').get();
  const force = `; the list in force is of ${since}, ${names} names`;
  assert.equal(await said(), `the last build of the list that ended: none${force}`);
  let day = 1;
  for (const [ok, note, how] of [
    [1, '3% changed; CANARY', 'done'], [1, 'let in by hand: the list CANARY', 'let in by hand'], [0, 'not let in: CANARY', 'not let in'], [0, 'refused: CANARY; the one in force stays', 'refused, the one in force stays'],
    [0, 'could not be built (CANARY); the one in force stays', 'could not be built, the one in force stays'], [0, '150 names, not in force: CANARY', 'not in force'],
  ]) {
    const at = `2027-01-0${++day}T06:33:10.000Z`;
    db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, finished_at, ok, note, created_at) VALUES (?1, ?1, 'universe', ?2, ?2, ?3, ?4, ?2)").run(`universe-${day}`, at, ok, note);
    assert.equal(await said(), `the last build of the list that ended: 2027-01-0${day} 06:33 UTC, ${how}${force}`);
  }
  const code = fs.readFileSync(path.join(root, 'services/worker/src/run/workflow.ts'), 'utf8');
  for (const [begins] of ENDED) assert.ok(code.includes(`\`${begins}`), begins);
});
test('the counts ask for the news by the names its rows have', () => {
  const code = fs.readFileSync(path.join(root, 'services/worker/src/run/record.ts'), 'utf8');
  assert.match(code, /NEWS_READ = 'news was read', NEWS_LEFT = 'news not read', OLDER_READ = 'older news was read'/);
  assert.ok(fs.readFileSync(path.join(root, 'services/worker/src/run/daily.ts'), 'utf8').includes('stage(`older news ${k + 1}`, '));
  assert.ok(fs.readFileSync(path.join(root, 'services/worker/src/run/daily.ts'), 'utf8').includes("stage('news again', "));
  assert.ok(fs.readFileSync(path.join(root, 'services/worker/src/run/collect.ts'), 'utf8').includes('notes(`pages: ${got.asked}`, '));
});
test('the reasons the counts know are all that code gives for dropping a decision of the manager', () => {
  const read = f => fs.readFileSync(path.join(root, f), 'utf8'), body = read('services/worker/src/agents/reasons.ts').split('export function against')[1].split('\n}')[0];
  const given = [...body.matchAll(/return '([^']+)'|return "([^"]+)"|: '(the reason[^']+)'/g)].map(m => m[1] ?? m[2] ?? m[3]);
  const core = read('packages/core/src/manager.ts'), engine = [...core.matchAll(/reject\('([^']+)'\)/g)].map(m => m[1]), notes = [...core.matchAll(/call\.note = name\.held \? '([^']+)' : '([^']+)'/g)].flatMap(m => [m[1], m[2]]);
  const all = [...given, ...['buy', 'hold', 'sell'].map(a => `the reason is for a ${a}`), ...engine, ...notes];
  assert.deepEqual([...new Set(all)].sort(), [...KNOWN].sort());
});
test('dry runs: a row holds one kind of evening, the one of this repository; another begins it again', async () => {
  const other = day => [`waiting: ${day === '2026-12-27' ? 1 : 2} of 3 evenings in a row have published; the evening of ${day} ran under other settings than those of this repository`];
  for (const changed of [['h0', 'p'], ['h', 'p0']]) {
    assert.deepEqual(await dryRuns(evenings(['ok', 'ok'], 'complete', k => (k === 1 ? changed : ['h', 'p']))), other('2026-12-26'));
    assert.deepEqual(await dryRuns(evenings(['ok', 'ok'], 'complete', k => (k === 0 ? changed : ['h', 'p']))), other('2026-12-27'));
    assert.deepEqual(await dryRuns(evenings(['ok', 'ok', 'ok'], 'complete', k => (k === 2 ? changed : ['h', 'p']))), []); // before the row
  }
  // All alike, and not those of today: none counts.
  const ask = async here => (await CHECKS['dry-runs'](async sql => evenings(['ok', 'ok']).prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3' }, NEXT_DAY, here)).problems.join();
  assert.match(await ask({ rules: 'new', prompt: 'p' }), /^waiting: 0 of 3 .*the evening of 2026-12-28 ran under other settings/);
  assert.match(await ask(undefined), /^waiting: 0 of 3 .*the evening of 2026-12-28 ran under other settings/);
  // Without being told, the gate takes this repository's own: evenings that ran under those count.
  const own = await settingsHere(), db = evenings(['ok', 'ok'], 'complete', () => [own.rules, own.prompt]);
  db.exec('DROP TRIGGER runs_no_update');
  db.prepare("UPDATE runs SET rules_hash = ?, prompt_version = ? WHERE london_date = '2026-12-28'").run(own.rules, own.prompt);
  assert.deepEqual((await CHECKS['dry-runs'](async sql => db.prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3' }, NEXT_DAY)).problems, []);
});
test('dry runs: what this repository runs under is worked out as an evening stores it, with the models of production', async () => {
  const here = await settingsHere(), vars = JSON.parse(fs.readFileSync(path.join(root, 'services/worker/wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '')).env.production.vars;
  assert.match(here.rules, /^[0-9a-f]{64}$/);
  const now = await settingsOf(vars);
  assert.deepEqual(here, { rules: await rulesHash(now), prompt: now.prompt });
  assert.notEqual(here.rules, await rulesHash(await settingsOf({ ...vars, AI_MODEL_MANAGER: 'another' })));
});
test('the gate\'s script runs with Cloudflare\'s key, so it loads this repository\'s code and Node, and no package from outside', () => {
  const files = reached('scripts/gate_data.mjs');
  assert.ok(files.includes('services/worker/src/run/trial-settings.ts'));
  for (const file of files.filter(f => /\.(ts|mjs|js)$/.test(f))) for (const [, a, b] of fs.readFileSync(path.join(root, file), 'utf8').matchAll(/^(?:import|export)(?! type\b)(?:[^'";]*?\bfrom)? *['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm)) assert.match(a ?? b, /^(\.|node:|@pentad\/)/, `${file} loads ${a ?? b}`);
});
test('dry runs: an evening that never began is a gap, though no row says so, and so is last night\'s', async () => {
  const gap = evenings(['ok', 'ok', 'ok']);
  for (const sql of ['DROP TRIGGER runs_no_delete', "DELETE FROM runs WHERE london_date = '2026-12-27'"]) gap.exec(sql);
  assert.deepEqual(await dryRuns(gap), ['waiting: 1 of 3 evenings in a row have published; the evening of 2026-12-27 did not begin']);
  assert.deepEqual(await dryRuns(evenings(['ok', 'ok']), {}, Date.parse('2026-12-30T12:00:00Z')), ['waiting: 0 of 3 evenings in a row have published; the evening of 2026-12-29 did not begin']);
  // The day is London's: on a summer night it is a day further there than in UTC.
  assert.match((await dryRuns(world(), {}, Date.parse('2027-06-10T23:30:00Z'))).join(), /the evening of 2027-06-10 did not begin/);
});
test('dry runs: evenings without a single proposal have tried no rule; one that was blocked has', async () => {
  const quiet = evenings(['ok', 'ok']);
  for (const sql of ['DROP TRIGGER proposals_no_delete', 'DELETE FROM proposals']) quiet.exec(sql);
  assert.deepEqual(await dryRuns(quiet), ['waiting: none of the 3 evenings proposed anything, so no rule was tried']);
  propose(quiet, 'ORBT', { status: 'blocked', checks: CHECKS_OK.replace('true', 'false') });
  assert.deepEqual(await dryRuns(quiet), []);
  assert.match((await CHECKS['dry-runs'](async sql => quiet.prepare(sql).all(), { ...LIMITS, GATE_CLEAN_DRY_RUNS: '3' }, NEXT_DAY, HERE)).said, /^3 evenings .*; 1 of them proposed something, 1 proposals in all/);
});
test('dry runs: more buys waiting in one evening than new trades a day are allowed; blocked ones and sales do not count', async () => {
  const db = evenings(['ok', 'ok']);
  for (const symbol of ['B', 'C']) propose(db, symbol);
  propose(db, 'D', { status: 'blocked' });
  assert.deepEqual(await dryRuns(db), []); // three wait, with NOVA
  propose(db, 'E');
  assert.deepEqual(await dryRuns(db), ['an evening has more buys waiting than the limit of new trades a day']);
  assert.deepEqual(tooMany([...Array(3).fill(NOVA), { ...NOVA, side: 'sell' }], config), []);
});
test('dry runs: one broken rule fails, in a fixed sentence without a figure or a name', async () => {
  for (const [over, says] of [[{ checks: null }, 'a proposal has no risk review'], [{ eligible: null }, 'a buy was proposed of a name that was not eligible']]) {
    const db = evenings(['ok', 'ok']);
    propose(db, 'ORBT', over);
    assert.deepEqual(await dryRuns(db), [says]);
  }
  // One that cannot be read counts, however many breaches were allowed.
  const odd = evenings(['ok', 'ok']);
  propose(odd, 'ORBT', { portfolio: JSON.stringify({ ...JSON.parse(NOVA.portfolio), portfolioValueCents: 123456.78 }) });
  assert.deepEqual(await dryRuns(odd, { GATE_RULE_BREACHES_MAX: '9' }), [UNREADABLE]);
});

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

const later = (ok, note) => `INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES ('later', 'later', 'replay', 'x', ${ok}, '${note}', 'x')`;
const REPLAY = [
  [/no replay has run yet/, 'DROP TRIGGER job_runs_no_delete; DELETE FROM job_runs'],
  [/its books do not balance/, later(0, 'the books do not balance on 33 counts: see reports/replay/x.json')], [/did not come to a good end/, later(0, REPLAYED)], [/did not come to a good end/, later(1, 'report: reports/replay/replay-2026-12-28T213000.json')], [/did not come to a good end/, later(1, '')],
  [/shorter than the gate asks for/, later(1, REPLAYED.replace(': 3', ': 2'))], [/too little of the universe/, later(1, `${REPLAYED}; left out: the report is not usable: only 77% of the universe could be judged`)],
];
for (const [says, change] of REPLAY) test(`replay-balance: ${says.source}, and no figure is said`, async () => {
  const said = (await check('replay-balance', change)).join();
  assert.match(said, says);
  assert.doesNotMatch(said, /\d/);
});
test('replay-balance says that it passed and nothing else', async () => {
  const db = world();
  assert.deepEqual(await CHECKS['replay-balance'](async sql => db.prepare(sql).all(), LIMITS), { problems: [], said: 'passed' });
});
