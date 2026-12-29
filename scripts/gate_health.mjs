#!/usr/bin/env node
// Gate (FND-005, ARC-007): the deployed Worker answers /api/health, has the migrations this code needs and has every secret.
//   node scripts/gate_health.mjs [preview|production]     default: preview
// It signs in with the service token that Access accepts on this one path. The token's secret is made fresh for each
// check, lives only in this process, and replaces the one before it (ADR-014).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stop, UA, client, hide, hostFor, namesFor, root, run } from './cloudflare/lib.mjs';

/** What is wrong with a health answer, by name. */
export function healthProblems(body, { migration, build }) {
  const problems = [...(body.problems ?? [])];
  for (const [name, set] of Object.entries(body.secrets ?? {})) if (!set) problems.push(`secret ${name} is missing`);
  if (!Object.keys(body.secrets ?? {}).length) problems.push('no secrets were reported');
  // Preview is shared, so another branch may have moved it on. Newer is fine: the code before a migration still runs (OPS-012).
  if (!(Number.parseInt(body.migration, 10) >= Number.parseInt(migration, 10))) problems.push(`the database is at ${body.migration ?? 'no migration'}, the code expects ${migration}`);
  if (build && body.build !== build) problems.push('an older build answered');
  if (body.mode !== 'paper') problems.push('the mode is not paper');
  if (!body.ok && !problems.length) problems.push('it says it is not ok');
  return [...new Set(problems)];
}

/** Signs in as the health check does, with a fresh secret each time, and gives a way to ask. */
export async function healthOf(target) {
  const names = namesFor(target);
  const cf = client();
  const host = await hostFor(cf, names.worker);
  const token = (await cf.list('access/service_tokens')).find(t => t.name === names.healthToken);
  if (!token) throw new Stop(`waiting: there is no service token called ${names.healthToken}. Run the provision workflow first.`);
  // A token lasts a year from its last refresh, and a new secret does not extend that.
  await cf.request('POST', `access/service_tokens/${token.id}/refresh`, {});
  const { client_id: id, client_secret: secret } = await cf.request('POST', `access/service_tokens/${token.id}/rotate`, {});
  hide(id, secret);
  return async () => {
    const res = await fetch(`https://${host}/api/health`, { redirect: 'manual', headers: { 'user-agent': UA, 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret } });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const target = process.argv[2] ?? 'preview', ask = await healthOf(target);
  const migration = fs.readdirSync(path.join(root, 'packages/db/migrations')).filter(f => f.endsWith('.sql')).sort().at(-1);
  const build = process.env.BUILD_SHA;
  let problems = [];
  // A new secret and a new deploy both take a few seconds to reach every Cloudflare location.
  for (let tries = 0; tries < 12; tries++) {
    if (tries) await new Promise(r => setTimeout(r, 5000));
    const { status, body } = await ask();
    problems = body?.secrets ? healthProblems(body, { migration, build }) : [`it answered ${status} without a health report`];
    if (!problems.length) { console.log(`${target} is healthy: ${Object.keys(body.secrets).length} secrets present, database at ${migration}`); return; }
  }
  throw new Stop(`${target} is not healthy: ${problems.join('; ')}`);
});
