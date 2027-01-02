#!/usr/bin/env node
// Which checks a change needs (FND-002). Fast changes run few; a database change runs everything before it merges.
//   node scripts/lanes.mjs        in CI: reads the event, prints the choice, writes `jobs`, `browser_parts`, `deploy` and `overtaken` for the workflow
// Every changed path counts, and a renamed file counts under both names. A path no rule knows needs everything.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Every job a run can have. `quick` is always needed. */
export const JOBS = ['quick', 'lint', 'worker', 'web', 'browser'];
/** The parts that the browser tests are cut into, a machine for each: four, and six where the Worker tests leave their two machines free. A run never asks for more than ten (OPS-042). */
export const browserParts = jobs => { const n = jobs.includes('worker') ? 4 : 6; return Array.from({ length: n }, (_, k) => `${k + 1}/${n}`); };

// First match wins. `before`: needed before the merge. `after`: needed as well on the default branch.
const RULES = [
  // The app is built from these, so they are not only references.
  [/^design\/(tokens\.json|tokens\.css|reference\/(icons|fonts)\/)/, { before: ['lint', 'web'], after: ['browser'] }],
  // What the design check measures and measures with. The browser tests read them too, so those run before the merge.
  [/^design\/(mockups\/measurements\/|reference\/(src\/|screens\/|styles\.css$|build\.mjs$))/, { before: ['browser'], after: [] }],
  // Frozen during the paper trial, and the job `lint` holds it (scripts/trial_change.mjs).
  [/^docs\/55-evaluation-protocol\.md$/, { before: ['lint'], after: [] }],
  [/^(docs|design|\.pulse)\//, { before: [], after: [] }],
  [/^[^/]+\.md$/, { before: [], after: [] }],
  // What only the browser job runs: changed, it has to have run before the merge.
  [/^apps\/web\/test\/((app|new-screens)\.browser\.mjs|browser(-kit)?\.mjs|pictures\.mjs|screens\.ts)$/, { before: ['lint', 'web', 'browser'], after: [] }],
  [/^(scripts\/(design_check|design_verdict|first_load|gate_app_tests|gate_design|serve_app)\.mjs|gates\/(repo\.mjs|phase-6\.yaml)|Makefile)$/, { before: ['lint', 'worker', 'web', 'browser'], after: [] }],
  [/^apps\/web\//, { before: ['lint', 'web'], after: ['browser'] }],
  [/^(services\/worker|config)\//, { before: ['lint', 'worker'], after: ['browser'] }],
  [/^packages\/core\//, { before: ['lint', 'worker', 'web'], after: ['browser'] }],
  [/^packages\/db\//, { before: ['lint', 'worker', 'web', 'browser'], after: [] }],
];
const UNKNOWN = { before: ['lint', 'worker', 'web'], after: ['browser'] };

/** The jobs these paths need, in JOBS order. On the default branch a job from before the merge is needed again, because
 *  two changes that each passed alone may not pass together. */
export function jobsFor(files, merged) {
  const need = new Set(['quick']);
  for (const f of files) {
    const { before, after } = RULES.find(([re]) => re.test(f))?.[1] ?? UNKNOWN;
    for (const j of merged ? [...before, ...after] : before) need.add(j);
  }
  return JOBS.filter(j => need.has(j));
}

const WORDS = { off: [], preview: ['preview'], on: ['preview', 'production'] };
/** Where anything may deploy, after a merge or by hand. `off` until the Owner says yes to the first one, and then a merge ends
 *  green with a notice: a red that is always there hides a real one. `preview` stops before production, so that somebody can look
 *  first. Anything but the three words is an error. */
export function deployExpected(text) {
  const word = text.trim();
  if (!Object.hasOwn(WORDS, word)) throw new Error('.github/deploy-expected must say off, preview or on');
  return WORDS[word];
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
/** Old and new names both: without rename detection a rename is a removal and an addition. */
export const changed = (from, to, run = git) => run('diff', '--name-only', '--no-renames', '-z', from, to).split('\0').filter(Boolean);

/** The job in ci.yml that runs only when all a commit needed was tested and, where it had to be, deployed. */
export const PROVED = 'proved: tested, and deployed where it had to be';
export const isProved = jobs => jobs.some(j => j.name === PROVED && j.conclusion === 'success');

/** The newest commit of this branch that was proved. What came after it has not been, so a run looks back to there and not
 *  only to the last push: a small green change cannot cover for a red one before it. Green alone is not enough: a run that
 *  was overtaken is green as well, and has tested or deployed too little. With none among the last twenty, everything runs. */
export async function lastGreen(env, fetcher = fetch) {
  const q = new URLSearchParams({ branch: env.GITHUB_REF_NAME, event: 'push', status: 'success', per_page: '20' });
  const ask = async p => {
    const res = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/${p}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pentad-ci' } });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  };
  for (const { id, head_sha: sha } of (await ask(`workflows/ci.yml/runs?${q}`)).workflow_runs) if (isProved((await ask(`runs/${id}/jobs?per_page=100`)).jobs)) return sha;
  return undefined;
}

/** Whether main has a newer commit than the one this run is for. Without an answer it has not: then everything runs, as ever. */
export function movedOn(env, run = git) {
  try {
    const newest = run('ls-remote', 'origin', `refs/heads/${env.GITHUB_REF_NAME}`).split('\t')[0];
    return /^[0-9a-f]{40}$/.test(newest) && newest !== env.GITHUB_SHA;
  } catch { return false; }
}

/** What this event needs. `green` finds the last proved commit, `diff` lists the paths between two commits, and `line` is
 *  the text of .github/deploy-expected. `overtaken`: main has moved on, and the run for its newest commit tests all this one
 *  would, because it looks back to the same proved commit. `asked`: what a run by hand was told to deploy; anything but the two places is nothing. */
export async function choose(event, { green, diff, line, overtaken = false, asked = '' }) {
  if (event === 'push' && overtaken) return { jobs: ['quick'], deploy: false, production: false, held: false, overtaken: true };

  let jobs = JOBS, deploy = event === 'workflow_dispatch' && ['preview', 'production'].includes(asked);
  if (event === 'pull_request') {
    // CI checks out the merge of the pull request into its base, so its first parent is the base.
    jobs = jobsFor(diff('HEAD^1', 'HEAD'), false);
  } else if (event === 'push') {
    deploy = true;
    const from = await green();
    let files = null;
    try { if (from) files = diff(from, 'HEAD'); } catch { /* that commit is not here: run everything */ }
    if (files) { jobs = jobsFor(files, true); deploy = jobs.length > 1; }
  }
  const targets = deployExpected(line), held = deploy && !targets.length;
  return { jobs, deploy: deploy && !held, production: deploy && targets.includes('production'), held, overtaken: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { env } = process;
  const { jobs, deploy, production, held, overtaken } = await choose(env.GITHUB_EVENT_NAME, { green: () => lastGreen(env), diff: changed, line: fs.readFileSync('.github/deploy-expected', 'utf8'), asked: env.ASKED, overtaken: env.GITHUB_EVENT_NAME === 'push' && movedOn(env) });
  if (overtaken) console.log('::notice title=Overtaken::Main has moved on: the run for its newest commit tests and deploys this one too.');
  if (held) console.log('::notice title=Not deployed::Not deployed: waiting for the Owner (.github/deploy-expected says off). The health and access gates still fail.');
  console.log(`needed: ${jobs.join(', ')}${deploy ? `; then a deploy to preview${production ? ' and production' : ' alone'}` : ''}`);
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `jobs=${JSON.stringify(jobs)}\nbrowser_parts=${JSON.stringify(browserParts(jobs))}\ndeploy=${deploy}\nproduction=${production}\novertaken=${overtaken}\n`);
}
