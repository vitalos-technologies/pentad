#!/usr/bin/env node
// Which checks a change needs (FND-002). Fast changes run few; a database change runs everything before it merges.
//   node scripts/lanes.mjs        in CI: reads the event, prints the choice, writes `jobs` and `deploy` for the workflow
// Every changed path counts, and a renamed file counts under both names. A path no rule knows needs everything.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Every job a run can have. `quick` is always needed. */
export const JOBS = ['quick', 'lint', 'worker', 'web', 'browser'];

// First match wins. `before`: needed before the merge. `after`: needed as well on the default branch.
const RULES = [
  // The app is built from these, so they are not only references.
  [/^design\/(tokens\.json|tokens\.css|reference\/(icons|fonts)\/)/, { before: ['lint', 'web'], after: ['browser'] }],
  // What the design check measures and measures with. Only the browser job reads these, so it runs before the merge.
  [/^design\/(mockups\/measurements\/|reference\/(src\/|screens\/|styles\.css$|build\.mjs$))/, { before: ['browser'], after: [] }],
  [/^(docs|design|\.pulse)\//, { before: [], after: [] }],
  [/^[^/]+\.md$/, { before: [], after: [] }],
  // What only the browser job runs: changed, it has to have run before the merge.
  [/^apps\/web\/test\/(app\.browser\.mjs|pictures\.mjs|screens\.ts)$/, { before: ['lint', 'web', 'browser'], after: [] }],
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

/** The newest commit of this branch whose whole run was green. What came after it has never been proved, so a run looks
 *  back to there and not only to the last push: a small green change cannot cover for a red one before it. */
export async function lastGreen(env, fetcher = fetch) {
  const q = new URLSearchParams({ branch: env.GITHUB_REF_NAME, event: 'push', status: 'success', per_page: '1' });
  const res = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?${q}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pentad-ci' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return (await res.json()).workflow_runs[0]?.head_sha;
}

/** What this event needs. `green` finds the last proved commit, `diff` lists the paths between two commits, and `line` is
 *  the text of .github/deploy-expected. */
export async function choose(event, { green, diff, line }) {
  let jobs = JOBS, deploy = event === 'workflow_dispatch';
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
  return { jobs, deploy: deploy && !held, production: deploy && targets.includes('production'), held };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { env } = process;
  const { jobs, deploy, production, held } = await choose(env.GITHUB_EVENT_NAME, { green: () => lastGreen(env), diff: changed, line: fs.readFileSync('.github/deploy-expected', 'utf8') });
  if (held) console.log('::notice title=Not deployed::Not deployed: waiting for the Owner (.github/deploy-expected says off). The health and access gates still fail.');
  console.log(`needed: ${jobs.join(', ')}${deploy ? `; then a deploy to preview${production ? ' and production' : ' alone'}` : ''}`);
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `jobs=${JSON.stringify(jobs)}\ndeploy=${deploy}\nproduction=${production}\n`);
}
