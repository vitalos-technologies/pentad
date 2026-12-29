#!/usr/bin/env node
// Puts the version before back, in one command (OPS-012, docs/80-runbook.md "Put the previous version back"). Started by
// hand from the `rollback` workflow. A version is the code with its plain settings, so both go back; the database and the files
// stay. It stops when a setting that decides what is real, or a secret, is not the same in that version.
//   node scripts/cloudflare/rollback.mjs preview|production
// It asks Cloudflare itself and not through Wrangler. When a secret has changed since, Cloudflare refuses, and Wrangler, with
// nobody there to ask, says yes by itself: a key that was replaced because it leaked would be back in use.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deployExpected } from '../lanes.mjs';
import { Stop, client, namesFor, root, run } from './lib.mjs';
import { github, isOnMain, wasOurs, writeDown } from './live.mjs';

const SECRET_CHANGED = 'code 10220';
const BACK = 'Back to the version before';

/** Plain settings are part of a version and go back with it. These decide what is real, so they must be the same in both. */
const SETTINGS = ['TRADING_MODE', 'BROKER', 'DATA_SOURCE'];

/** Puts the newest other build back and returns its commit. `trusted` says whether a version was ours: its commit alone proves nothing,
 *  because anybody can copy that setting. One that was not is passed over. Anything it is not sure of stops it before a change. */
export async function rollback(cf, target, trusted) {
  const { worker } = namesFor(target), at = `workers/scripts/${worker}`;
  const { deployments } = await cf.request('GET', `${at}/deployments`); // the newest first
  if (!deployments.length) throw new Stop(`${worker} was never deployed`);
  if (deployments[0].versions.length !== 1) throw new Stop(`${worker} runs on more than one version at once, which this never does: look at it in the dashboard`);
  const read = new Map();
  /** What a deployment ran: its commit and its settings. One that ran two versions at once is nothing to go back to. */
  const ran = async ({ versions }) => {
    if (versions.length !== 1) return { build: null };
    const id = versions[0].version_id;
    if (!read.has(id)) {
      const { resources } = await cf.request('GET', `${at}/versions/${id}`), text = name => resources?.bindings?.find(b => b.name === name && b.type === 'plain_text')?.text;
      read.set(id, { id, build: /^[0-9a-f]{40}$/.test(text('BUILD') ?? '') ? text('BUILD') : null, settings: SETTINGS.map(text) });
    }
    return read.get(id);
  };
  const isBack = d => d.annotations?.['workers/message'] === BACK || d.annotations?.['workers/triggered_by'] === 'rollback'; // ours, or one by hand
  const now = await ran(deployments[0]);
  if (!now.build) throw new Stop(`could not tell which commit ${worker} runs, so nothing was changed`);

  // Every commit that was taken away once, wherever that is in the list: it stood directly before a way back.
  const gone = new Set();
  for (const [k, d] of deployments.entries()) if (isBack(d) && deployments[k + 1]) gone.add((await ran(deployments[k + 1])).build);
  // A new secret makes a new version of the same code, so versions are told apart by their commit.
  let found = null, still = true;
  for (const d of deployments) {
    const one = await ran(d);
    still &&= one.build === now.build;
    if (still && isBack(d)) throw new Stop(`${worker} already went back once. Going further is a choice for a person: Workers & Pages, ${worker}, Deployments`);
    if (one.build && one.build !== now.build && !gone.has(one.build) && await trusted(target, { id: one.id, build: one.build, at: d.created_on })) { found = one; break; }
  }
  if (!found) throw new Stop(`${worker} has no version before this one that it could go back to`);

  const other = SETTINGS.filter((_, k) => !now.settings[k] || now.settings[k] !== found.settings[k]);
  if (other.length) throw new Stop(`not put back: ${other.join(', ')} ${other.length === 1 ? 'is' : 'are'} not the same in that version, and would change with it. Take the change out with a pull request instead`);
  try {
    await cf.request('POST', `${at}/deployments`, { strategy: 'percentage', versions: [{ version_id: found.id, percentage: 100 }], annotations: { 'workers/message': BACK } });
  } catch (e) {
    if (!e.message.includes(SECRET_CHANGED)) throw e;
    throw new Stop(`not put back: a secret of ${worker} has changed since that version, and going back would bring the old one back. Take the change out with a pull request instead`);
  }
  return { build: found.build, instead: now.build, id: found.id };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const target = process.argv[2];
  const { build, instead, id } = await rollback(client(), target, wasOurs({ gh: github(), repository: process.env.GITHUB_REPOSITORY, onMain: isOnMain(github(process.env, fetch, 'compare')) }));
  writeDown(target, id); // the hourly look has to know it again (live.mjs)
  console.log(`${target} is back on ${build.slice(0, 7)} instead of ${instead.slice(0, 7)}`);
  if (deployExpected(fs.readFileSync(path.join(root, '.github/deploy-expected'), 'utf8')).includes(target)) console.log('::warning title=Merge nothing yet::.github/deploy-expected allows it, so the next merge puts the fault straight back. Set it to off first.');
  for (const gate of ['gate_access', 'gate_health']) execFileSync(process.execPath, [`scripts/${gate}.mjs`, target], { cwd: root, stdio: 'inherit', env: { ...process.env, BUILD_SHA: build } });
});
