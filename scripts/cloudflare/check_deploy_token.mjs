#!/usr/bin/env node
// Can the deploy token do what a deploy does? Started by hand from the `check-deploy-token` workflow, right after the
// Owner made the token, so that a missing permission is put right in the same sitting. It reads what a deploy reads. Only
// when asked (RENEW=true), and only when all of that could be read, it also renews the year of our own two health tokens
// (ADR-014), as a deploy does. It deploys nothing and sets nothing. What it did not or cannot try is told at the end.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addressesAreOurs, nobodyElseHolds } from './beside.mjs';
import { GOING } from './evening.mjs';
import { TARGETS, Stop, accessProblems, addresses, client, hide, namesFor, readApps, run } from './lib.mjs';

const say = text => console.log(text);

export async function check(cf, { renew = false, lookup } = {}) {
  const missing = [], tokens = [];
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
    let at;
    await tries('the Worker\'s address', '"Workers", Metadata Read-only, on the Entire Account', async () => { at = await addresses(cf, target, { lookup }); });
    await tries(`the Worker ${names.worker}`, `"Individual Workers", Editor, on ${names.worker}`, async () => { await cf.request('GET', `workers/scripts/${names.worker}/settings`); });
    await tries('its timers', `"Individual Workers", Editor, on ${names.worker}`, async () => { await cf.request('GET', `workers/scripts/${names.worker}/schedules`); });
    // A deploy asks for each Workflow before it changes anything. One that is not there yet is "not found", which is fine.
    for (const name of names.workflows) await tries(`the Workflow ${name}`, `"Individual Workers", Editor, on ${names.worker}; if it has that, tell the build`, async () => { await cf.request('GET', `workflows/${name}`).catch(e => { if (e.status !== 404) throw e; }); });
    if (target === 'production') await tries('whether an evening\'s run is going on', `"Individual Workers", Editor, on ${names.worker}`, async () => { for (const s of GOING) await cf.request('GET', `workflows/${names.workflows[0]}/instances?status=${s}&per_page=1`).catch(e => { if (e.status !== 404) throw e; }); });
    if (at) await tries('the sign-in in front of it', '"Access: Apps and Policies", Read, on the Entire Account', async () => accessProblems(await readApps(cf), names.worker, at.host).join('; '));
    await tries(`the database ${names.database}`, '"D1", Edit, on the Entire Account', async () => ((await cf.list('d1/database')).some(d => d.name === names.database) ? '' : 'it is not in the list: run provision first, or the token may not see it'));
    await tries(`the service token ${names.healthToken}`, '"Access: Service Tokens", Read, on the Entire Account', async () => {
      const token = (await cf.list('access/service_tokens')).find(t => t.name === names.healthToken);
      hide(token?.client_id);
      if (token) tokens.push(token);
      return token ? '' : 'it is not in the list: run provision first, or the token may not see it';
    });
  }
  // The hourly look reads these. What they say is its business: here it is enough that they could be read.
  const everywhere = '"Workers", Metadata Read-only, on the Entire Account';
  await tries('what the other Workers hold', everywhere, async () => { await nobodyElseHolds(cf); });
  await tries('the addresses and routes', everywhere, async () => { await addressesAreOurs(cf); });
  if (renew && missing.length) say('Nothing was renewed: the reading comes first.');
  else if (renew) for (const { id, name } of tokens) await tries(`renewing ${name}`, `"Individual Access Service Token", Admin, on ${name}; if it has that, Cloudflare wants "Access: Service Tokens", Edit, on the Entire Account, which also reaches other projects' tokens`, async () => { await cf.request('POST', `access/service_tokens/${id}/refresh`, {}); });
  if (missing.length) throw new Stop(`\nThe deploy token is not ready:\n${missing.map(m => `  - ${m}`).join('\n')}`);
  say(`\nThe deploy token can ${renew ? 'do all that can be tried without a deploy' : 'read all that a deploy reads. Not tried: renewing the health tokens. Tick the box to try it'}. Changing the Workers' code and the database is proved by the first deploy. It cannot make a Workflow: provision does (KICKOFF.md).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(() => check(client(), { renew: process.env.RENEW === 'true' }));
