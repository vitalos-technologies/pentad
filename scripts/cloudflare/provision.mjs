#!/usr/bin/env node
// Creates what Pentad needs in Cloudflare, for preview and production, and can be run any number of times: it looks for
// each thing by name and creates or corrects it. It never deletes anything. Started by hand from the `provision`
// workflow. Order matters: Access is in place before a Worker of that name exists (FND-004, ADR-014).
// It prints names only. Token permissions it needs: KICKOFF.md section 1.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS, Stop, accessApps, accessProblems, client, hide, hostFor, namesFor, redact, root, run } from './lib.mjs';

/** Secrets the Worker holds, copied from the `pentad` environment's secrets of the same name. */
export const COPIED = ['OWNER_EMAIL', 'SEC_CONTACT_EMAIL', 'ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY', 'COINGECKO_API_KEY'];

/** Keys that can place an order or spend money go to production alone; preview runs on the fake broker. */
const PRODUCTION_ONLY = ['ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'];

const say = text => console.log(redact(text));

export async function provision({ cf, env, putSecrets }) {
  if (env.HEALTH_TOKEN_APPROVED !== 'true') throw new Stop('waiting: the Owner\'s yes to the health check\'s service token (ADR-014). Nothing was created.');
  if (!env.OWNER_EMAIL) throw new Stop('waiting: OWNER_EMAIL not set (KICKOFF.md section 1). Nothing was created.');
  for (const n of COPIED) hide(env[n]);

  let org;
  try { org = await cf.request('GET', 'access/organizations'); } catch (e) { if (e.status !== 404) throw e; }
  if (!org?.auth_domain) throw new Stop('waiting: Zero Trust is not turned on for this Cloudflare account. The Owner chooses the free plan once at https://one.dash.cloudflare.com, then runs this again. Nothing was created.');
  hide(org.auth_domain);
  const pin = (await cf.list('access/identity_providers')).find(p => p.type === 'onetimepin');
  if (!pin) throw new Stop('waiting: the one-time code sign-in is off. The Owner adds "One-time PIN" under Zero Trust, Integrations, Identity providers, Add new identity provider, then runs this again. Nothing was created.');

  /** Finds a row by name, or creates it. Two rows with one name means someone else made one: stop, do not guess. */
  const ensure = async (what, p, name, body) => {
    const found = (await cf.list(p)).filter(r => r.name === name);
    if (found.length > 1) throw new Stop(`there are ${found.length} ${what}s called ${name}: remove the wrong one in the dashboard`);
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
  for (const target of TARGETS) {
    const names = namesFor(target);
    const host = await hostFor(cf, names.worker);
    say(`\n${target}`);

    const { row: token } = await ensure('service token', 'access/service_tokens', names.healthToken, { name: names.healthToken, duration: '8760h' });
    // Its secret is shown once, here, and is not kept: the health gate asks for a fresh one each time (ADR-014).
    hide(token.client_secret, token.client_id);
    const ci = await ensureExact('Access policy', 'access/policies', { name: names.healthToken, decision: 'non_identity', include: [{ service_token: { token_id: token.id } }], exclude: [], require: [] });

    const want = accessApps(names.worker, host);
    const app = ({ name, uris }, policies) => ({
      name, type: 'self_hosted', domain: uris[0], destinations: uris.map(uri => ({ type: 'public', uri })),
      policies: policies.map((p, k) => ({ id: p.id, precedence: k + 1 })),
      allowed_idps: [pin.id], auto_redirect_to_identity: false, session_duration: '24h', app_launcher_visible: false,
      http_only_cookie_attribute: true, same_site_cookie_attribute: 'lax',
    });
    const main = await ensureExact('Access application', 'access/apps', app(want.main, [owner]));
    const health = await ensureExact('Access application', 'access/apps', { ...app(want.health, [ci, owner]), service_auth_401_redirect: true });
    const problems = accessProblems(await cf.list('access/apps'), names.worker, host);
    if (problems.length) throw new Stop(`Access is not right, so nothing more was created: ${problems.join('; ')}`);

    await ensure('D1 database', 'd1/database', names.database, { name: names.database });
    const { buckets } = await cf.request('GET', 'r2/buckets?per_page=1000');
    if (buckets.some(b => b.name === names.bucket)) say(`exists   R2 bucket ${names.bucket}`);
    else { await cf.request('POST', 'r2/buckets', { name: names.bucket }); say(`created  R2 bucket ${names.bucket}`); }

    const secrets = { ACCESS_TEAM_DOMAIN: org.auth_domain, ACCESS_AUD: main.aud, ACCESS_HEALTH_AUD: health.aud, ACCESS_HEALTH_CLIENT_ID: token.client_id };
    for (const n of COPIED) if (env[n] && (target === 'production' || !PRODUCTION_ONLY.includes(n))) secrets[n] = env[n];
    hide(main.aud, health.aud);
    putSecrets(target, secrets);
    say(`set      ${Object.keys(secrets).length} Worker secrets: ${Object.keys(secrets).join(', ')}`);
  }
  if (missing.length) say(`\n::warning::waiting for Actions secrets: ${missing.join(', ')}. Add them, then run this again.`);
  return { missing };
}

/** Hands the values to Wrangler on its standard input, so they are never on a command line or on disk. */
function putSecrets(target, secrets) {
  const { status, stderr } = spawnSync('pnpm', ['exec', 'wrangler', 'secret', 'bulk', '--env', target], { cwd: path.join(root, 'services/worker'), env: { ...process.env, CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_PROVISION_TOKEN }, input: JSON.stringify(secrets), encoding: 'utf8' });
  if (status !== 0) throw new Error(`wrangler could not set the secrets for ${target}: ${(stderr.match(/code: \d+/) ?? ['no code'])[0]}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await run(() => provision({ cf: client(process.env, fetch, 'CLOUDFLARE_PROVISION_TOKEN'), env: process.env, putSecrets }));
}
