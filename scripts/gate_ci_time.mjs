#!/usr/bin/env node
// OPS-042: the CI run is inside its time budget, measured by GitHub's own clock from the first job's start to the last
// job's end (time spent waiting for a runner is not ours to fix).
//   node scripts/gate_ci_time.mjs              the latest finished CI run of this commit, deploy included; never the night's, which
//                                              holds nobody up and plays the whole dress rehearsal
//   node scripts/gate_ci_time.mjs --this-run   inside CI: the jobs of this run that have finished
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NIGHT } from './cloudflare/live.mjs';
import { PROVED, isProved } from './lanes.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The jobs an attempt ran itself. GitHub lists those it did not run again as its own as well, with their old times. */
export const ownJobs = (jobs, attemptStarted) => jobs.filter(j => Date.parse(j.started_at) >= Date.parse(attemptStarted));

/** Each attempt is measured by itself, and the longest counts: running the last job again does not make a slow run fast. */
export const longestAttempt = jobs => {
  const done = jobs.filter(j => j.status === 'completed' && j.conclusion !== 'skipped');
  return Math.max(...[...new Set(done.map(j => j.run_attempt))].map(n => wallSeconds(done.filter(j => j.run_attempt === n))), done.length ? 0 : wallSeconds([]));
};

/** Seconds from the first start to the last end of the finished jobs. Skipped jobs took no time. */
export function wallSeconds(jobs) {
  const ran = jobs.filter(j => j.status === 'completed' && j.conclusion !== 'skipped');
  if (!ran.length) throw new Error('no finished job to measure');
  return (Math.max(...ran.map(j => Date.parse(j.completed_at))) - Math.min(...ran.map(j => Date.parse(j.started_at)))) / 1000;
}

/** The two halves of a run told apart, in seconds: the checks, up to gate-result, and what comes after. Only told: the budget is for the whole. */
export function halves(jobs) {
  const last = jobs.filter(j => j.run_attempt === Math.max(...jobs.map(x => x.run_attempt)) && j.status === 'completed' && j.conclusion !== 'skipped');
  const after = last.filter(j => j.name === 'deploy'), checks = last.filter(j => !after.includes(j) && j.name !== PROVED && !j.name.startsWith("the app's files"));
  const steps = after.filter(j => j.name === 'deploy').flatMap(j => j.steps ?? []).filter(s => /^(Preview|Production)/.test(s.name) && s.conclusion !== 'skipped' && s.completed_at);
  return {
    checks: checks.length ? wallSeconds(checks) : null, deploy: after.length ? wallSeconds(after) : null,
    steps: steps.map(s => [s.name.split(',')[0], (Date.parse(s.completed_at) - Date.parse(s.started_at)) / 1000]),
  };
}

/** The newest run that somebody waited for, or none. The night's is started by GitHub's timer, or by `hourly` under a name of its own. */
export const measured = runs => runs.find(r => r.event !== 'schedule' && r.display_title !== NIGHT);

const main = async () => {
  const limit = Number(process.env.GATE_CI_MAX_SECONDS || 300);
  const repo = execFileSync('bash', [path.join(here, 'repo_name.sh')], { encoding: 'utf8' }).trim();
  const api = async p => {
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (!token) return JSON.parse(execFileSync('gh', ['api', `repos/${repo}/${p}`], { encoding: 'utf8' }));
    const res = await fetch(`https://api.github.com/repos/${repo}/${p}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'pentad-ci' } });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${p}`);
    return res.json();
  };
  let id = process.env.GITHUB_RUN_ID, merged = false;
  if (!process.argv.includes('--this-run')) {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const { workflow_runs: runs } = await api(`actions/workflows/ci.yml/runs?head_sha=${sha}&status=success&per_page=100`), run = measured(runs);
    if (!run) { console.error('no green CI run for this commit yet'); process.exit(1); }
    id = run.id; merged = run.event === 'push';
  }
  // The list of a run holds its newest attempt alone.
  const { run_attempt: last } = await api(`actions/runs/${id}`);
  const jobs = (await Promise.all(Array.from({ length: last }, async (_, k) => {
    const attempt = `actions/runs/${id}/attempts/${k + 1}`;
    const [{ run_started_at: started }, { jobs: listed }] = await Promise.all([api(attempt), api(`${attempt}/jobs?per_page=100`)]);
    return ownJobs(listed, started);
  }))).flat();
  if (merged && !isProved(jobs)) { console.error('that run was overtaken by a newer commit, so its time says nothing'); process.exit(1); }
  const took = longestAttempt(jobs);
  for (const j of jobs) if (j.completed_at && j.conclusion !== 'skipped') console.log(`${String((Date.parse(j.completed_at) - Date.parse(j.started_at)) / 1000).padStart(5)} s  ${j.name}${last > 1 ? `, attempt ${j.run_attempt}` : ''}`);
  const { checks, deploy, steps } = halves(jobs);
  if (deploy !== null) console.log(`${checks === null ? '' : `the checks took ${checks} s; `}deploying took ${deploy} s${steps.map(([name, s]) => `, ${name} ${s} s of it`).join('')}`);
  console.log(`${took} s from first start to last end; the budget is ${limit} s`);
  process.exit(took <= limit ? 0 : 1);
};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
