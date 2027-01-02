#!/usr/bin/env node
// Once the paper trial has begun: a pull request that changes what the trial measures carries the label `trial-change` (OPS-021).
//   node scripts/trial_change.mjs        in CI, on the merge of a pull request into its base (.github/workflows/ci.yml, the job `lint`)
// What counts is the product's own list, `settingsOf` in services/worker/src/run/trial-settings.ts, and what ADR-009 freezes beside it: the
// protocol, the conditions it sets and the code that measures them. Both are taken once at the base and once here.
// The label says that the Owner was asked. No script can say that they agreed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), FILE = 'config/trial.json';
export const LABEL = 'trial-change';
/** From a price and a grade to each go-live condition's figure (docs/55-evaluation-protocol.md section 4), weekly.ts first and what it works with. */
export const MEASURES = [...['weekly', 'score', 'line', 'grading', 'spend'].map(f => `services/worker/src/pipeline/${f}.ts`), ...['golive', 'scorecard', 'line', 'grading'].map(f => `packages/core/src/${f}.ts`)];
/** Single functions and constants the files above work with. Their own files change often for other reasons, so only these pieces count. */
export const PIECES = {
  'packages/core/src/rules.ts': ['tradingRules'], 'packages/core/src/newsstop.ts': ['NEWS_TOPICS'], 'packages/core/src/discover.ts': ['changeBps'], 'packages/core/src/days.ts': ['londonDate'], 'packages/core/src/right-pct.ts': ['rightPct'],
  'services/worker/src/pipeline/bars.ts': ['isWholeDay'], 'services/worker/src/pipeline/run.ts': ['sessionOf'],
  'services/worker/src/broker/state.ts': ['UNANSWERED'], 'services/worker/src/run/history.ts': ['utcDays'], 'services/worker/src/run/collect.ts': ['COMPARED'],
  'services/worker/src/storage/bars.ts': ['barsAsOf', 'finalAt', 'firstOpen'], 'services/worker/src/storage/splits.ts': ['splitsAsOf'], 'services/worker/src/storage/events.ts': ['listedEventsAsOf'],
  'services/worker/src/agents/outlets.ts': ['NEWS_NOT_USED'], 'services/worker/src/storage/raw.ts': ['busiestDays', 'callsBetween'], 'services/worker/src/providers/zones.ts': ['fromNewYork'], 'services/worker/src/providers/allowances.ts': ['ENGINE_ONLY'], 'services/worker/src/storage/members.ts': ['membersOfVersion'],
};
/** One piece of a file with all it uses of that same file, without remarks. Null when it is not there. */
export function pieceOf(text, name) {
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s+\/\/ .*$/gm, '');
  const DECLARED = /^(?:export )?(?:async )?(?:const|let|function\*?|class|interface|type|enum) (\w+)/;
  const blocks = plain.split(/^(?=(?:export )?(?:async )?(?:const|let|function\*?|class|interface|type|enum) )/m).map(t => ({ name: DECLARED.exec(t)?.[1], text: t.trim() })).filter(b => b.name);
  const taken = new Set(blocks.filter(b => b.name === name));
  for (const t of taken) for (const b of blocks) if (new RegExp(`\\b${b.name}\\b`).test(t.text)) taken.add(b);
  return taken.size ? blocks.filter(b => taken.has(b)).map(b => b.text).join('\n') : null;
}
const pieces = Object.entries(PIECES).flatMap(([file, names]) => names.map(name => ({ file, name, key: `${file}#${name}` })));

/** Frozen from the start on (ADR-009, docs/55-evaluation-protocol.md). In a settings file only the figures count, not what is said about them. */
const FROZEN = {
  'docs/55-evaluation-protocol.md': 'the evaluation protocol', 'gates/phase-9.yaml': 'the go-live conditions in gates/phase-9.yaml', 'config/go-live.json': 'the go-live conditions in config/go-live.json',
  'config/providers.json': 'which data sources are asked, or how often (config/providers.json)',
  ...Object.fromEntries(MEASURES.map(f => [f, `how the trial is measured (${f})`])),
};
/** What of a file counts: a settings file without its remarks, any other as it stands. */
export function whatCounts(file, text) {
  if (!/\.(json|yaml)$/.test(file)) return text;
  return JSON.stringify(JSON.parse(text.replace(/^\s*#.*$/gm, '')), (k, v) => (k.startsWith('_') ? undefined : v));
}
const WORDS = { config: 'a rule or limit in config/trading.json', rules: 'a rule in code (RULES)', prompt: 'the prompts', research_model: 'the research model', manager_model: "the manager's model", sources: 'which data sources are asked', names: 'the everyday names of companies in config/entities.json', started: `the start in ${FILE}`, ...FROZEN, ...Object.fromEntries(pieces.map(p => [p.key, `how the trial is measured (${p.name} in ${p.file})`])) };

/** Whether New York trades on that day, by the exchange's own list. */
function hasUsClose(day) {
  const { closed } = JSON.parse(fs.readFileSync(path.join(root, 'config/market-days.json'), 'utf8'));
  return new Date(day).getUTCDay() % 6 !== 0 && !Object.hasOwn(closed, day);
}
/**
 * The day in the file, or null. Anything else is an error: a slip in it must not switch the check off. The day has to have a US close: the line and its
 * buy and hold begin at the first one, and the Scorecard shows them only when that is the trial's own first day.
 */
export function startOf(text) {
  const { started } = JSON.parse(text);
  if (started !== null && !(typeof started === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(started) && !Number.isNaN(Date.parse(started)) && new Date(started).toISOString().startsWith(started))) throw new Error(`${FILE}: "started" is neither null nor a day`);
  if (started !== null && !hasUsClose(started)) throw new Error(`${FILE}: "started" is ${started}, a day on which New York is closed. The trial begins on a day with a US close`);
  return started;
}
/** What a commit's files say, from a checkout that has its packages. */
export async function settingsAt(dir) {
  const { settingsOf } = await import(pathToFileURL(path.join(dir, 'services/worker/src/run/trial-settings.ts')));
  const wrangler = JSON.parse(fs.readFileSync(path.join(dir, 'services/worker/wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  const read = f => { const at = path.join(dir, f); return fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : null; };
  const frozen = Object.keys(FROZEN).map(f => { const text = read(f); return [f, text === null ? null : whatCounts(f, text)]; });
  for (const { file, name, key } of pieces) frozen.push([key, pieceOf(read(file) ?? '', name)]);
  return { ...await settingsOf(wrangler.env.production.vars), ...Object.fromEntries(frozen), started: startOf(fs.readFileSync(path.join(dir, FILE), 'utf8')) };
}
/** What differs, in words. A part that only one of the two has differs too. */
export const changesBetween = (before, now) => [...new Set([...Object.keys(before), ...Object.keys(now)])].filter(k => before[k] !== now[k]).map(k => WORDS[k] ?? k);

/** Null when it may pass, or why not. */
export const verdict = (changes, labels) => changes.length && !labels.includes(LABEL)
  ? `the paper trial has begun, and this changes ${changes.join(', ')}. That needs the Owner's yes first. With it, set the label ${LABEL} and run this again` : null;

/** The labels as they are now, not as they were when the run was started: so a label that is set later counts when the job is run again. */
export async function labelsOf(env, fetcher = fetch) {
  const { number } = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).pull_request;
  const res = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/issues/${number}/labels?per_page=100`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pentad-ci' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return (await res.json()).map(l => l.name);
}

/** The start as the base has it, so that a pull request can't take it out and pass. A base from before the file has none. */
function startAt(base, cwd = root) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  return git('ls-tree', '--name-only', base, FILE).trim() ? startOf(git('show', `${base}:${FILE}`)) : null;
}

export async function main(env = process.env, { base = 'HEAD^1', cwd = root, labels = () => labelsOf(env), install = at => execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts'], { cwd: at, stdio: 'ignore' }) } = {}) {
  if (startAt(base, cwd) === null) return 'the paper trial has not begun, so nothing has to be labelled';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-')), at = path.join(dir, 'base');
  try {
    execFileSync('git', ['worktree', 'add', '--detach', at, base], { cwd, stdio: 'ignore' });
    install(at);
    const changes = changesBetween(await settingsAt(at), await settingsAt(cwd)), why = verdict(changes, changes.length ? await labels() : []);
    if (why) throw new Error(why);
    return changes.length ? `labelled ${LABEL}: ${changes.join(', ')}` : 'nothing the paper trial measures is changed';
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', at], { cwd, stdio: 'ignore' });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(await main()); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
