#!/usr/bin/env node
// Right after a deploy: takes the id of the version Wrangler made from the file it writes, and hands its hash to the workflow, whose
// next step keeps it (live.mjs). The file itself is never printed.
//   node scripts/cloudflare/wrote_down.mjs preview|production <Wrangler's output file> [<when the deploy began> <how it ended>]
// With the last two it asks Cloudflare which other versions this deploy made, and puts those on record as made and not as the live one.
import fs from 'node:fs';
import { Stop, client, namesFor, run } from './lib.mjs';
import { codeOf, since, writeDown, writeDownMade } from './live.mjs';

await run(async () => {
  const [target, file, began, ended = '0'] = process.argv.slice(2);
  const id = ended === '0' ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).findLast(e => e.type === 'deploy')?.version_id : null;
  if (id) { writeDown(target, id); console.log(`${target}: the version is on record`); }
  if (began) {
    const cf = client(), { worker } = namesFor(target), others = [...new Set((await since(cf, worker, Date.parse(began)) ?? []).flatMap(d => d.versions.map(v => v.version_id)))].filter(v => v !== id), made = [];
    // Anybody can copy a commit's name into BUILD. So where a try went through, the code has to be the same as well. Where none did there is nothing to compare
    // with; that run is red, and somebody looks at it.
    const code = id && others.length ? await codeOf(cf, worker, id) : null;
    for (const v of others) {
      const { resources } = await cf.request('GET', `workers/scripts/${worker}/versions/${v}`);
      if (resources?.bindings?.some(b => b.name === 'BUILD' && b.type === 'plain_text' && b.text === process.env.BUILD_SHA) && (!id || (code !== null && await codeOf(cf, worker, v) === code))) made.push(v);
    }
    writeDownMade(target, made);
    console.log(`${target}: ${made.length} other version(s) of this deploy on record`);
  }
  if (ended === '0' && !id) throw new Stop(`Wrangler did not say which version it made for ${target}, so the hourly look could not know it again`);
});
