#!/usr/bin/env node
// Is the version that is live the one we deployed? Cloudflare cannot be asked which one is ours, so what makes a new version
// writes the SHA-256 of its id down on GitHub: as the name of an artifact of that very run (.github/workflows: ci, provision, copy-keys, rollback).
//   node scripts/cloudflare/live.mjs look                         every hour: asks for both environments what is live and what was since the last good look, waits while one of the three runs
//   node scripts/cloudflare/live.mjs before                       before provision: which are ours now, which are not, and which were ever on record
//   node scripts/cloudflare/live.mjs record [preview=<code>] ...  after provision: writes down what is live, only where it was ours and has the same code
//   node scripts/cloudflare/live.mjs fresh                        in the nightly ci run: a look ended well in the last six hours
// This log is public and Cloudflare's answers hold an email address: only fixed sentences are printed, never an id, a hash or a name.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nothingBeside } from './beside.mjs';
import { Stop, TARGETS, client, namesFor, readConfig, run } from './lib.mjs';

/** What makes a new version live. A record counts only from a run of these, on main, started by a merge or by hand. */
export const MAKERS = ['ci.yml', 'provision.yml', 'copy-keys.yml', 'rollback.yml'];
export const LOOK = 'live-version.yml';

export const hashOf = id => createHash('sha256').update(id).digest('hex');
/** For the workflow: its next step makes an artifact of this name. Nothing is printed. */
export function writeDown(target, id, file = process.env.GITHUB_OUTPUT) { if (file) fs.appendFileSync(file, `live-${target}=live-${target}-${hashOf(id)}\n`); }

/** The same for versions that a deploy made beside the one it ended with: Cloudflare took the code and refused the rest, and the next try made another. Three hashes at most fit in a name. */
export function writeDownMade(target, ids, file = process.env.GITHUB_OUTPUT) { if (file && ids.length) fs.appendFileSync(file, `made-${target}=made-${target}-${ids.slice(0, 3).map(hashOf).join('.')}\n`); }

/** The version that all traffic goes to, by its id. Null when there is none, or more than one at once; NONE when there is no such Worker. */
export const NONE = Symbol('no Worker');
export async function liveVersion(cf, worker) {
  const answer = await cf.request('GET', `workers/scripts/${worker}/deployments`).catch(e => { if (e.status === 404) return null; throw e; }); // the newest first
  if (!answer) return NONE;
  const versions = answer.deployments[0]?.versions ?? [];
  return versions.length === 1 && versions[0].percentage === 100 && versions[0].version_id ? versions[0].version_id : null;
}
/** Every deployment since a moment, the newest first, or null when Cloudflare's list does not reach back that far. One older than that has to be seen: a list that merely ends proves nothing. */
export async function since(cf, worker, moment) {
  const found = new Map();
  for (let page = 1; page <= 20; page++) {
    const before = found.size, { deployments } = await cf.request('GET', `workers/scripts/${worker}/deployments?page=${page}&per_page=100`);
    for (const d of deployments) {
      if (!(Date.parse(d.created_on) >= moment)) return Number.isNaN(Date.parse(d.created_on)) ? null : [...found.values()];
      found.set(d.id, d);
    }
    if (found.size === before) return null;
  }
  return null;
}
/** Cloudflare's mark of a version's code, hashed. A new secret does not change it, and other code does. Null when it cannot be told. */
export async function codeOf(cf, worker, id) {
  const { resources } = await cf.request('GET', `workers/scripts/${worker}/versions/${id}`);
  return resources?.script?.etag ? hashOf(resources.script.etag) : null;
}

/** GitHub's Actions of this repository. A refusal is an error, never an empty list. */
export const github = (env = process.env, fetcher = fetch, part = 'actions') => async p => {
  const res = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/${part}/${p}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pentad-ci' }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
};

/** Whether what this run says can be trusted: anybody's pull request can run a workflow and leave an artifact of any name. */
const isHere = (r, repository, files, events) => files.some(f => r.path === `.github/workflows/${f}`) && events.includes(r.event) && r.head_branch === 'main' && r.repository?.full_name === repository && r.head_repository?.full_name === repository;
/** The night's run of ci, when `hourly` started it. It deploys nothing and writes nothing down, so nobody waits for it, the alarm least of all. */
export const NIGHT = 'ci, the night';
const isNight = r => r.event === 'workflow_dispatch' && r.display_title === NIGHT;
export const ours = (r, repository) => isHere(r, repository, MAKERS, ['push', 'workflow_dispatch']) && !isNight(r);
/** What starts a workflow that runs from main alone. A pull request is none of these, also one from a fork whose branch is called main. */
const STARTS = ['schedule', 'workflow_run', 'workflow_dispatch'];
/** The runs of such a workflow that are ours, the newest first. Asked for by what started them: a page full of strangers' runs would push the real ones out. */
export const runsOf = async (gh, repository, file, query) => (await Promise.all(STARTS.map(e => gh(`workflows/${file}/runs?branch=main&event=${e}&${query}`)))).flatMap(r => r.workflow_runs).filter(r => isHere(r, repository, [file], STARTS)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

/** What was written down and is still there, the newest first, whoever wrote it. GitHub keeps it for ninety days. */
async function* written(gh) {
  for (let page = 1; page <= 100; page++) {
    const { artifacts } = await gh(`artifacts?per_page=100&page=${page}`);
    for (const a of [...artifacts].sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at))) {
      const [, kind, target, hashes] = /^(live|made)-(preview|production)-([0-9a-f]{64}(?:\.[0-9a-f]{64}){0,2})$/.exec(a.name) ?? [];
      if (target && !a.expired) for (const hash of hashes.split('.')) yield { kind, target, hash, run: a.workflow_run.id, at: Date.parse(a.created_at) };
    }
    if (artifacts.length < 100) return;
  }
}

/** The newest hash of ours for each environment, or null. */
export async function records(gh, repository) {
  const found = Object.fromEntries(TARGETS.map(t => [t, null]));
  for await (const { kind, target, hash, run: id } of written(gh)) {
    if (kind === 'live' && !found[target] && ours(await gh(`runs/${id}`), repository)) found[target] = hash;
    if (TARGETS.every(t => found[t])) break;
  }
  return found;
}

/** Whether every version that was live since that moment is on record: true, false, or null when that cannot be told. */
export async function allOurs({ cf, gh, repository, target, worker, moment }) {
  const live = await since(cf, worker, moment);
  if (!live) return null;
  // More than one version at once is never ours.
  if (live.some(d => d.versions?.length !== 1 || d.versions[0].percentage !== 100 || !d.versions[0].version_id)) return false;
  const open = new Set(live.map(d => hashOf(d.versions[0].version_id))), runs = new Map();
  for await (const r of written(gh)) {
    // A version is put on record after it was made.
    if (!open.size || r.at < moment) break;
    if (r.target !== target || !open.has(r.hash)) continue;
    // A deployment newer than the record of its version is not the one that was put on record: somebody put that version live again.
    if (live.some(d => hashOf(d.versions[0].version_id) === r.hash && !(Date.parse(d.created_on) <= r.at))) continue;
    if (!runs.has(r.run)) runs.set(r.run, ours(await gh(`runs/${r.run}`), repository));
    if (runs.get(r.run)) open.delete(r.hash);
  }
  return open.size === 0;
}

/** From here on every version of ours is on record. What was live before has none, and that never becomes true of a later one. */
export const FIRST_RECORD = '2026-12-30T00:00:00Z';
/** Whether a version was ours when it was live: it is on record, or it is from before the first record and was built from a commit of main. */
export const wasOurs = ({ gh, repository, onMain }) => async (target, { id, build, at }) => {
  for await (const r of written(gh)) if (r.kind === 'live' && r.target === target && r.hash === hashOf(id) && ours(await gh(`runs/${r.run}`), repository)) return true;
  return Date.parse(at) < Date.parse(FIRST_RECORD) && await onMain(build);
};
/** Whether main holds this commit. A commit GitHub does not know is not on it. */
export const isOnMain = compare => async build => { try { return ['ahead', 'identical'].includes((await compare(`${build}...main`)).status); } catch (e) { if (/answered 404/.test(e.message)) return false; throw e; } };

/** The settings that belong to no version, each with whether it is as wrangler.jsonc has it. */
const SETTINGS = [
  ['nobody else reads its log', 'settings', s => ![s.tail_consumers, s.streaming_tail_consumers, s.observability?.logs?.destinations, s.observability?.traces?.destinations].some(list => list?.length) && s.logpush !== true],
  ['its addresses', 'subdomain', (s, env) => s.enabled === (env.workers_dev !== false) && s.previews_enabled === false],
  ['its timers', 'schedules', (s, env, config) => JSON.stringify(s.schedules.map(x => x.cron).sort()) === JSON.stringify([...(env.triggers ?? config.triggers).crons].sort())],
];

/** The one sentence about everything else in the account (beside.mjs). A look that could not find out has not gone well. */
const BESIDE = { true: 'as it should be', false: 'not as it should be', refused: 'not looked at, the token may not read it', unread: 'could not be read' };

/** One look: for each environment `ours`, `not ours`, `no record` or `could not be read`, and what was said about its settings. */
export async function look({ cf, gh, repository, config = readConfig(), settled = false }) {
  const known = await records(gh, repository).catch(() => null), said = [];
  // The last look that ended well has seen everything up to when it began.
  const last = settled ? null : await lastLooks(gh, repository, ['success']).then(([newest]) => newest, () => undefined);
  let foreign = false, bad = false;
  for (const target of TARGETS) {
    const { worker } = namesFor(target, config);
    const id = await liveVersion(cf, worker).catch(() => undefined);
    const is = id === undefined || !known ? 'could not be read' : !known[target] ? 'has no record on GitHub, or the last one is older than 90 days' : typeof id === 'string' && hashOf(id) === known[target] ? 'is ours' : 'is not the one we deployed';
    if (is !== 'is ours') bad = true;
    if (is === 'is not the one we deployed') foreign = true;
    said.push(`${target}: the live version ${is}`);
    if (settled) said.push(`${target}: what was live before now is left out, on the word of whoever started this look`);
    else {
      // With nothing of ours on record at all, that is what is said, and no find is made of it.
      const all = last && known?.[target] ? await allOurs({ cf, gh, repository, target, worker, moment: Date.parse(last.created_at) }).catch(() => null) : null;
      if (all !== true) bad = true;
      if (all === false) foreign = true;
      said.push(`${target}: every version since the last good look: ${all === null ? 'could not be told' : all ? 'ours' : 'not all on record'}`);
    }
    for (const [what, at, good] of SETTINGS) {
      const well = await cf.request('GET', `workers/scripts/${worker}/${at}`).then(s => good(s, config.env[target], config), () => null);
      if (well === false) foreign = bad = true;
      said.push(`${target}: ${what}: ${well === null ? 'not looked at, the token may not read it' : well ? 'as in the repository' : 'not as in the repository'}`);
    }
  }
  const beside = await nothingBeside(cf, config);
  if (beside !== true) bad = true;
  if (beside === false) foreign = true;
  said.push(`what could answer in our place: ${BESIDE[beside]}`);
  return { said, foreign, bad };
}

/** Whether one of the three is on its way on main, so that a new version may be live before it is written down. */
export const busy = async (gh, repository) => (await Promise.all(['queued', 'in_progress', 'waiting', 'pending'].map(s => gh(`runs?branch=main&status=${s}&per_page=100`)))).some(({ workflow_runs: runs }) => runs.some(r => ours(r, repository)));

/** Looks, and when something is wrong waits for a deploy on its way, at most forty minutes, and then looks once more after five. */
export async function lookTwice(ask, isBusy, pause = minutes => new Promise(done => setTimeout(done, minutes * 60_000))) {
  let seen = await ask();
  for (let waited = 0; seen.bad && waited < 40 && await isBusy(); waited++) { await pause(1); seen = await ask(); }
  if (seen.bad) { await pause(5); seen = await ask(); }
  return seen;
}

/**
 * Before new secrets are set: they would go to whatever code is live. `ours` holds each environment whose version is ours, with its code;
 * `foreign` those where it is not, and there provision sets none. No Worker at all, or nothing on record, is a first set-up.
 */
export async function before(cf, known) {
  const well = [], said = [], foreign = [];
  for (const t of TARGETS) {
    const id = await liveVersion(cf, namesFor(t).worker).catch(e => { if ([401, 403].includes(e.status)) return undefined; throw e; });
    if (id === NONE) said.push(`${t}: there is no Worker yet`);
    else if (id === undefined) said.push(`${t}: the token may not read which version is live; provision says what it needs`);
    else if (!known[t]) said.push(`${t}: nothing is on record yet, so what is live after this is not put on record either. The next deploy is`);
    else if (id && known[t] === hashOf(id)) {
      // Without its code the version that comes after could not be put on record, and the look would stay red for it.
      const code = await codeOf(cf, namesFor(t).worker, id);
      if (!code) throw new Stop(`${t}: Cloudflare does not say which code is live, so nothing is changed. Run this again`);
      well.push(`${t}=${code}`); said.push(`${t}: the live version is ours`);
    } else { foreign.push(t); said.push(`${t}: the live version is not the one we deployed`); }
  }
  return { well, said, foreign };
}

/** After it: the version that is live now, when its code is what it was before. Otherwise somebody else may have deployed in that minute. */
export async function sameCode(cf, worker, code) {
  const id = await liveVersion(cf, worker);
  return typeof id === 'string' && /^[0-9a-f]{64}$/.test(code ?? '') && await codeOf(cf, worker, id) === code ? id : null;
}

/** Other versions with the same code that were made since then. */
export async function madeBeside(cf, worker, began, id, code) {
  const made = [];
  for (const d of (await since(cf, worker, Date.parse(began)).catch(() => null)) ?? []) for (const { version_id: v } of d.versions) if (v !== id && !made.includes(v) && await codeOf(cf, worker, v) === code) made.push(v);
  return made;
}

/** The looks that ended with a result, the newest first. Asked for by their result: runs that were skipped are many, and would push the real ones out of a list. */
export const lastLooks = async (gh, repository, results = ['success', 'failure']) => (await Promise.all(results.map(s => runsOf(gh, repository, LOOK, `status=${s}&per_page=20`)))).flat().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

const OLD_MS = 6 * 3_600_000;
/** Why the hourly look cannot be relied on, or null: GitHub starts a timer late, or stops it for good after sixty quiet days. A red look found something or could not find out, so it is none. */
export const stale = (runs, now) => (runs.some(r => r.conclusion === 'success' && now - Date.parse(r.updated_at) <= OLD_MS) ? null : 'the look at the live version has not ended well in the last six hours: Actions, live version, read the last run, then Run workflow');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const [what, ...targets] = process.argv.slice(2), gh = github(), repository = process.env.GITHUB_REPOSITORY;
  if (what === 'look') {
    const cf = client(), { said, foreign, bad } = await lookTwice(() => look({ cf, gh, repository, settled: process.env.SETTLED === 'true' }), () => busy(gh, repository));
    for (const line of said) console.log(line);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `foreign=${foreign}\n`);
    if (bad) throw new Stop('What to do: docs/80-runbook.md, "The live version is not ours"');
  } else if (what === 'before' && !(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID)) console.log('Nothing to look at yet: provision says what is missing.');
  else if (what === 'before') {
    const began = new Date().toISOString(), known = await records(gh, repository), { well, said, foreign } = await before(client(), known);
    for (const line of said) console.log(line);
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `ours=${well.join(' ')}\nforeign=${foreign.join(' ')}\non_record=${TARGETS.filter(t => known[t]).join(' ')}\nat=${began}\n`);
  } else if (what === 'record') {
    const cf = client();
    for (const [t, code] of targets.map(x => x.split('=')).filter(([x]) => TARGETS.includes(x))) { const id = await sameCode(cf, namesFor(t).worker, code); if (id) { writeDown(t, id); writeDownMade(t, await madeBeside(cf, namesFor(t).worker, process.env.BEGAN, id, code)); } console.log(`${t}: ${id ? 'the live version is on record' : 'the code is not what it was before, or that could not be told, so nothing is put on record: run ci by hand'}`); }
  } else if (what === 'fresh') {
    const why = stale(await lastLooks(gh, repository), Date.now());
    if (why) throw new Stop(why);
    console.log('the live version was looked at in the last six hours');
  } else throw new Stop('usage: live.mjs look | before | record [preview] [production] | fresh');
});
