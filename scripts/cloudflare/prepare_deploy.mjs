#!/usr/bin/env node
// Before a deploy: refuses while deploys are off, when main has moved on, unless Access already covers the address
// (FND-004), and for production while an evening's run is near or going on. Then writes the config Wrangler deploys.
//   node scripts/cloudflare/prepare_deploy.mjs preview|production
// The config is services/worker/wrangler.jsonc with the database's id looked up by name and the build's commit added.
// It is gitignored, so no id is ever committed (ADR-013).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { deployExpected } from '../lanes.mjs';
import { assertNoEvening } from './evening.mjs';
import { Overtaken, Stop, accessProblems, addresses, assertMayDeploy, client, hide, namesFor, readApps, readConfig, root, run } from './lib.mjs';

/** Returns the config to deploy, or throws a Stop. The two locks come first, before Cloudflare is asked for anything. */
export async function prepare(target, { line, building, newest, connect, lookup, config = readConfig(), now = Date.now(), duringEvening = false }) {
  assertMayDeploy({ expected: deployExpected(line).includes(target), building, newest });
  const names = namesFor(target, config);
  const cf = connect();
  const { host } = await addresses(cf, target, { config, lookup });
  const problems = accessProblems(await readApps(cf), names.worker, host);
  if (problems.length) throw new Stop(`not deployed: ${problems.join('; ')}. Run the provision workflow first.`);

  if (target === 'production' && !duringEvening) await assertNoEvening(cf, now, config);

  const database = (await cf.list('d1/database')).find(d => d.name === names.database);
  if (!database) throw new Stop(`not deployed: there is no D1 database called ${names.database}. Run the provision workflow first.`);
  hide(database.uuid);
  const env = config.env[target];
  env.d1_databases[0].database_id = database.uuid;
  env.vars.BUILD = building;
  return config;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const target = process.argv[2];
  const config = await prepare(target, {
    line: fs.readFileSync(path.join(root, '.github/deploy-expected'), 'utf8'),
    building: process.env.BUILD_SHA,
    // The newest commit on main now, and not when this run began: an older run must not put older code back.
    newest: () => execFileSync('git', ['ls-remote', 'origin', 'refs/heads/main'], { cwd: root, encoding: 'utf8' }).split('\t')[0],
    connect: client,
    // Said by whoever started it by hand (ci.yml). A deploy after a merge never has it.
    duringEvening: process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.DURING_EVENING === 'true',
  }).catch(e => {
    // After a merge that is no fault. deploy.sh knows this number and stops without red. Asked for by hand, it stays one.
    if (!(e instanceof Overtaken) || process.env.GITHUB_EVENT_NAME !== 'push') throw e;
    console.log(`::notice title=Overtaken::${e.message}`);
    process.exit(75);
  });
  fs.writeFileSync(path.join(root, 'services/worker/wrangler.deploy.json'), JSON.stringify(config, null, 2));
  console.log(`Access covers it; config written for ${target}`);
});
