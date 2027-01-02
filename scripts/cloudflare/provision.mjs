#!/usr/bin/env node
// Creates what Pentad needs in Cloudflare, for preview and production, and can be run any number of times: it looks for
// each thing by name and creates or corrects it. It never deletes anything. Started by hand from the `provision`
// workflow. Order matters: Access is in place before a Worker of that name exists (FND-004, ADR-014).
// It prints names only. Token permissions it needs: KICKOFF.md section 1.
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS, Stop, accessApps, accessProblems, client, hide, hostFor, inTheWay, namesFor, readApps, readConfig, redact, root, run } from './lib.mjs';
import { objects } from './r2.mjs';

/** Secrets the Worker holds, copied from the `pentad` environment's secrets of the same name. */
export const COPIED = ['OWNER_EMAIL', 'SEC_CONTACT_EMAIL', 'ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY', 'COINGECKO_API_KEY', 'BLS_API_KEY'];

/** Keys that can place an order or spend money go to production alone; preview runs on the fake broker. */
export const PRODUCTION_ONLY = ['ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'];

/** What can be seen of two keys without asking anybody: a practice key's id begins with PK, a live one's with AK, and the secret is longer. */
export function shapeOf(id, secret) {
  if (/^[PA]K[A-Z0-9]+$/.test(secret) || id.length > secret.length) return 'swapped?';
  if (id.startsWith('AK')) return 'a live key?';
  return id.startsWith('PK') ? 'shape fine' : 'shape not known';
}

/** Why the two Alpaca keys may not go to a Worker, or null. For copy-keys and provision both, so that neither is a way round the other. */
export function pairProblem({ ALPACA_KEY_ID: id, ALPACA_SECRET_KEY: secret }) {
  if (Boolean(id) !== Boolean(secret)) return 'of the two Alpaca keys only one is in GitHub, and they belong together';
  // The log is public: it doesn't say which of the two it is. Nobody else needs to know that a key to real money may lie here.
  return id && ['swapped?', 'a live key?'].includes(shapeOf(id, secret)) ? "the Alpaca keys don't look like a pair for the paper account" : null;
}

const say = text => console.log(redact(text));

const words = text => (text ?? '').split(' ').filter(Boolean);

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

const OWNER_POLICY = 'pentad owner';

/** ADR-018, section 2: whether a passkey has ever existed, and the generation in force. Nobody but this script makes it. */
export const PASSKEYS = 'passkeys/state.json';
export const NO_PASSKEY_YET = `${JSON.stringify({ passkey_has_existed: 'no', generation: 1 }, null, 2)}\n`;

/**
 * Writes the object once, and never over one that is there. If it is gone while the database already has our tables,
 * somebody took it away or put an older database back: a new one would say "none yet, generation 1", and old passkeys
 * would count again. So it is made only beside a database that is still empty: provision first, migrations after.
 */
async function writePasskeyState({ cf, store, names, database }) {
  const where = `${names.bucket} ${PASSKEYS}`;
  if (await store.there(names.bucket, PASSKEYS)) { say(`exists   R2 object ${where}, left as it is`); return; }
  const answer = await cf.request('POST', `d1/database/${database.uuid}/query`, { sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 4) <> '_cf_' AND substr(name, 1, 7) <> 'sqlite_'" });
  // Only a plain yes with a list in it counts: a failure inside an answer must not read as "no tables".
  if (!Array.isArray(answer) || answer.length !== 1 || answer[0]?.success !== true || !Array.isArray(answer[0].results)) throw new Stop(`could not tell whether the database ${names.database} is still empty, so ${where} was not written. Run this again`);
  if (answer[0].results.length) throw new Stop(`R2 object ${where} is missing, and the database ${names.database} already has tables. It is not made again by itself: read docs/80-runbook.md, "The passkey state is gone"`);
  say(await store.createOnce(names.bucket, PASSKEYS, NO_PASSKEY_YET) ? `created  R2 object ${where}` : `exists   R2 object ${where}, left as it is`);
}

/** What is written under `journal/`, the manifests (JRN-003), can be neither overwritten nor deleted, by the Worker's own code either. */
export const JOURNAL_LOCK = { id: 'pentad-journal', enabled: true, prefix: 'journal/', condition: { type: 'Indefinite' } };

/**
 * Puts the lock on a bucket, or puts it right if somebody loosened it. Cloudflare takes the whole list of rules at once, so
 * every other rule is sent back as it was. Only the Owner lifts it: R2, the bucket, Settings.
 */
async function lockJournal(cf, bucket) {
  const at = `r2/buckets/${bucket}/lock`, same = r => r?.enabled === true && r.prefix === JOURNAL_LOCK.prefix && r.condition?.type === 'Indefinite';
  const read = async () => {
    const answer = await cf.request('GET', at), rules = answer?.rules ?? (answer && !Object.keys(answer).length ? [] : null);
    if (!Array.isArray(rules)) throw new Error('the list of locks could not be read');
    return rules;
  };
  const rules = await read(), ours = rules.find(r => r.id === JOURNAL_LOCK.id);
  if (same(ours)) return 'exists  ';
  await cf.request('PUT', at, { rules: [...rules.filter(r => r.id !== JOURNAL_LOCK.id), JOURNAL_LOCK] });
  if (!same((await read()).find(r => r.id === JOURNAL_LOCK.id))) throw new Error('the lock was sent and is not in the list');
  return ours ? 'put right' : 'created ';
}

/**
 * Makes the Workflows, because the deploy token may not. A Workflow belongs to code that is up, so before the first deploy of a
 * Worker there is nothing to make. It sends what Wrangler sends at a deploy, for one that is there as well.
 */
async function makeWorkflows(cf, target) {
  const { name: worker, workflows } = readConfig().env[target];
  const { bindings } = await cf.request('GET', `workers/scripts/${worker}/settings`);
  if (!Array.isArray(bindings)) throw new Error('the Worker\'s settings could not be read');
  for (const { name, class_name } of workflows) {
    if (!bindings.some(b => b.type === 'workflow' && b.workflow_name === name)) { say(`not yet  Workflow ${name}: no code that has it is up. Deploy, run this again, then deploy once more`); continue; }
    const there = await cf.request('GET', `workflows/${name}`).then(() => true, e => { if (e.status === 404) return false; throw e; });
    await cf.request('PUT', `workflows/${name}`, { script_name: worker, class_name });
    say(`${there ? 'exists  ' : 'created '} Workflow ${name}`);
  }
}

/** The pair that signs notifications (ALR-002), and the address the push services may ask about it: the app's own, so no email. */
export const PUSH = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];

/** A new P-256 pair as Web Push wants it: the public point as 65 plain bytes and the private number as 32, in base64url. */
export function pushPair() {
  const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  return { VAPID_PUBLIC_KEY: Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('base64url'), VAPID_PRIVATE_KEY: d };
}

/**
 * The pair for a Worker that has none, or nothing. It is made once and never replaced: with another pair every phone would
 * have to turn its alerts on again. Two answers are not believed: a list without the secret every run sets, because a token
 * without the right can be shown an empty one, and "not found" for a Worker that is in the list of Workers.
 */
async function pushSecrets({ cf, worker, host }) {
  const names = await cf.request('GET', `workers/scripts/${worker}/secrets`).then(rows => rows.map(r => r.name), e => { if (e.status === 404) return null; throw e; });
  if (names ? !names.includes('OWNER_EMAIL') : (await cf.list('workers/scripts')).some(w => w.id === worker)) throw new Stop(`could not tell whether ${worker} already has the notification keys, so its secrets were not set. Run this again`);
  const there = PUSH.filter(n => names?.includes(n));
  if (there.length === PUSH.length) { say(`exists   notification keys of ${worker}, left as they are`); return {}; }
  if (there.length) throw new Stop(`${worker} has only ${there.join(' and ')} of the notification keys. They are not made again by themselves: read docs/80-runbook.md, "The notification keys are incomplete"`);
  const pair = pushPair();
  hide(pair.VAPID_PRIVATE_KEY, pair.VAPID_PUBLIC_KEY);
  return { ...pair, VAPID_SUBJECT: `https://${host}` };
}

/**
 * What the account already holds under our names, and why the run must not go on with it. Our Access application is
 * always made before our database, bucket and Worker, so one of those without it is somebody else's, and would be given
 * our secrets or our data. It prints our own names, which are public, and never another project's.
 */
async function alreadyThere(cf, subdomain, onRecord) {
  const problems = [], here = [], unread = [], empty = [];
  const read = async (kind, ask, silent) => {
    try {
      const rows = await ask();
      if (silent && !rows.length) empty.push(kind);
      return rows;
    } catch { unread.push(kind); return null; }
  };
  const [workers, databases, buckets, apps, policies, tokens] = await Promise.all([
    read('Worker', () => cf.list('workers/scripts'), true),
    read('D1 database', () => cf.list('d1/database')),
    read('R2 bucket', async () => (await cf.request('GET', 'r2/buckets?per_page=1000')).buckets),
    read('Access application', () => cf.list('access/apps'), true),
    read('Access policy', () => cf.list('access/policies'), true),
    read('service token', () => cf.list('access/service_tokens'), true),
  ]);
  // Is this the account it should be? Said without a name or a number, because this log is public.
  say(`More than ten Workers in this account: ${workers?.length ? (workers.length > 10 ? 'yes' : 'no') : 'could not tell'} (expected: yes)`);
  if (!workers?.length) problems.push('the list of Workers could not be read, so it cannot be ruled out that another project has one of our names: the token needs "Workers", Admin');

  const note = (kind, rows, name) => { const is = (rows ?? []).some(r => (r.name ?? r.id) === name); if (is) here.push(`${kind} ${name}`); return is; };
  note('Access policy', policies, OWNER_POLICY);
  for (const target of TARGETS) {
    const names = namesFor(target);
    const ours = Object.values(accessApps(names.worker, '')).map(a => note('Access application', apps, a.name))[0];
    note('Access policy', policies, names.healthToken);
    note('service token', tokens, names.healthToken);
    for (const [kind, rows, name] of [['Worker', workers, names.worker], ['D1 database', databases, names.database], ['R2 bucket', buckets, names.bucket]]) {
      // What we once deployed there is ours, also when somebody took the application away: then it has to be made again.
      if (note(kind, rows, name) && apps && !ours && !onRecord.includes(target)) problems.push(`${kind} ${name} already exists, and no Access application of ours that would have come before it, so it is not ours. Look at it in the dashboard, and rename or remove it only if you know what it is`);
    }
    if (apps && subdomain) for (const what of inTheWay(apps, names.worker, await hostFor(cf, names.worker))) problems.push(`${what}: put that right in Zero Trust, Access controls, Applications`);
  }
  say(`Already there under our names: ${here.join(', ') || 'none'}`);
  if (unread.length) say(`  could not be read: ${unread.join(', ')}`);
  if (empty.length) say(`  the list was empty, which proves nothing: ${empty.join(', ')}`);
  return { problems, unread };
}

/** A token without the right can be given an empty list here instead of a refusal, so an empty one proves nothing. */
const SILENT = ['access/apps', 'access/policies', 'access/service_tokens', 'access/identity_providers'];

/**
 * Everything that is missing, found before anything is created and told in one go, so that the Owner puts it right once.
 * It only reads, and says for each permission whether it could read, was refused or could not tell. Reading does not
 * prove that the token may also make things: that shows when the first is made.
 */
async function lookFirst({ connect, env, openStore }) {
  const missing = [];
  if (env.HEALTH_TOKEN_APPROVED !== 'true') missing.push('the Owner\'s yes to the health check\'s service token (ADR-014): tick the box when starting this');
  if (!env.OWNER_EMAIL) missing.push('OWNER_EMAIL is not set (KICKOFF.md section 1, step 5)');
  let cf;
  try { cf = connect(env); } catch (e) { if (!(e instanceof Stop)) throw e; missing.push(e.message.replace(/^waiting: /, '')); }
  const seen = {};
  let store = null;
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
    if (found.every(p => p.state === 'refused')) missing.push('Cloudflare refused CLOUDFLARE_PROVISION_TOKEN for everything: it has none of the permissions, it has expired (it lasts a day), or CLOUDFLARE_ACCOUNT_ID is another account\'s. Make a new token with every permission in KICKOFF.md');
    else for (const p of found.filter(x => x.no && !x.optional)) missing.push(p.state === 'refused' ? `the token was refused "${p.name}", ${p.level}${p.or ? `, or ${p.or}` : ''} (${p.no.message.split(': ').at(-1)})` : `could not tell whether the token has "${p.name}", ${p.level}: Cloudflare did not answer properly. Run this again`);
    if (!found.at(-1).no) {
      if (!seen['access/organizations']?.auth_domain) missing.push('Zero Trust is not turned on for this Cloudflare account: the Owner opens https://one.dash.cloudflare.com, chooses the free plan and finishes its set-up');
      if (found.at(-1).empty) missing.push('no way to sign in is listed: either One-time PIN is off (Zero Trust, Integrations, Identity providers, Add new identity provider), or the token may not see it ("Access: Organizations, Identity Providers, and Groups", Read)');
      else if (!seen['access/identity_providers'].some(p => p.type === 'onetimepin')) missing.push('the one-time code sign-in is off: the Owner adds One-time PIN under Zero Trust, Integrations, Identity providers, Add new identity provider');
    }
    if (found[0].state === 'read' && !seen['workers/subdomain']?.subdomain) missing.push('this account has no workers.dev address yet: the Owner opens Workers & Pages once in the dashboard');
    if (!found.every(p => p.state === 'refused')) {
      const { problems, unread } = await alreadyThere(cf, seen['workers/subdomain']?.subdomain, words(env.ON_RECORD));
      missing.push(...problems);
      // Read a moment ago and not now: without these lists nobody can say what is ours. A service token may be missing.
      const lost = unread.filter(kind => kind !== 'service token');
      if (!missing.length && lost.length) missing.push(`could not read these lists a second time: ${lost.join(', ')}. Run this again`);
    }
  }
  if (cf) {
    // It says where it is, and never what is in it. Not there yet is no reason to stop.
    try { store = await openStore(cf, env); } catch (e) {
      missing.push(`the token's own id could not be read (${e.message.split(': ').at(-1)}), and without it R2 cannot be written safely: it has to be an account token, made under Manage account, Account API tokens, and not one from My Profile`);
    }
    for (const { bucket } of TARGETS.map(t => namesFor(t))) {
      const is = store && await store.there(bucket, PASSKEYS).catch(() => null);
      say(`R2 object ${bucket} ${PASSKEYS}: ${is ? 'there' : is === false ? 'not there' : 'could not tell'}`);
    }
  }
  if (missing.length) throw new Stop(`waiting for ${missing.length === 1 ? 'one thing' : `${missing.length} things`}. Nothing was created. Put ${missing.length === 1 ? 'it' : 'them all'} right, then run this again:\n${missing.map(m => `  - ${m}`).join('\n')}`);
  return { cf, store, org: seen['access/organizations'], pin: seen['access/identity_providers'].find(p => p.type === 'onetimepin') };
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

export async function provision({ connect, env: given, putSecrets, openStore }) {
  const env = trimmed(given);
  for (const n of COPIED) hide(env[n]);
  const wrong = pairProblem(env);
  if (wrong) throw new Stop(`nothing was changed: ${wrong}`);
  const { cf, org, pin, store } = await lookFirst({ connect, env, openStore });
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

  const owner = await ensureExact('Access policy', 'access/policies', { name: OWNER_POLICY, decision: 'allow', include: [{ email: { email: env.OWNER_EMAIL } }], exclude: [], require: [], session_duration: '24h' });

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
      // On, as Cloudflare has it by itself, it sends a browser through every address of the application after the sign-in. One of ours is closed, and there it ends.
      eager_redirect_cookie_setting: false,
    });
    const main = await ensureExact('Access application', 'access/apps', app(want.main, [owner]));
    const health = await ensureExact('Access application', 'access/apps', { ...app(want.health, ci ? [ci, owner] : [owner]), service_auth_401_redirect: true });
    const problems = accessProblems(await readApps(cf), names.worker, host, { pass: Boolean(token), pin: pin.id });
    if (problems.length) throw new Stop(`Access is not right, so nothing more was created: ${problems.join('; ')}`);
    // Nothing is open because of it, but the Owner may not get in. Read from the answer, not from what we sent.
    for (const a of [main, health]) say(a.eager_redirect_cookie_setting === false ? `right    Access application ${a.name}: a sign-in goes straight to the address that was opened` : `look     Access application ${a.name}: Cloudflare does not say that a sign-in goes straight to the address that was opened (docs/80-runbook.md, "Eager redirect cookie")`);

    const { row: database } = await ensure('D1 database', 'd1/database', names.database, { name: names.database });
    const { buckets } = await cf.request('GET', 'r2/buckets?per_page=1000');
    if (buckets.some(b => b.name === names.bucket)) say(`exists   R2 bucket ${names.bucket}`);
    else { await cf.request('POST', 'r2/buckets', { name: names.bucket }); say(`created  R2 bucket ${names.bucket}`); }
    await writePasskeyState({ cf, store, names, database });

    // The code that is live there is not ours (live.mjs), so it gets nothing new. The sign-in above is right again, and with that a deploy goes.
    if (words(env.FOREIGN).includes(target)) { say(`waiting  Worker secrets of ${target}: the live version is not the one we deployed`); continue; }
    const secrets = { ACCESS_TEAM_DOMAIN: org.auth_domain, ACCESS_AUD: main.aud, ACCESS_HEALTH_AUD: health.aud, ...(token && { ACCESS_HEALTH_CLIENT_ID: token.client_id }) };
    for (const n of COPIED) if (env[n] && (target === 'production' || !PRODUCTION_ONLY.includes(n))) secrets[n] = env[n];
    Object.assign(secrets, await pushSecrets({ cf, worker: names.worker, host }));
    hide(main.aud, health.aud);
    putSecrets(target, secrets, env);
    say(`set      ${Object.keys(secrets).length} Worker secrets: ${Object.keys(secrets).join(', ')}`);
  }
  // Last, so that nothing else waits for it.
  const unlocked = [];
  say('');
  for (const { bucket } of TARGETS.map(t => namesFor(t))) {
    try { say(`${await lockJournal(cf, bucket)} lock on ${bucket} ${JOURNAL_LOCK.prefix}`); } catch (e) { unlocked.push(bucket); say(`waiting  lock on ${bucket} ${JOURNAL_LOCK.prefix} (${e.message})`); }
  }
  const noFlows = [];
  for (const target of TARGETS) {
    if (words(env.FOREIGN).includes(target)) continue;
    try { await makeWorkflows(cf, target); } catch (e) { noFlows.push(target); say(`waiting  Workflows of ${target} (${e.message})`); }
  }
  if (noFlows.length) say(`\n::warning::the Workflows are not all made in ${noFlows.join(' and ')}. Everything else is made. Run this again; if it stays, tell the build.`);
  if (unlocked.length) say(`\n::warning::the journal's files are not locked in ${unlocked.join(' and ')}. Everything else is made. Run this again; if it stays, tell the build.`);
  if (missing.length) say(`\n::warning::waiting for Actions secrets: ${missing.join(', ')}. Add them, then run this again.`);
  if (noPass) say(`\n::warning::waiting for the health check's pass: ${noPass}. Everything else is made, and every page, /api/health included, lets in the Owner alone. The Owner finishes Zero Trust's set-up in the dashboard, or gives the token "Access: Service Tokens", Edit; then run this again. Until then the health check does not pass and nothing is deployed.`);
  if (words(env.FOREIGN).length) throw new Stop(`\nThe sign-in is right, and no secret was set for ${words(env.FOREIGN).join(' and ')}, because the live version is not ours. Now run ci by hand, which puts our code back, then run this again (docs/80-runbook.md, "The live version is not ours")`);
  return { missing, waiting: [...(noPass ? ['health check'] : []), ...(unlocked.length ? ['journal lock'] : []), ...(noFlows.length ? ['Workflows'] : [])] };
}

/** Hands the values to Wrangler on its standard input, so they are never on a command line or on disk. `token` is the one it asks Cloudflare with. */
export function putSecrets(target, secrets, env, token = env.CLOUDFLARE_PROVISION_TOKEN) {
  const { status, stderr } = spawnSync('pnpm', ['exec', 'wrangler', 'secret', 'bulk', '--env', target], { cwd: path.join(root, 'services/worker'), env: { ...env, CLOUDFLARE_API_TOKEN: token }, input: JSON.stringify(secrets), encoding: 'utf8' });
  if (status !== 0) throw new Error(`wrangler could not set the secrets for ${target}: ${(stderr.match(/code: \d+/) ?? ['no code'])[0]}`);
}

const openStore = (cf, env) => objects({ cf, account: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_PROVISION_TOKEN });

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await run(() => provision({ connect: env => client(env, fetch, 'CLOUDFLARE_PROVISION_TOKEN'), openStore, env: process.env, putSecrets }));
}
