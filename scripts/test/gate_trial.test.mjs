// The gate checks of Phases 9 and 10 that read the paper trial: what makes each pass, that nothing missing ever does, and that no result
// is said in a public log.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CHECKS, reader, targetOf } from '../gate_data.mjs';

const root = path.join(import.meta.dirname, '..', '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
const NAMES = ['trial-baseline', 'benchmark-basket', 'weekly-report', 'go-live-conditions'];
const phase9 = JSON.parse(read('gates/phase-9.yaml').replace(/^\s*#.*$/gm, '')).thresholds;
const LIMITS = { ...Object.fromEntries(Object.entries(phase9).map(([k, v]) => [`GATE_${k.toUpperCase()}`, String(v)])), GATE_CONDITIONS_REQUIRED: '8' };
const frozen = Object.fromEntries(Object.entries(JSON.parse(read('config/go-live.json'))).filter(([, v]) => typeof v === 'number'));
const trading = JSON.parse(read('config/trading.json')), CONFIG = createHash('sha256').update(JSON.stringify(trading)).digest('hex');
const BASE = { config: CONFIG, rules: 1, prompt: 'v1', research_model: 'small', manager_model: 'large' };
const NOW = Date.parse('2027-01-16T07:00:00Z'), KEY = 'reports/weekly/2027-01-15.json';
const REPORT = {
  to: '2027-01-15', segment: { started_on: '2027-01-04' }, result: { since_start_bps: 1234 }, limits: frozen,
  conditions: [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ n, name: `Name ${'ABCDEFGH'[n - 1]}`, measured: true, met: true, value: '+12.34 points', needs: 'x' })),
};
const change = (n, over) => ({ ...REPORT, conditions: REPORT.conditions.map(c => (c.n === n ? { ...c, ...over } : c)) });

function world({ baseline = BASE, cash = trading.trial.STARTING_CASH_USD * 100, members = ['AAA', 'BBB'], more = '' } = {}) {
  const db = new DatabaseSync(':memory:'), dir = path.join(root, 'packages/db/migrations');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const [symbol, version] of [['AAA', 'v'], ['BBB', 'v'], ['OLD', 'before']]) db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, ?2, ?1, ?1, 'us_equity', 'us', 1, '1', '2026-12-01')").run(symbol, version);
  db.exec("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, kind, created_at) VALUES ('r', 'a', '2027-01-04', 'v', 'h', 'p', 'daily', 'x'), ('s', 'a', '2027-01-11', 'v', 'h', 'p', 'daily', 'x')");
  const begin = db.prepare("INSERT INTO trial_segments (id, account_id, started_on, starting_cash_cents, baseline_json, benchmark_basket_json, reason, created_at) VALUES (?1, 'a', ?1, ?2, ?3, ?4, 'x', 'x')");
  begin.run('2027-01-04', cash, typeof baseline === 'string' ? baseline : JSON.stringify(baseline), JSON.stringify({ members }));
  db.prepare("INSERT INTO value_lines (id, account_id, london_date, started_on, line_json, created_at) VALUES ('l', 'a', '2027-01-15', '2027-01-04', ?, 'x')").run(JSON.stringify({ points: [{ benchmark_cents: 1 }, { benchmark_cents: 2 }] }));
  db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES ('w', 'w', 'weekly report', 'x', 1, ?, 'x')").run(`report: ${KEY}`);
  if (more) db.exec(more);
  return db;
}
const files = report => async key => (key === KEY && report !== null ? Buffer.from(typeof report === 'string' ? report : JSON.stringify(report)) : null);
const check = async (name, { report = REPORT, limits = LIMITS, now = NOW, ...over } = {}) => { const db = world(over); return CHECKS[name](async sql => db.prepare(sql).all(), limits, files(report), now); };

test('config/go-live.json has the figures of gates/phase-9.yaml, and the cost model those of config/trading.json', () => {
  assert.deepEqual(frozen, phase9);
  assert.deepEqual([frozen.cost_model_bps_shares, frozen.cost_model_bps_coins], [trading.grading.COST_MODEL_BPS.us_equity, trading.grading.COST_MODEL_BPS.crypto]);
});

test('a trial that is all right passes them, in production, with single SELECTs', async () => {
  for (const name of NAMES) {
    assert.equal(targetOf(name), 'production');
    assert.deepEqual((await check(name)).problems, [], name);
    const db = world(), cf = { request: async (method, to, { sql }) => { assert.deepEqual([method, to], ['POST', 'd1/database/id/query']); return [{ results: db.prepare(sql).all() }]; } };
    assert.deepEqual((await CHECKS[name](reader(cf, 'id'), LIMITS, files(REPORT), NOW)).problems, [], name);
  }
  assert.equal(targetOf('universe'), 'preview');
});
test('before the trial begins none passes', async () => {
  for (const name of NAMES) assert.deepEqual((await check(name, { more: 'DROP TRIGGER trial_segments_no_delete; DELETE FROM trial_segments' })).problems, ['the trial has not begun'], name);
});
test('no threshold, no pass', async () => {
  for (const name of ['weekly-report', 'go-live-conditions']) await assert.rejects(check(name, { limits: {} }), /not set/);
  for (const key of Object.keys(LIMITS).filter(k => k !== 'GATE_CONDITIONS_REQUIRED')) await assert.rejects(check('weekly-report', { limits: { ...LIMITS, [key]: undefined } }), new RegExp(`${key} is not set`));
});

const second = (over = {}, basket = ['AAA', 'BBB']) => `INSERT INTO trial_segments (id, account_id, started_on, starting_cash_cents, baseline_json, benchmark_basket_json, reason, created_at) VALUES ('2', 'a', '2027-01-11', 5, '${JSON.stringify({ ...BASE, ...over })}', '${JSON.stringify({ members: basket })}', 'x', 'x');`;
test('trial-baseline: each part has to be there, in every segment, and the running one is this repository\'s', async () => {
  for (const key of Object.keys(BASE)) assert.match((await check('trial-baseline', { baseline: { ...BASE, [key]: undefined } })).problems.join(), /of 2027-01-04 does not hold its settings/, key);
  assert.match((await check('trial-baseline', { baseline: 'x' })).problems.join(), /does not hold its settings/);
  assert.match((await check('trial-baseline', { cash: 5 })).problems.join(), /starting cash of config\/trading.json/);
  assert.match((await check('trial-baseline', { baseline: { ...BASE, config: 'a'.repeat(64) } })).problems.join(), /began with another config/);
  assert.deepEqual((await check('trial-baseline', { baseline: { ...BASE, config: 'a'.repeat(64) }, more: second() })).problems, []); // it changed, and a segment began: its cash is what the account had
  assert.match((await check('trial-baseline', { more: second({ prompt: '' }) })).problems.join(), /of 2027-01-11/);
});

test('benchmark-basket: that day\'s universe, whole and once each, and the line has it', async () => {
  for (const [members, says] of [[['AAA'], /not that day's universe/], [['AAA', 'BBB', 'OLD'], /not that day's universe/], [['AAA', 'AAA', 'BBB'], /each name once/], [[], /each name once/]]) assert.match((await check('benchmark-basket', { members })).problems.join(), says);
  assert.deepEqual((await check('benchmark-basket', { members: ['BBB', 'AAA'] })).problems, []);
  const line = (started, points) => `INSERT INTO value_lines (id, account_id, london_date, started_on, line_json, created_at) VALUES ('m', 'a', '2027-01-16', '${started}', '${JSON.stringify({ points })}', 'x');`;
  assert.match((await check('benchmark-basket', { more: line('2027-01-04', [{ benchmark_cents: null }]) })).problems.join(), /no buy and hold/);
  assert.match((await check('benchmark-basket', { more: second() })).problems.join(), /no buy and hold for the running segment/);
  assert.deepEqual((await check('benchmark-basket', { more: second() + line('2027-01-11', [{ benchmark_cents: 1 }]) })).problems, []);
});

const REPORTS = [
  [/no weekly report has been written/, { more: 'DROP TRIGGER job_runs_no_delete; DELETE FROM job_runs' }],
  [/could not be written/, { more: "INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES ('f', 'f', 'weekly report', 'x', 0, 'could not be written (Error)', 'x')" }],
  [/could not be written/, { more: "INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES ('f', 'f', 'weekly report', 'x', 1, 'report: ../secrets.json', 'x')" }],
  [/not in R2/, { report: null }], [/not in the shape/, { report: '{' }], [/not in the shape/, { report: { ...REPORT, conditions: REPORT.conditions.slice(1) } }], [/not in the shape/, { report: { ...REPORT, conditions: REPORT.conditions.map(c => ({ ...c, n: 1 })) } }],
  [/more than a week old/, { now: NOW + 9 * 86_400_000 }], [/not of the segment that is running/, { more: second() }],
];
for (const [says, over] of REPORTS) test(`the weekly report and the go-live conditions: ${says.source}`, async () => {
  for (const name of ['weekly-report', 'go-live-conditions']) assert.match((await check(name, over)).problems.join(), says, name);
});

test('weekly-report: every condition measured, against this gate\'s own figures; an unmet one is no fault of the report', async () => {
  assert.match((await check('weekly-report', { report: change(5, { measured: false }) })).problems.join(), /not measured yet: Name E$/);
  assert.match((await check('weekly-report', { report: change(5, { value: '' }) })).problems.join(), /not measured yet: Name E$/);
  assert.match((await check('weekly-report', { report: { ...REPORT, limits: { ...frozen, min_hit_rate_pct: 40 } } })).problems.join(), /another figure than the gate: min_hit_rate_pct$/);
  assert.deepEqual((await check('weekly-report', { report: change(3, { met: false }) })).problems, []);
});

test('go-live-conditions: seven of eight are not enough, whichever is missing, and the log does not say which', async () => {
  for (let n = 1; n <= 8; n++) for (const over of [{ met: false }, { measured: false }, { met: 'yes' }]) {
    const { problems } = await check('go-live-conditions', { report: change(n, over) });
    assert.deepEqual(problems, ['not every go-live condition is met: the weekly report says which']);
  }
  assert.match((await check('go-live-conditions', { report: { ...REPORT, limits: { ...frozen, min_final_grades: 6 } } })).problems.join(), /other figures/);
});
test('no figure of the report is ever said', async () => {
  for (const name of ['weekly-report', 'go-live-conditions']) for (const report of [REPORT, change(3, { met: false }), change(3, { measured: false })]) assert.doesNotMatch(JSON.stringify(await check(name, { report })), /12[.,]?34/);
});
