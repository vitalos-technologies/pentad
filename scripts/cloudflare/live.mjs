#!/usr/bin/env node
// Is the version that is live the one we deployed? Cloudflare cannot be asked which one is ours, so what makes a new version
// writes the SHA-256 of its id down on GitHub: as the name of an artifact of that very run (.github/workflows: ci, provision, rollback).
//   node scripts/cloudflare/live.mjs look                         every hour: asks for both environments, waits while one of the three runs
//   node scripts/cloudflare/live.mjs before                       before provision: which are ours now, for the step below
//   node scripts/cloudflare/live.mjs record [preview] [production]  after provision: writes down what is live, only where it was ours before
//   node scripts/cloudflare/live.mjs fresh                        in the nightly ci run: the last look is not older than six hours
// This log is public and Cloudflare's answers hold an email address: only fixed sentences are printed, never an id, a hash or a name.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stop, TARGETS, client, namesFor, readConfig, run } from './lib.mjs';

/** What makes a new version live. A record counts only from a run of these, on main, started by a merge or by hand. */
export const MAKERS = ['ci.yml', 'provision.yml', 'rollback.yml'];
export const LOOK = 'live-version.yml';

export const hashOf = id => createHash('sha256').update(id).digest('hex');
/** For the workflow: its next step makes an artifact of this name. Nothing is printed. */
export function writeDown(target, id, file = process.env.GITHUB_OUTPUT) { if (file) fs.appendFileSync(file, `live-${target}=live-${target}-${hashOf(id)}\n`); }

/** The version that all traffic goes to, by its id. Null when there is none, or more than one at once. */
export async function liveVersion(cf, worker) {
  const { deployments } = await cf.request('GET', `workers/scripts/${worker}/deployments`); // the newest first
  const versions = deployments[0]?.versions ?? [];
  return versions.length === 1 && versions[0].percentage === 100 && versions[0].version_id ? versions[0].version_id : null;
}

/** GitHub's Actions of this repository. A refusal is an error, never an empty list. */
export const github = (env = process.env, fetcher = fetch) => async p => {
  const res = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/${p}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pentad-ci' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
};

/** Whether what this run says can be trusted: anybody's pull request can run a workflow and leave an artifact of any name. */
export const ours = (r, repository) => MAKERS.some(f => r.path === `.github/workflows/${f}`) && ['push', 'workflow_dispatch'].includes(r.event) && r.head_branch === 'main' && r.repository?.full_name === repository && r.head_repository?.full_name === repository;

/** The newest hash that was written down for each environment, or null. GitHub keeps them for ninety days. */
export async function records(gh, repository) {
  const found = Object.fromEntries(TARGETS.map(t => [t, null]));
  for (let page = 1; page <= 20; page++) {
    const { artifacts } = await gh(`artifacts?per_page=100&page=${page}`); // the newest first
    for (const a of [...artifacts].sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at))) {
      const [, target, hash] = /^live-(preview|production)-([0-9a-f]{64})$/.exec(a.name) ?? [];
      if (target && !found[target] && !a.expired && ours(await gh(`runs/${a.workflow_run.id}`), repository)) found[target] = hash;
    }
    if (artifacts.length < 100 || TARGETS.every(t => found[t])) break;
  }
  return found;
}

/** The settings that belong to no version, each with whether it is as wrangler.jsonc has it. */
const SETTINGS = [
  ['nobody else reads its log', 'settings', s => !(s.tail_consumers ?? []).length && s.logpush !== true],
  ['its addresses', 'subdomain', (s, env) => s.enabled === (env.workers_dev !== false) && s.previews_enabled === false],
  ['its timers', 'schedules', (s, env, config) => JSON.stringify(s.schedules.map(x => x.cron).sort()) === JSON.stringify([...(env.triggers ?? config.triggers).crons].sort())],
];

/** One look: for each environment `ours`, `not ours`, `no record` or `could not be read`, and what was said about its settings. */
export async function look({ cf, gh, repository, config = readConfig() }) {
  const known = await records(gh, repository).catch(() => null), said = [];
  let foreign = false, bad = false;
  for (const target of TARGETS) {
    const { worker } = namesFor(target, config);
    const id = await liveVersion(cf, worker).catch(() => undefined);
    const is = id === undefined || !known ? 'could not be read' : !known[target] ? 'has no record on GitHub, or the last one is older than 90 days' : id && hashOf(id) === known[target] ? 'is ours' : 'is not the one we deployed';
    if (is !== 'is ours') bad = true;
    if (is === 'is not the one we deployed') foreign = true;
    said.push(`${target}: the live version ${is}`);
    for (const [what, at, good] of SETTINGS) {
      const well = await cf.request('GET', `workers/scripts/${worker}/${at}`).then(s => good(s, config.env[target], config), () => null);
      if (well === false) foreign = bad = true;
      said.push(`${target}: ${what}: ${well === null ? 'not looked at, the token may not read it' : well ? 'as in the repository' : 'not as in the repository'}`);
    }
  }
  return { said, foreign, bad };
}

/** Whether one of the three is on its way on main, so that a new version may be live before it is written down. */
export const busy = async gh => (await Promise.all(['queued', 'in_progress', 'waiting', 'pending'].map(s => gh(`runs?branch=main&status=${s}&per_page=100`)))).some(({ workflow_runs: runs }) => runs.some(r => MAKERS.some(f => r.path === `.github/workflows/${f}`)));

/** Looks, and when something is wrong waits for a deploy on its way, at most forty minutes, and then looks once more after five. */
export async function lookTwice(ask, isBusy, pause = minutes => new Promise(done => setTimeout(done, minutes * 60_000))) {
  let seen = await ask();
  for (let waited = 0; seen.bad && waited < 40 && await isBusy(); waited++) { await pause(1); seen = await ask(); }
  if (seen.bad) { await pause(5); seen = await ask(); }
  return seen;
}

const OLD_MS = 6 * 3_600_000;
/** Why the hourly look cannot be relied on, or null: GitHub starts a timer late, or stops it for good after sixty quiet days. */
export const stale = (runs, now) => (runs.some(r => now - Date.parse(r.updated_at) <= OLD_MS) ? null : 'the look at the live version has not finished in the last six hours: Actions, live version, Run workflow');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const [what, ...targets] = process.argv.slice(2), gh = github(), repository = process.env.GITHUB_REPOSITORY;
  if (what === 'look') {
    const cf = client(), { said, foreign, bad } = await lookTwice(() => look({ cf, gh, repository }), () => busy(gh));
    for (const line of said) console.log(line);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `foreign=${foreign}\n`);
    if (bad) throw new Stop('What to do: docs/80-runbook.md, "The live version is not ours"');
  } else if (what === 'before') {
    const cf = client(), known = await records(gh, repository);
    const well = [];
    for (const t of TARGETS) { const id = await liveVersion(cf, namesFor(t).worker); if (id && known[t] === hashOf(id)) well.push(t); else console.log(`::warning::${t}: the live version is not one that is on record, so what this makes of it is not put on record either. The next deploy is.`); }
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `ours=${well.join(' ')}\n`);
  } else if (what === 'record') {
    const cf = client();
    for (const t of targets.filter(x => TARGETS.includes(x))) { const id = await liveVersion(cf, namesFor(t).worker); if (id) writeDown(t, id); console.log(`${t}: ${id ? 'the live version is on record' : 'more than one version is live, so none is put on record'}`); }
  } else if (what === 'fresh') {
    const why = stale((await gh(`workflows/${LOOK}/runs?branch=main&status=completed&per_page=5`)).workflow_runs, Date.now());
    if (why) throw new Stop(why);
    console.log('the live version was looked at in the last six hours');
  } else throw new Stop('usage: live.mjs look | before | record [preview] [production] | fresh');
});
