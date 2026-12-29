#!/usr/bin/env node
// Right after a deploy: takes the id of the version Wrangler made from the file it writes, and hands its hash to the workflow, whose
// next step keeps it (live.mjs). The file itself is never printed.
//   node scripts/cloudflare/wrote_down.mjs preview|production <Wrangler's output file>
import fs from 'node:fs';
import { Stop, run } from './lib.mjs';
import { writeDown } from './live.mjs';

await run(async () => {
  const [target, file] = process.argv.slice(2);
  const id = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).findLast(e => e.type === 'deploy')?.version_id;
  if (!id) throw new Stop(`Wrangler did not say which version it made for ${target}, so the hourly look could not know it again`);
  writeDown(target, id);
  console.log(`${target}: the version is on record`);
});
