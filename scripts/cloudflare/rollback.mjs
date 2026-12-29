#!/usr/bin/env node
// Puts the version before back, in one command (OPS-012, docs/80-runbook.md "Put the previous version back"). Started by
// hand from the `rollback` workflow. It changes the code that answers and nothing else: the database, the files and the
// secrets stay.
//   node scripts/cloudflare/rollback.mjs preview|production
// It asks Cloudflare itself and not through Wrangler. When a secret has changed since, Cloudflare refuses, and Wrangler, with
// nobody there to ask, says yes by itself: a key that was replaced because it leaked would be back in use.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deployExpected } from '../lanes.mjs';
import { Stop, client, namesFor, root, run } from './lib.mjs';

const SECRET_CHANGED = 'code 10220';
const BACK = 'Back to the version before';

/** Puts the newest other build back and returns its commit. Anything it is not sure of stops it before a change. */
export async function rollback(cf, target) {
  const { worker } = namesFor(target), at = `workers/scripts/${worker}`;
  const { deployments } = await cf.request('GET', `${at}/deployments`);
  const [now, ...before] = deployments;
  if (!now) throw new Stop(`${worker} was never deployed`);
  if (now.versions.length !== 1) throw new Stop(`${worker} runs on more than one version at once, which this never does: look at it in the dashboard`);
  // Once more would put the fault back: the newest other build is now the one that was taken away.
  if (now.annotations?.['workers/message'] === BACK) throw new Stop(`${worker} already went back once. Going further is a choice for a person: Workers & Pages, ${worker}, Deployments`);
  const buildOf = async id => {
    const { resources } = await cf.request('GET', `${at}/versions/${id}`);
    const build = resources?.bindings?.find(b => b.name === 'BUILD')?.text;
    return /^[0-9a-f]{40}$/.test(build ?? '') ? build : null;
  };
  const build = await buildOf(now.versions[0].version_id);
  if (!build) throw new Stop(`could not tell which commit ${worker} runs, so nothing was changed`);
  // A new secret makes a new version of the same code, so versions are told apart by their commit.
  for (const { versions } of before) {
    if (versions.length !== 1) continue;
    const id = versions[0].version_id, older = await buildOf(id);
    if (!older || older === build) continue;
    try {
      await cf.request('POST', `${at}/deployments`, { strategy: 'percentage', versions: [{ version_id: id, percentage: 100 }], annotations: { 'workers/message': BACK } });
    } catch (e) {
      if (!e.message.includes(SECRET_CHANGED)) throw e;
      throw new Stop(`not put back: a secret of ${worker} has changed since that version, and going back would bring the old one back. Take the change out with a pull request instead`);
    }
    return { build: older, instead: build };
  }
  throw new Stop(`${worker} has no version before this one`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const target = process.argv[2];
  const { build, instead } = await rollback(client(), target);
  console.log(`${target} is back on ${build.slice(0, 7)} instead of ${instead.slice(0, 7)}`);
  if (deployExpected(fs.readFileSync(path.join(root, '.github/deploy-expected'), 'utf8'))) console.log('::warning title=Merge nothing yet::.github/deploy-expected says on, so the next merge puts the fault straight back. Set it to off first.');
  for (const gate of ['gate_access', 'gate_health']) execFileSync(process.execPath, [`scripts/${gate}.mjs`, target], { cwd: root, stdio: 'inherit', env: { ...process.env, BUILD_SHA: build } });
});
