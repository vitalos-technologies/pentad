#!/usr/bin/env node
// Gate checks of Phases 1, 2, 4, 9, 10 and 11 that are about data: what a live run left in the database of `preview`, and for the
// dry runs and the paper trial in that of `production`, the only one whose Worker may read real data with the agents (env.ts).
//   node scripts/gate_data.mjs universe | history | collect | technicals | discover | replay-balance | dry-runs | trial-baseline | benchmark-basket | weekly-report | go-live-conditions | money-agrees     (through `make gate PHASE=n`, where the secrets are)
// Counts and names of public companies only are printed: this log is public (ADR-013). Of the replay and the weekly report
// nothing is printed but whether it passed and which of the fixed sentences below says why not. Both reports are in R2, which this token
// cannot open and is not meant to: their rows in job_runs say what a gate needs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNREADABLE, breaches, tooMany } from './breaches.mjs';
import { Stop, client, namesFor, run } from './cloudflare/lib.mjs';
import { cameBack, lastBuild, managerCounts } from './manager_counts.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const OPEN = 'valid_to IS NULL';
/** What an evening of this repository runs under, as `runs` stores it: the two model ids are production's own. The list of names is no part of it. */
export async function settingsHere() {
  const { rulesHash, settingsOf } = await import('../services/worker/src/run/trial-settings.ts');
  const { vars } = JSON.parse(fs.readFileSync(path.join(root, 'services/worker/wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '')).env.production, own = await settingsOf(vars);
  return { rules: await rulesHash(own), prompt: own.prompt };
}
const few = names => (names.length > 10 ? `${names.slice(0, 10).join(', ')} and ${names.length - 10} more` : names.join(', '));
const need = (limits, name) => { const v = Number(limits[name]); if (limits[name] === undefined || !Number.isFinite(v)) throw new Stop(`${name} is not set: run it through make gate`); return v; };

/** The go-live conditions' figures as gates/phase-9.yaml has them. */
const TRIAL = {
  min_weeks: process.env.GATE_MIN_WEEKS, max_weeks: process.env.GATE_MAX_WEEKS, min_final_grades: process.env.GATE_MIN_FINAL_GRADES, min_points_ahead_of_buy_and_hold: process.env.GATE_MIN_POINTS_AHEAD_OF_BUY_AND_HOLD,
  max_drawdown_pct: process.env.GATE_MAX_DRAWDOWN_PCT, max_drawdown_worse_than_benchmark_pts: process.env.GATE_MAX_DRAWDOWN_WORSE_THAN_BENCHMARK_PTS, min_hit_rate_pct: process.env.GATE_MIN_HIT_RATE_PCT,
  orders_outside_gate_max: process.env.GATE_ORDERS_OUTSIDE_GATE_MAX, duplicate_orders_max: process.env.GATE_DUPLICATE_ORDERS_MAX, unexplained_positions_max: process.env.GATE_UNEXPLAINED_POSITIONS_MAX,
  discipline_window_weeks: process.env.GATE_DISCIPLINE_WINDOW_WEEKS, min_runs_complete_pct: process.env.GATE_MIN_RUNS_COMPLETE_PCT, cost_model_bps_shares: process.env.GATE_COST_MODEL_BPS_SHARES, cost_model_bps_coins: process.env.GATE_COST_MODEL_BPS_COINS,
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const no = why => ({ problems: [why], said: '' });
const segments = query => query('SELECT started_on, starting_cash_cents AS cash, baseline_json AS baseline, benchmark_basket_json AS basket FROM trial_segments ORDER BY started_on, rowid');
const parsed = text => { try { return JSON.parse(text); } catch { return null; } };

/** The screens whose figures of money have to agree with the journal and with each other (APP-251 in docs/10). */
const MONEY_SCREENS = ['24', '25', '26', '27', '30', '31', '38', '39', '43'];
/** The Worker compares every night, so with fewer good nights than this in the last two weeks somebody has to look why. */
const MONEY_NIGHTS = 5, MONEY_DAYS = 14;

const CONDITIONS = ['Length', 'Sample', 'Result', 'Drawdown', 'Hit rate', 'Discipline', 'Reliability', 'Spend'];
const EIGHT = /^[01]{8}$/;

/** What the newest weekly report's own row says of it (services/worker/src/pipeline/weekly.ts), when it is of the running segment and no older than a week and a day. Otherwise why not. */
async function newestReport(query, now) {
  const [segment] = (await segments(query)).slice(-1);
  if (!segment) return 'the trial has not begun';
  const [last] = await query("SELECT ok, note FROM job_runs WHERE step = 'weekly report' ORDER BY rowid DESC LIMIT 1");
  if (!last) return 'no weekly report has been written yet';
  if (last.ok !== 1) return 'the newest weekly report could not be written';
  const report = parsed(last.note);
  if (!DAY.test(report?.to ?? '') || !EIGHT.test(report.measured ?? '') || !EIGHT.test(report.met ?? '') || typeof (report.limits ?? null) !== 'object' || !report.limits) return 'the row of the newest weekly report is not in the shape this check knows';
  if (!(now - Date.parse(report.to) <= 9 * 86_400_000)) return 'the newest weekly report is more than a week old';
  if (report.segment !== segment.started_on) return 'the newest weekly report is not of the segment that is running';
  return report;
}

/** Read by their full names, so that the pack check can see that each threshold is used (gates/rules.mjs). */
const limitsFromGate = () => ({
  GATE_UNIVERSE_US: process.env.GATE_UNIVERSE_US, GATE_UNIVERSE_GLOBAL: process.env.GATE_UNIVERSE_GLOBAL, GATE_UNIVERSE_CRYPTO: process.env.GATE_UNIVERSE_CRYPTO,
  GATE_HISTORY_COVERAGE_MIN_PCT: process.env.GATE_HISTORY_COVERAGE_MIN_PCT, GATE_DROPPED_CALLS_MAX: process.env.GATE_DROPPED_CALLS_MAX,
  GATE_TECHNICALS_COVERAGE_MIN_PCT: process.env.GATE_TECHNICALS_COVERAGE_MIN_PCT, GATE_CLEAN_DRY_RUNS: process.env.GATE_CLEAN_DRY_RUNS, GATE_RULE_BREACHES_MAX: process.env.GATE_RULE_BREACHES_MAX,
  GATE_REPLAY_MIN_SESSIONS: process.env.GATE_REPLAY_MIN_SESSIONS,
  ...Object.fromEntries(Object.entries(TRIAL).map(([k, v]) => [`GATE_${k.toUpperCase()}`, v])), GATE_CONDITIONS_REQUIRED: process.env.GATE_CONDITIONS_REQUIRED,
});

/** `query(sql)` gives rows. Each check gives what is wrong; nothing wrong is a pass, and no data at all is wrong. */
export const CHECKS = {
  async universe(query, limits) {
    const members = await query(`SELECT symbol, name, grp, exchange, sector, price_step FROM universe_members WHERE ${OPEN}`);
    const problems = [];
    for (const [grp, key] of [['us', 'GATE_UNIVERSE_US'], ['global', 'GATE_UNIVERSE_GLOBAL'], ['crypto', 'GATE_UNIVERSE_CRYPTO']]) {
      const n = members.filter(m => m.grp === grp).length, want = need(limits, key);
      if (n !== want) problems.push(`${grp} has ${n} names, not ${want}`);
    }
    const list = (what, bad) => { const names = members.filter(bad).map(m => m.symbol); if (names.length) problems.push(`${what}: ${few(names)}`); };
    const excluded = new Set(json('config/universe.seed.json').exclude_always);
    list('an excluded coin', m => excluded.has(m.symbol));
    list('not on NYSE or Nasdaq', m => m.grp !== 'crypto' && !['NYSE', 'NASDAQ'].includes(m.exchange));
    list('without a sector', m => !m.sector);
    list('a coin without its price step', m => m.grp === 'crypto' && !m.price_step);
    list('there twice', m => members.filter(o => o.symbol === m.symbol).length > 1);
    return { problems, said: `${members.length} names` };
  },

  async history(query, limits) {
    const window = json('config/trading.json').signals.TECHNICALS_WINDOW, want = need(limits, 'GATE_HISTORY_COVERAGE_MIN_PCT');
    const rows = await query(`SELECT m.symbol, (SELECT COUNT(DISTINCT b.session_date) FROM bars_daily b WHERE b.symbol = m.symbol) AS days FROM universe_members m WHERE m.${OPEN}`);
    if (!rows.length) return { problems: ['there is no universe'], said: '' };
    const short = rows.filter(r => r.days < window).map(r => r.symbol), pct = ((rows.length - short.length) * 100) / rows.length;
    return { problems: pct >= want ? [] : [`${pct.toFixed(1)}% have ${window} days, ${want}% are needed; short: ${few(short)}`], said: `${pct.toFixed(1)}% of ${rows.length} names have ${window} days` };
  },

  async collect(query, limits) {
    const max = need(limits, 'GATE_DROPPED_CALLS_MAX');
    const [last] = await query("SELECT r.id, r.us_session_date AS session, (SELECT status FROM run_events e WHERE e.run_id = r.id ORDER BY e.rowid DESC LIMIT 1) AS status FROM runs r WHERE r.kind = 'daily' AND r.id LIKE 'daily-%' ORDER BY r.london_date DESC LIMIT 1");
    if (!last) return { problems: ['no evening run yet'], said: '' };
    const problems = [];
    if (!last.session) problems.push('the last run was on a day the US market was closed: run it on a trading day');
    if (last.status !== 'complete') problems.push(`the last run is ${last.status ?? 'unknown'}, not complete`);
    const [{ dropped }] = await query(`SELECT COALESCE(SUM(dropped), 0) AS dropped FROM job_runs WHERE run_id = '${last.id.replaceAll("'", "''")}' AND step LIKE '%: dropped'`);
    if (dropped > max) problems.push(`${dropped} calls were dropped, ${max} are allowed`);
    const allowed = json('config/providers.json'), engine = json('config/intelligence.json').providers;
    const day = await query('SELECT provider, substr(fetched_at, 1, 10) AS at, COUNT(*) AS n FROM raw_fetches GROUP BY 1, 2');
    const minute = await query('SELECT provider, substr(fetched_at, 1, 16) AS at, COUNT(*) AS n FROM raw_fetches GROUP BY 1, 2');
    for (const [rows, key, what] of [[day, 'per_day', 'day'], [minute, 'provider_per_minute', 'minute']]) for (const { provider, at, n } of rows) {
      const limit = allowed[provider]?.[key] ?? engine[provider]?.[key.replace('provider_', '')];
      if (limit === undefined || n > limit) problems.push(`${provider}: ${n} calls in the ${what} ${at}, ${limit ?? 'no'} allowed`);
    }
    const seen = new Set(day.map(r => r.provider));
    for (const p of ['alpaca', 'finnhub', 'sec', 'coingecko']) if (!seen.has(p)) problems.push(`${p} was never asked`);
    return { problems, said: `the last run is complete, ${dropped} calls dropped` };
  },

  /** Of the names of the last finished run's own universe, how many got a signal in it. "Not enough history" and a stale price are no signal. */
  async technicals(query, limits) {
    const want = need(limits, 'GATE_TECHNICALS_COVERAGE_MIN_PCT');
    const [last] = await query("SELECT r.id, r.us_session_date AS session, r.universe_version AS version FROM runs r WHERE r.kind = 'daily' AND r.id LIKE 'daily-%' AND (SELECT status FROM run_events e WHERE e.run_id = r.id ORDER BY e.rowid DESC LIMIT 1) IN ('complete', 'degraded') ORDER BY r.london_date DESC LIMIT 1");
    if (!last) return { problems: ['no evening run has finished yet'], said: '' };
    if (!last.session) return { problems: ['the last run was on a day the US market was closed: run it on a trading day'], said: '' };
    const quoted = s => `'${s.replaceAll("'", "''")}'`;
    const rows = await query(`SELECT DISTINCT m.symbol, EXISTS (SELECT 1 FROM verdicts v WHERE v.run_id = ${quoted(last.id)} AND v.symbol = m.symbol AND v.check_name = 'technicals' AND v.signal <> 'none') AS made FROM universe_members m WHERE m.universe_version = ${quoted(last.version)}`);
    if (!rows.length) return { problems: ['the last run had no universe'], said: '' };
    const without = rows.filter(r => !r.made).map(r => r.symbol), pct = ((rows.length - without.length) * 100) / rows.length;
    return { problems: pct >= want ? [] : [`${pct.toFixed(1)}% got a signal, ${want}% are needed; without: ${few(without)}`], said: `${pct.toFixed(1)}% of ${rows.length} names got a signal in the last run` };
  },

  /**
   * Ten evenings in a row that published on a manager's answer with the account read whole, no proposal of theirs that breaks a rule, and
   * at least one proposal, or no rule was ever tried (docs/50-phases.md, Phase 4). An evening is due every day, so the calendar is gone
   * through and not the rows: one that never began has none. Today's counts once it is over, and until then the row ends yesterday.
   * All ran under the settings of this repository (`rules_hash` and `prompt_version`), so a row holds no two kinds of evening and is of the
   * kind that the Owner decides on: a changed rule, limit, prompt, model or source begins it again. A new list of names does not.
   * The dry run in agents-live.yml ends before anything is published, so it is none of them.
   */
  async 'dry-runs'(query, limits, now = Date.now(), here = undefined) {
    const want = need(limits, 'GATE_CLEAN_DRY_RUNS'), max = need(limits, 'GATE_RULE_BREACHES_MAX');
    const { rules: hash, prompt } = here ?? await settingsHere();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', dateStyle: 'short' }).format(now), back = n => new Date(Date.parse(today) - n * 86_400_000).toISOString().slice(0, 10);
    const stored = new Map((await query(`SELECT r.id, r.london_date AS day, r.rules_hash AS rules, r.prompt_version AS prompt, (SELECT status FROM run_events e WHERE e.run_id = r.id ORDER BY e.rowid DESC LIMIT 1) AS status, (SELECT p.note FROM publications p WHERE p.id = r.id) AS note
      FROM runs r WHERE r.kind = 'daily' AND r.id LIKE 'daily-%' ORDER BY r.london_date DESC LIMIT ${want + 1}`)).map(r => [r.day, r]));
    const isOver = r => r !== undefined && !['running', 'scheduled', null].includes(r.status), from = isOver(stored.get(today)) ? 0 : 1;
    const due = Array.from({ length: want }, (_, k) => back(from + k));
    const short = r => (r === undefined ? 'did not begin' : !['complete', 'degraded'].includes(r.status) ? 'did not finish' : r.note === null ? 'published nothing' : r.note.includes('no answer from the manager') ? 'had no answer from the manager' : r.note.includes('could not be read') ? 'could not read the account whole' : r.rules !== hash || r.prompt !== prompt ? 'ran under other settings than those of this repository' : null);
    const end = due.findIndex(day => short(stored.get(day)) !== null), clean = (end < 0 ? due : due.slice(0, end)).map(day => stored.get(day)), problems = [];
    const made = clean.length ? await query(`SELECT p.run_id AS run, p.symbol, p.side, p.qty, p.limit_price, p.stop_price, p.reference_price, p.initial_status AS status, (SELECT c.eligible FROM candidates c WHERE c.run_id = p.run_id AND c.symbol = p.symbol) AS eligible, v.checks_json AS checks, v.limits_json AS limits, v.portfolio_json AS portfolio
      FROM proposals p LEFT JOIN risk_reviews v ON v.proposal_id = p.id AND v.stage = 'proposed' WHERE p.run_id IN (${clean.map(r => `'${r.id.replaceAll("'", "''")}'`).join(', ')})`) : [];
    const byEvening = clean.map(r => made.filter(p => p.run === r.id)), tried = byEvening.filter(all => all.length).length;
    const counts = [...await managerCounts(query, due.flatMap(day => stored.get(day)?.id ?? [])), await cameBack(query), await lastBuild(query)];
    const rules = json('config/trading.json'), found = [...made.flatMap(p => breaches(p, rules)), ...byEvening.flatMap(all => tooMany(all, rules))];
    if (found.length > max || found.includes(UNREADABLE)) problems.push(...new Set(found));
    if (end >= 0) problems.push(`waiting: ${clean.length} of ${want} evenings in a row have published; the evening of ${due[end]} ${short(stored.get(due[end]))}`);
    else if (tried === 0) problems.push(`waiting: none of the ${want} evenings proposed anything, so no rule was tried`);
    return { problems, said: `${clean.length} evenings in a row have published; ${tried} of them proposed something, ${made.length} proposals in all, and none breaks a rule`, counts };
  },

  /** That there is something to answer from: names of each group with two recent closes, which a move needs, and sectors. How it answers is tested in code. */
  async discover(query) {
    const rows = await query(`SELECT m.grp, m.sector, (SELECT COUNT(DISTINCT b.session_date) FROM bars_daily b WHERE b.symbol = m.symbol AND b.session_date >= (SELECT date(MAX(session_date), '-10 days') FROM bars_daily)) AS days FROM universe_members m WHERE m.${OPEN}`);
    const priced = rows.filter(r => r.days >= 2), problems = [];
    for (const grp of ['us', 'global', 'crypto']) if (!priced.some(r => r.grp === grp)) problems.push(`no name of ${grp} has two recent closes`);
    if (!priced.some(r => r.grp !== 'crypto' && r.sector)) problems.push('no sector has a name with two recent closes');
    return { problems, said: `${priced.length} of ${rows.length} names have a recent move` };
  },

  /** The trial's segments hold what they began with, and the running one's settings are those of this repository. */
  async 'trial-baseline'(query) {
    const all = await segments(query), problems = [];
    if (!all.length) return no('the trial has not begun');
    const { configHash } = await import('../services/worker/src/run/trial-settings.ts');
    const trading = json('config/trading.json'), hash = await configHash(trading);
    if (all[0].cash !== trading.trial.STARTING_CASH_USD * 100) problems.push('the trial did not begin with the starting cash of config/trading.json');
    for (const { started_on: day, baseline } of all) {
      const b = parsed(baseline) ?? {};
      if (!DAY.test(day)) problems.push('a segment has no first day');
      if (!/^[0-9a-f]{64}$/.test(b.config ?? '') || !Number.isInteger(b.rules) || ![b.prompt, b.research_model, b.manager_model, b.sources, b.names].every(x => typeof x === 'string' && x !== '')) problems.push(`the segment of ${day} does not hold its settings, rules, prompt, both models and data sources`);
    }
    if (parsed(all.at(-1).baseline)?.config !== hash) problems.push('the running segment began with another config/trading.json than this one');
    return { problems, said: 'date, starting cash, limits, rules, prompt, models and data sources are stored' };
  },

  /** What buy and hold holds: that day's universe, whole and once each. And the line really has it. */
  async 'benchmark-basket'(query) {
    const all = await segments(query), problems = [];
    if (!all.length) return no('the trial has not begun');
    for (const { started_on: day, basket } of all) {
      const members = parsed(basket)?.members, rows = DAY.test(day) ? await query(`SELECT DISTINCT m.symbol FROM universe_members m JOIN runs r ON r.universe_version = m.universe_version WHERE r.kind = 'daily' AND r.london_date = '${day}'`) : [];
      if (!Array.isArray(members) || !members.length || new Set(members).size !== members.length) problems.push(`the segment of ${day} has no basket with each name once`);
      else if (members.toSorted().join() !== rows.map(r => r.symbol).sort().join()) problems.push(`the basket of ${day} is not that day's universe`);
    }
    const [line] = await query("SELECT started_on, json_extract(line_json, '$.points[#-1].benchmark_cents') IS NOT NULL AS held FROM value_lines ORDER BY london_date DESC, rowid DESC LIMIT 1");
    if (!line || line.started_on !== all.at(-1).started_on || !line.held) problems.push('the newest line has no buy and hold for the running segment');
    return { problems, said: `fixed on the first day of ${all.length === 1 ? 'the trial' : `each of ${all.length} segments`}` };
  },

  /** That the report measures every condition against the figures of this gate. How it measures them is tested in code. */
  async 'weekly-report'(query, limits, now = Date.now()) {
    const wanted = Object.keys(TRIAL).map(k => [k, need(limits, `GATE_${k.toUpperCase()}`)]), report = await newestReport(query, now);
    if (typeof report === 'string') return no(report);
    const other = wanted.filter(([k, v]) => report.limits[k] !== v).map(([k]) => k), unmeasured = CONDITIONS.filter((_, k) => report.measured[k] !== '1');
    return { problems: [...(other.length ? [`the report measures against another figure than the gate: ${other.join(', ')}`] : []), ...(unmeasured.length ? [`not measured yet: ${unmeasured.join(', ')}`] : [])], said: 'passed' };
  },

  /** Reads and opens nothing. Which condition is not met is a result, so only the report says it (ADR-013). */
  async 'go-live-conditions'(query, limits, now = Date.now()) {
    const required = need(limits, 'GATE_CONDITIONS_REQUIRED'), report = await newestReport(query, now);
    if (typeof report === 'string') return no(report);
    const frozen = json('config/go-live.json');
    if (Object.keys(TRIAL).some(k => report.limits[k] !== frozen[k])) return no('the report measured against other figures than config/go-live.json');
    return CONDITIONS.filter((_, k) => report.measured[k] === '1' && report.met[k] === '1').length >= required ? { problems: [], said: 'passed' } : no('not every go-live condition is met: the weekly report says which');
  },

  /**
   * What the Worker found when it compared the screens with the journal, night by night (services/worker/src/ops/money-agrees.ts). Its rows
   * hold the numbers of screens and no figure, and which screen differed stays in the row and is not said here (ADR-013).
   */
  async 'money-agrees'(query, limits, now = Date.now()) {
    const since = new Date(now - MONEY_DAYS * 86_400_000).toISOString();
    const rows = await query(`SELECT j.ok, j.note, j.started_at AS at FROM job_runs j WHERE j.step = 'money agrees' AND j.started_at >= '${since}' ORDER BY j.rowid`), notes = rows.map(r => parsed(r.note));
    if (!rows.length) return no('waiting: no night has compared the screens yet, which takes two closes of the paper account');
    if (rows.some(r => r.ok !== 1) || notes.some(n => !Array.isArray(n?.compared) || !Array.isArray(n.differs) || n.differs.length)) return no('the figures of money do not agree, or a night could not compare them');
    if (rows.length < MONEY_NIGHTS || !(now - Date.parse(rows.at(-1).at) <= 2 * 86_400_000)) return no(`waiting: fewer than ${MONEY_NIGHTS} nights in the last ${MONEY_DAYS} days have compared the screens, or not the last one`);
    if (!notes.some(n => n.whole === true)) return no('waiting: not every comparison could be made yet'); // why not is about holdings and stays in the row
    const left = MONEY_SCREENS.filter(s => !notes.at(-1).compared.includes(s));
    return left.length ? no(`waiting: these screens are not in the comparison yet: ${left.join(', ')}`) : { problems: [], said: 'the figures agree' };
  },

  /**
   * The newest replay, by its own row: `ok` only when its books balance on every day (services/worker/src/pipeline/replay.ts).
   */
  async 'replay-balance'(query, limits) {
    const want = need(limits, 'GATE_REPLAY_MIN_SESSIONS');
    const [last] = await query("SELECT ok, note FROM job_runs WHERE step = 'replay' ORDER BY rowid DESC LIMIT 1");
    if (!last) return no('no replay has run yet');
    const sessions = /^report: reports\/replay\/replay-[0-9T-]+\.json; sessions: (\d+)(; |$)/.exec(last.note ?? '')?.[1];
    if (last.ok !== 1 || sessions === undefined) return no('the newest replay did not come to a good end, or its books do not balance');
    if (Number(sessions) < want) return no('the newest replay is shorter than the gate asks for');
    return last.note.includes('the report is not usable') ? no('the newest replay had prices for too little of the universe') : { problems: [], said: 'passed' };
  },
};

/** The dry runs and the paper trial are in production; everything else is proved in preview. */
const IN_PRODUCTION = ['dry-runs', 'trial-baseline', 'benchmark-basket', 'weekly-report', 'go-live-conditions', 'money-agrees'];
export const targetOf = check => (IN_PRODUCTION.includes(check) ? 'production' : 'preview');

/** The only way a statement leaves this file. One SELECT at a time: the token it goes with could write as well. */
export const reader = (cf, databaseId) => async sql => {
  if (typeof sql !== 'string' || !/^SELECT\s[^;]*$/.test(sql)) throw new Stop('a gate check only reads: one SELECT and nothing else');
  return (await cf.request('POST', `d1/database/${databaseId}/query`, { sql }))[0].results;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const check = CHECKS[process.argv[2]];
  if (!check) throw new Stop(`usage: gate_data.mjs ${Object.keys(CHECKS).join(' | ')}`);
  const cf = client(), { database } = namesFor(targetOf(process.argv[2]));
  const found = (await cf.list('d1/database')).find(d => d.name === database);
  if (!found) throw new Stop(`there is no database called ${database}. Run the provision workflow first.`);
  const { problems, said, counts = [] } = await check(reader(cf, found.uuid), limitsFromGate());
  for (const line of counts) console.log(line); // also when the gate still waits
  if (problems.length) throw new Stop(problems.join('\n'));
  console.log(`${process.argv[2]}: ${said}`);
});
