#!/usr/bin/env node
// Creates what Pentad needs in Cloudflare, for preview and production, and can be run any number of times: it looks for
// each thing by name and creates or corrects it. It never deletes anything. Started by hand from the `provision`
// workflow. Order matters: Access is in place before a Worker of that name exists (FND-004, ADR-014).
// It prints names only. Token permissions it needs: KICKOFF.md section 1.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS, Stop, accessApps, accessProblems, client, hide, hostFor, inTheWay, namesFor, readApps, redact, root, run } from './lib.mjs';

/** Secrets the Worker holds, copied from the `pentad` environment's secrets of the same name. */
export const COPIED = ['OWNER_EMAIL', 'SEC_CONTACT_EMAIL', 'ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY', 'COINGECKO_API_KEY'];

/** Keys that can place an order or spend money go to production alone; preview runs on the fake broker. */
const PRODUCTION_ONLY = ['ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'];

const say = text => console.log(redact(text));

/** Cloudflare said no, as opposed to being slow, busy or broken. */
const refused = e => e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status);

/** What the token must be allowed, in the words of Cloudflare's own screen and of KICKOFF.md, and what shows it. */
const PERMISSIONS = [
  { name: 'Workers', level: 'Admin', reads: ['workers/subdomain'], or: 'Workers & Pages was never opened in the dashboard' },
  { name: 'D1', level: 'Edit', reads: ['d1/database'] },
  { name: 'Workers R2 Storage', level: 'Edit', reads: ['r2/buckets'], or: 'R2 is not turned on for this account' },
  { name: 'Access: Apps and Policies', level: 'Edit', reads: ['access/apps', 'access/policies'], or: 'Zero Trust was never turned on' },
  // Without this one the rest is still made, so it is told and does not stop the run.
  { name: 'Access: Service Tokens', level: 'Edit', reads: ['access/service_tokens'], optional: true },
  { name: 'Access: Organizations, Identity Providers, and Groups', level: 'Read', reads: ['access/organizations', 'access/identity_providers'], or: 'Zero Trust was never turned on' },
];

/** A token without the right can be given an empty list here instead of a refusal, so an empty one proves nothing. */
const SILENT = ['access/apps', 'access/policies', 'access/service_tokens', 'access/identity_providers'];

/**
 * Everything that is missing, found before anything is created and told in one go, so that the Owner puts it right once.
 * It only reads, and says for each permission whether it could read, was refused or could not tell. Reading does not
 * prove that the token may also make things: that shows when the first is made.
 */
async function lookFirst({ connect, env }) {
  const missing = [];
  if (env.HEALTH_TOKEN_APPROVED !== 'true') missing.push('the Owner\'s yes to the health check\'s service token (ADR-014): tick the box when starting this');
  if (!env.OWNER_EMAIL) missing.push('OWNER_EMAIL is not set (KICKOFF.md section 1, step 5)');
  let cf;
  try { cf = connect(env); } catch (e) { if (!(e instanceof Stop)) throw e; missing.push(e.message.replace(/^waiting: /, '')); }
  const seen = {};
  if (cf) {
    const look = async p => {
      try { seen[p] = await cf.request('GET', p); return null; } catch (e) {
        // Zero Trust that was never turned on is "not found" here.
        return p === 'access/organizations' && e.status === 404 ? null : e;
      }
    };
    const found = await Promise.all(PERMISSIONS.map(async p => {
      const errors = (await Promise.all(p.reads.map(look))).filter(Boolean);
      const no = errors.find(refused) ?? errors[0];
      const empty = !no && p.reads.some(r => SILENT.includes(r) && !seen[r]?.length);
      return { ...p, no, empty, state: no && refused(no) ? 'refused' : no || empty ? 'could not tell' : 'read' };
    }));
    say('What the one-day token may do, as far as reading shows:');
    for (const p of found) say(`  ${p.state.padEnd(15)} ${p.name}, ${p.level}${p.no ? ` (${p.no.message})` : p.empty ? ' (the list is empty, which it also is for a token that may not see it)' : p.level === 'Read' ? '' : ' (whether it may also make things shows when the first is made)'}`);
    // Is this the account it should be? Said without a name or a number, because this log is public.
    const workers = await cf.request('GET', 'workers/scripts').catch(e => { if (refused(e)) return null; throw e; });
    say(`More than ten Workers in this account: ${workers ? (workers.length > 10 ? 'yes' : 'no') : 'could not tell'} (expected: yes)`);
    if (found.every(p => p.state === 'refused')) missing.push('Cloudflare refused CLOUDFLARE_PROVISION_TOKEN for everything: it has none of the permissions, it has expired (it lasts a day), or CLOUDFLARE_ACCOUNT_ID is another account\'s. Make a new token with every permission in KICKOFF.md');
    else for (const p of found.filter(x => x.no && !x.optional)) missing.push(p.state === 'refused' ? `the token was refused "${p.name}", ${p.level}${p.or ? `, or ${p.or}` : ''} (${p.no.message.split(': ').at(-1)})` : `could not tell whether the token has "${p.name}", ${p.level}: Cloudflare did not answer properly. Run this again`);
    if (!found.at(-1).no) {
      if (!seen['access/organizations']?.auth_domain) missing.push('Zero Trust is not turned on for this Cloudflare account: the Owner opens https://one.dash.cloudflare.com, chooses the free plan and finishes its set-up');
      if (found.at(-1).empty) missing.push('no way to sign in is listed: either One-time PIN is off (Zero Trust, Integrations, Identity providers, Add new identity provider), or the token may not see it ("Access: Organizations, Identity Providers, and Groups", Read)');
      else if (!seen['access/identity_providers'].some(p => p.type === 'onetimepin')) missing.push('the one-time code sign-in is off: the Owner adds One-time PIN under Zero Trust, Integrations, Identity providers, Add new identity provider');
    }
    if (found[0].state === 'read' && !seen['workers/subdomain']?.subdomain) missing.push('this account has no workers.dev address yet: the Owner opens Workers & Pages once in the dashboard');
    else if (found[0].state === 'read' && !found.find(p => p.reads.includes('access/apps')).no) {
      const apps = await cf.list('access/apps');
      for (const { worker } of TARGETS.map(t => namesFor(t))) for (const what of inTheWay(apps, worker, await hostFor(cf, worker))) missing.push(`${what}: put that right in Zero Trust, Access controls, Applications`);
    }
  }
  if (missing.length) throw new Stop(`waiting for ${missing.length === 1 ? 'one thing' : `${missing.length} things`}. Nothing was created. Put ${missing.length === 1 ? 'it' : 'them all'} right, then run this again:\n${missing.map(m => `  - ${m}`).join('\n')}`);
  return { cf, org: seen['access/organizations'], pin: seen['access/identity_providers'].find(p => p.type === 'onetimepin') };
}

/** The secrets without the blanks a paste can leave around them. Only blanks is nothing. The log says which, never what. */
function trimmed(env) {
  const names = [...COPIED, 'CLOUDFLARE_PROVISION_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'].filter(n => env[n] && env[n] !== env[n].trim());
  const clean = { ...env, ...Object.fromEntries(names.map(n => [n, env[n].trim()])) };
  // GitHub hides what was saved, blanks and all; without them it is another text.
  for (const n of names) hide(clean[n]);
  if (names.length) say(`Blanks around these were left out: ${names.join(', ')}`);
  return clean;
}

export async function provision({ connect, env: given, putSecrets }) {
  const env = trimmed(given);
  for (const n of COPIED) hide(env[n]);
  const { cf, org, pin } = await lookFirst({ connect, env });
  hide(org.auth_domain);

  /** Finds a row by name, or creates it. Two rows with one name means someone else made one: stop, do not guess. */
  const ensure = async (what, p, name, body) => {
    const found = (await cf.list(p)).filter(r => r.name === name);
    if (found.length > 1) throw new Stop(`there are ${found.length} of ${what} called ${name}: remove the wrong one in the dashboard`);
    if (found[0]) { say(`exists   ${what} ${name}`); return { row: found[0], created: false }; }
    const row = await cf.request('POST', p, body);
    say(`created  ${what} ${name}`);
    return { row, created: true };
  };
  /** The same, then makes an existing row match. */
  const ensureExact = async (what, p, body) => {
    const { row, created } = await ensure(what, p, body.name, body);
    return created ? row : cf.request('PUT', `${p}/${row.id}`, body);
  };

  const owner = await ensureExact('Access policy', 'access/policies', { name: 'pentad owner', decision: 'allow', include: [{ email: { email: env.OWNER_EMAIL } }], exclude: [], require: [], session_duration: '24h' });

  const missing = COPIED.filter(n => !env[n]);
  let noPass = null;
  for (const target of TARGETS) {
    const names = namesFor(target);
    const host = await hostFor(cf, names.worker);
    say(`\n${target}`);

    // An account can be refused service tokens. All the rest is still made, and /api/health then lets in the Owner alone.
    let token = null;
    try { ({ row: token } = await ensure('service token', 'access/service_tokens', names.healthToken, { name: names.healthToken, duration: '8760h' })); } catch (e) {
      if (!refused(e)) throw e;
      noPass = e.message;
      say(`waiting  service token ${names.healthToken}`);
    }
    // Its secret is shown once, here, and is not kept: the health gate asks for a fresh one each time (ADR-014).
    hide(token?.client_secret, token?.client_id);
    const ci = token && await ensureExact('Access policy', 'access/policies', { name: names.healthToken, decision: 'non_identity', include: [{ service_token: { token_id: token.id } }], exclude: [], require: [] });

    const want = accessApps(names.worker, host);
    const app = ({ name, uris }, policies) => ({
      name, type: 'self_hosted', domain: uris[0], destinations: uris.map(uri => ({ type: 'public', uri })),
      policies: policies.map((p, k) => ({ id: p.id, precedence: k + 1 })),
      allowed_idps: [pin.id], auto_redirect_to_identity: false, session_duration: '24h', app_launcher_visible: false,
      http_only_cookie_attribute: true, same_site_cookie_attribute: 'lax',
    });
    const main = await ensureExact('Access application', 'access/apps', app(want.main, [owner]));
    const health = await ensureExact('Access application', 'access/apps', { ...app(want.health, ci ? [ci, owner] : [owner]), service_auth_401_redirect: true });
    const problems = accessProblems(await readApps(cf), names.worker, host, { pass: Boolean(token), pin: pin.id });
    if (problems.length) throw new Stop(`Access is not right, so nothing more was created: ${problems.join('; ')}`);

    await ensure('D1 database', 'd1/database', names.database, { name: names.database });
    const { buckets } = await cf.request('GET', 'r2/buckets?per_page=1000');
    if (buckets.some(b => b.name === names.bucket)) say(`exists   R2 bucket ${names.bucket}`);
    else { await cf.request('POST', 'r2/buckets', { name: names.bucket }); say(`created  R2 bucket ${names.bucket}`); }

    const secrets = { ACCESS_TEAM_DOMAIN: org.auth_domain, ACCESS_AUD: main.aud, ACCESS_HEALTH_AUD: health.aud, ...(token && { ACCESS_HEALTH_CLIENT_ID: token.client_id }) };
    for (const n of COPIED) if (env[n] && (target === 'production' || !PRODUCTION_ONLY.includes(n))) secrets[n] = env[n];
    hide(main.aud, health.aud);
    putSecrets(target, secrets, env);
    say(`set      ${Object.keys(secrets).length} Worker secrets: ${Object.keys(secrets).join(', ')}`);
  }
  if (missing.length) say(`\n::warning::waiting for Actions secrets: ${missing.join(', ')}. Add them, then run this again.`);
  if (noPass) say(`\n::warning::waiting for the health check's pass: ${noPass}. Everything else is made, and every page, /api/health included, lets in the Owner alone. The Owner finishes Zero Trust's set-up in the dashboard, or gives the token "Access: Service Tokens", Edit; then run this again. Until then the health check does not pass and nothing is deployed.`);
  return { missing, waiting: noPass ? ['health check'] : [] };
}

/** Hands the values to Wrangler on its standard input, so they are never on a command line or on disk. */
function putSecrets(target, secrets, env) {
  const { status, stderr } = spawnSync('pnpm', ['exec', 'wrangler', 'secret', 'bulk', '--env', target], { cwd: path.join(root, 'services/worker'), env: { ...env, CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_PROVISION_TOKEN }, input: JSON.stringify(secrets), encoding: 'utf8' });
  if (status !== 0) throw new Error(`wrangler could not set the secrets for ${target}: ${(stderr.match(/code: \d+/) ?? ['no code'])[0]}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await run(() => provision({ connect: env => client(env, fetch, 'CLOUDFLARE_PROVISION_TOKEN'), env: process.env, putSecrets }));
}
