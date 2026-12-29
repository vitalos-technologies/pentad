#!/usr/bin/env node
// Right after a deploy: is the number of requests one evening may make at Cloudflare the one in services/worker/wrangler.jsonc? Without the
// setting it is 10,000 for a whole Workflow instance, D1 and R2 counted, and a long evening would be cut off in the middle.
//   node scripts/cloudflare/gate_limit.mjs preview|production
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stop, client, namesFor, readConfig, run } from './lib.mjs';

/** What may be said in public. Another number at Cloudflare stops the deploy red; no number at all is only told. */
export async function limitSaid(cf, target, config = readConfig()) {
  const wanted = (config.env[target].limits ?? config.limits)?.subrequests;
  if (wanted === undefined) return `${target}: wrangler.jsonc sets no limit of requests, so Cloudflare's own holds`;
  const has = (await cf.request('GET', `workers/scripts/${namesFor(target, config).worker}/settings`)).limits?.subrequests;
  if (has === undefined) return `${target}: Cloudflare does not say which limit of requests holds, so it is not proved`;
  if (has !== wanted) throw new Stop(`${target}: the limit of requests at Cloudflare is not the one in wrangler.jsonc`);
  return `${target}: the limit of requests is as in wrangler.jsonc`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => console.log(await limitSaid(client(), process.argv[2])));
