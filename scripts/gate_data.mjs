#!/usr/bin/env node
// Gate checks of Phases 1, 2 and 4 that are about data: what a live run left in the database of `preview`,
// and for the dry runs in that of `production`, the only one whose Worker may read real data with the agents (env.ts).
//   node scripts/gate_data.mjs universe | history | collect | technicals | discover | replay-balance | dry-runs     (through `make gate PHASE=n`, where the secrets are)
// Counts and names of public companies only are printed: this log is public (ADR-013). Of the replay nothing is printed but whether
// it passed and which of the fixed sentences below says why not.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNREADABLE, breaches, tooMany } from './breaches.mjs';
import { Stop, client, namesFor, run } from './cloudflare/lib.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const OPEN = 'valid_to IS NULL';
const few = names => (names.length > 10 ? `${names.slice(0, 10).join(', ')} and ${names.length - 10} more` : names.join(', '));
const need = (limits, name) => { const v = Number(limits[name]); if (limits[name] === undefined || !Number.isFinite(v)) throw new Stop(`${name} is not set: run it through make gate`); return v; };

/** Read by their full names, so that the pack check can see that each threshold is used (gates/rules.mjs). */
const limitsFromGate = () => ({
  GATE_UNIVERSE_US: process.env.GATE_UNIVERSE_US, GATE_UNIVERSE_GLOBAL: process.env.GATE_UNIVERSE_GLOBAL, GATE_UNIVERSE_CRYPTO: process.env.GATE_UNIVERSE_CRYPTO,
  GATE_HISTORY_COVERAGE_MIN_PCT: process.env.GATE_HISTORY_COVERAGE_MIN_PCT, GATE_DROPPED_CALLS_MAX: process.env.GATE_DROPPED_CALLS_MAX,
  GATE_TECHNICALS_COVERAGE_MIN_PCT: process.env.GATE_TECHNICALS_COVERAGE_MIN_PCT, GATE_CLEAN_DRY_RUNS: process.env.GATE_CLEAN_DRY_RUNS, GATE_RULE_BREACHES_MAX: process.env.GATE_RULE_BREACHES_MAX,
  GATE_REPLAY_MIN_SESSIONS: process.env.GATE_REPLAY_MIN_SESSIONS,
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
    const allowed = json('config/providers.json');
    const day = await query('SELECT provider, substr(fetched_at, 1, 10) AS at, COUNT(*) AS n FROM raw_fetches GROUP BY 1, 2');
    const minute = await query('SELECT provider, substr(fetched_at, 1, 16) AS at, COUNT(*) AS n FROM raw_fetches GROUP BY 1, 2');
    for (const [rows, key, what] of [[day, 'per_day', 'day'], [minute, 'provider_per_minute', 'minute']]) for (const { provider, at, n } of rows) {
      const limit = allowed[provider]?.[key];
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
   * The dry run in agents-live.yml ends before anything is published, so it is none of them.
   */
  async 'dry-runs'(query, limits, now = Date.now()) {
    const want = need(limits, 'GATE_CLEAN_DRY_RUNS'), max = need(limits, 'GATE_RULE_BREACHES_MAX');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', dateStyle: 'short' }).format(now), back = n => new Date(Date.parse(today) - n * 86_400_000).toISOString().slice(0, 10);
    const stored = new Map((await query(`SELECT r.id, r.london_date AS day, (SELECT status FROM run_events e WHERE e.run_id = r.id ORDER BY e.rowid DESC LIMIT 1) AS status, (SELECT p.note FROM publications p WHERE p.id = r.id) AS note
      FROM runs r WHERE r.kind = 'daily' AND r.id LIKE 'daily-%' ORDER BY r.london_date DESC LIMIT ${want + 1}`)).map(r => [r.day, r]));
    const isOver = r => r !== undefined && !['running', 'scheduled', null].includes(r.status), from = isOver(stored.get(today)) ? 0 : 1;
    const due = Array.from({ length: want }, (_, k) => back(from + k));
    const short = r => (r === undefined ? 'did not begin' : !['complete', 'degraded'].includes(r.status) ? 'did not finish' : r.note === null ? 'published nothing' : r.note.includes('no answer from the manager') ? 'had no answer from the manager' : r.note.includes('could not be read') ? 'could not read the account whole' : null);
    const end = due.findIndex(day => short(stored.get(day)) !== null), clean = (end < 0 ? due : due.slice(0, end)).map(day => stored.get(day)), problems = [];
    const made = clean.length ? await query(`SELECT p.run_id AS run, p.symbol, p.side, p.qty, p.limit_price, p.stop_price, p.reference_price, p.initial_status AS status, (SELECT c.eligible FROM candidates c WHERE c.run_id = p.run_id AND c.symbol = p.symbol) AS eligible, v.checks_json AS checks, v.limits_json AS limits, v.portfolio_json AS portfolio
      FROM proposals p LEFT JOIN risk_reviews v ON v.proposal_id = p.id AND v.stage = 'proposed' WHERE p.run_id IN (${clean.map(r => `'${r.id.replaceAll("'", "''")}'`).join(', ')})`) : [];
    const byEvening = clean.map(r => made.filter(p => p.run === r.id)), tried = byEvening.filter(all => all.length).length;
    const rules = json('config/trading.json'), found = [...made.flatMap(p => breaches(p, rules)), ...byEvening.flatMap(all => tooMany(all, rules))];
    if (found.length > max || found.includes(UNREADABLE)) problems.push(...new Set(found));
    if (end >= 0) problems.push(`waiting: ${clean.length} of ${want} evenings in a row have published; the evening of ${due[end]} ${short(stored.get(due[end]))}`);
    else if (tried === 0) problems.push(`waiting: none of the ${want} evenings proposed anything, so no rule was tried`);
    return { problems, said: `${clean.length} evenings in a row have published; ${tried} of them proposed something, ${made.length} proposals in all, and none breaks a rule` };
  },

  /** That there is something to answer from: names of each group with two recent closes, which a move needs, and sectors. How it answers is tested in code. */
  async discover(query) {
    const rows = await query(`SELECT m.grp, m.sector, (SELECT COUNT(DISTINCT b.session_date) FROM bars_daily b WHERE b.symbol = m.symbol AND b.session_date >= (SELECT date(MAX(session_date), '-10 days') FROM bars_daily)) AS days FROM universe_members m WHERE m.${OPEN}`);
    const priced = rows.filter(r => r.days >= 2), problems = [];
    for (const grp of ['us', 'global', 'crypto']) if (!priced.some(r => r.grp === grp)) problems.push(`no name of ${grp} has two recent closes`);
    if (!priced.some(r => r.grp !== 'crypto' && r.sector)) problems.push('no sector has a name with two recent closes');
    return { problems, said: `${priced.length} of ${rows.length} names have a recent move` };
  },

  /**
   * The newest replay, by its own row: `ok` only when its books balance on every day (services/worker/src/pipeline/replay.ts). The
   * report itself is in R2, which this token cannot open and is not meant to.
   */
  async 'replay-balance'(query, limits) {
    const want = need(limits, 'GATE_REPLAY_MIN_SESSIONS'), no = why => ({ problems: [why], said: '' });
    const [last] = await query("SELECT ok, note FROM job_runs WHERE step = 'replay' ORDER BY rowid DESC LIMIT 1");
    if (!last) return no('no replay has run yet');
    const sessions = /^report: reports\/replay\/replay-[0-9T-]+\.json; sessions: (\d+)(; |$)/.exec(last.note ?? '')?.[1];
    if (last.ok !== 1 || sessions === undefined) return no('the newest replay did not come to a good end, or its books do not balance');
    if (Number(sessions) < want) return no('the newest replay is shorter than the gate asks for');
    return last.note.includes('the report is not usable') ? no('the newest replay had prices for too little of the universe') : { problems: [], said: 'passed' };
  },
};

/** The only way a statement leaves this file. One SELECT at a time: the token it goes with could write as well. */
export const reader = (cf, databaseId) => async sql => {
  if (typeof sql !== 'string' || !/^SELECT\s[^;]*$/.test(sql)) throw new Stop('a gate check only reads: one SELECT and nothing else');
  return (await cf.request('POST', `d1/database/${databaseId}/query`, { sql }))[0].results;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const check = CHECKS[process.argv[2]];
  if (!check) throw new Stop(`usage: gate_data.mjs ${Object.keys(CHECKS).join(' | ')}`);
  const cf = client(), where = process.argv[2] === 'dry-runs' ? 'production' : 'preview', { database } = namesFor(where);
  const found = (await cf.list('d1/database')).find(d => d.name === database);
  if (!found) throw new Stop(`there is no database called ${database}. Run the provision workflow first.`);
  const { problems, said } = await check(reader(cf, found.uuid), limitsFromGate());
  if (problems.length) throw new Stop(problems.join('\n'));
  console.log(`${process.argv[2]}: ${said}`);
});
