#!/usr/bin/env node
// Can the deploy token do what a deploy does? Started by hand from the `check-deploy-token` workflow, right after the
// Owner made the token, so that a missing permission is put right in the same sitting. It reads what a deploy reads and
// renews the year of our own two health tokens (ADR-014), which is what a deploy does too. Nothing else changes: it
// deploys nothing and sets nothing. What only a deploy can prove is told at the end.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS, Stop, accessProblems, client, hide, hostFor, namesFor, readApps, run } from './lib.mjs';

const say = text => console.log(text);

export async function check(cf) {
  const missing = [];
  const tries = async (what, needs, ask) => {
    try {
      const wrong = await ask();
      say(`  ${wrong ? 'no ' : 'yes'}  ${what}${wrong ? `: ${wrong}` : ''}`);
      if (wrong) missing.push(`${what}: ${wrong}`);
    } catch (e) {
      const why = e instanceof Stop ? e.message : e.message.split(': ').at(-1);
      say(`  no   ${what} (${why})`);
      missing.push(`${what} (${why}): the token needs ${needs}`);
    }
  };
  for (const target of TARGETS) {
    const names = namesFor(target);
    say(target);
    let host;
    await tries('the Worker\'s address', '"Workers", Metadata Read-only, on the Entire Account', async () => { host = await hostFor(cf, names.worker); });
    await tries(`the Worker ${names.worker}`, `"Individual Workers", Editor, on ${names.worker}`, async () => { await cf.request('GET', `workers/scripts/${names.worker}/settings`); });
    if (host) await tries('the sign-in in front of it', '"Access: Apps and Policies", Read, on the Entire Account', async () => accessProblems(await readApps(cf), names.worker, host).join('; '));
    await tries(`the database ${names.database}`, '"D1", Edit, on the Entire Account', async () => ((await cf.list('d1/database')).some(d => d.name === names.database) ? '' : 'it is not in the list: run provision first, or the token may not see it'));
    let token;
    await tries(`the service token ${names.healthToken}`, '"Access: Service Tokens", Read, on the Entire Account', async () => {
      token = (await cf.list('access/service_tokens')).find(t => t.name === names.healthToken);
      hide(token?.client_id);
      return token ? '' : 'it is not in the list: run provision first, or the token may not see it';
    });
    if (token) await tries(`renewing ${names.healthToken}`, `"Individual Access Service Token", Admin, on ${names.healthToken}; if it has that, Cloudflare wants "Access: Service Tokens", Edit, on the Entire Account, which also reaches other projects' tokens`, async () => { await cf.request('POST', `access/service_tokens/${token.id}/refresh`, {}); });
  }
  if (missing.length) throw new Stop(`\nThe deploy token is not ready:\n${missing.map(m => `  - ${m}`).join('\n')}`);
  say('\nThe deploy token can do all that can be tried without a deploy. Changing the Workers\' code, the database and a first Workflow is proved by the first deploy.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(() => check(client()));
