#!/usr/bin/env node
// Before a deploy: refuses unless Access already covers the address (FND-004), then writes the config Wrangler deploys.
//   node scripts/cloudflare/prepare_deploy.mjs preview|production
// The config is services/worker/wrangler.jsonc with the database's id looked up by name and the build's commit added.
// It is gitignored, so no id is ever committed (ADR-013).
import fs from 'node:fs';
import path from 'node:path';
import { Stop, accessProblems, client, hide, hostFor, namesFor, readConfig, root, run } from './lib.mjs';

await run(async () => {
  const target = process.argv[2];
  const config = readConfig();
  const names = namesFor(target, config);
  const cf = client();
  const host = await hostFor(cf, names.worker);
  const problems = accessProblems(await cf.list('access/apps'), names.worker, host);
  if (problems.length) throw new Stop(`not deployed: ${problems.join('; ')}. Run the provision workflow first.`);

  const database = (await cf.list('d1/database')).find(d => d.name === names.database);
  if (!database) throw new Stop(`not deployed: there is no D1 database called ${names.database}. Run the provision workflow first.`);
  hide(database.uuid);
  const env = config.env[target];
  env.d1_databases[0].database_id = database.uuid;
  env.vars.BUILD = process.env.BUILD_SHA || 'unknown';
  fs.writeFileSync(path.join(root, 'services/worker/wrangler.deploy.json'), JSON.stringify(config, null, 2));
  console.log(`Access covers ${names.worker}; config written for ${target}`);
});
