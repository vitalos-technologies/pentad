// Shared by the Cloudflare scripts. No dependencies. The logs of this repository are public (ADR-013), so nothing here
// prints an id, an address, an email or a value: only names from services/worker/wrangler.jsonc.
import { Buffer } from 'node:buffer';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TARGETS = ['preview', 'production'];
export const UA = 'pentad-gate/1.0';

/** wrangler.jsonc as an object. Its comments sit on lines of their own. */
export const readConfig = () => JSON.parse(fs.readFileSync(path.join(root, 'services/worker/wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));

/** The names one environment uses, from the same file Wrangler deploys. */
export function namesFor(target, config = readConfig()) {
  const env = config.env[target];
  if (!env) throw new Error(`no environment called ${target}`);
  return { worker: env.name, database: env.d1_databases[0].database_name, bucket: env.r2_buckets[0].bucket_name, healthToken: `${env.name}-health`, workflows: (env.workflows ?? []).map(w => w.name) };
}

const hidden = new Set();
/** Keeps a value out of this process's messages and, in Actions, out of every later line of the job's log. */
export function hide(...values) {
  for (const v of values) {
    if (!v || hidden.has(v)) continue;
    hidden.add(v);
    if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${v}`);
  }
}
export const redact = text => [...hidden].reduce((t, v) => t.split(v).join('***'), String(text));

export class Stop extends Error {}
export class Overtaken extends Stop {}

/** The second lock on a deploy; the first is in the workflow. A run that was overtaken deploys nothing, and
 *  says so with an error of its own kind: it is no fault, and it never counts as proved (scripts/lanes.mjs). */
export function assertMayDeploy({ expected, building, newest }) {
  if (expected !== true) throw new Stop('not deployed: .github/deploy-expected does not allow it here');
  const now = newest();
  if (!/^[0-9a-f]{40}$/.test(now ?? '')) throw new Stop('not deployed: the newest commit on main could not be read');
  if (building !== now) throw new Overtaken('not deployed: main has moved on, and the run for its newest commit deploys instead');
}

/** A Cloudflare API client for one account, and for `zones/<id>/...`. `request(method, path, body)` returns `result`, or throws with codes only. */
export function client(env = process.env, fetcher = fetch, tokenName = 'CLOUDFLARE_API_TOKEN') {
  const missing = [tokenName, 'CLOUDFLARE_ACCOUNT_ID'].filter(n => !env[n]);
  if (missing.length) throw new Stop(`waiting: ${missing.join(' and ')} not set (KICKOFF.md section 1)`);
  hide(env[tokenName], env.CLOUDFLARE_ACCOUNT_ID);
  const whole = async (method, p, body) => {
    const what = `${method} ${p.split('?')[0].replace(/[0-9a-f-]{32,36}/g, '<id>')}`;
    const ask = () => fetcher(`https://api.cloudflare.com/client/v4/${p.startsWith('zones/') ? '' : `accounts/${env.CLOUDFLARE_ACCOUNT_ID}/`}${p}`, {
      method,
      headers: { authorization: `Bearer ${env[tokenName]}`, 'content-type': 'application/json', 'user-agent': UA },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(60_000), // without an end a job waits until GitHub stops it, and then says nothing
      // Cut off in the middle of its answer it has given none. A network error can quote the address, and the account's id is in it.
    }).then(async r => ({ ok: r.ok, status: r.status, text: await r.text() })).catch(() => null);
    let res = await ask();
    // Cloudflare busy for a moment is no reason to stop. Only a question is asked again: a write may have worked all the same.
    for (let tries = 1; tries < 3 && method === 'GET' && (!res || [502, 503, 504].includes(res.status)); tries++) {
      await new Promise(done => setTimeout(done, Number(process.env.PAUSE ?? 5) * 1000));
      res = await ask();
    }
    if (!res) throw new Error(`Cloudflare could not be reached for ${what}: no answer`);
    let answer = {};
    try { answer = JSON.parse(res.text); } catch { /* no JSON: judged by its status */ }
    if (!res.ok || answer.success === false) {
      // Cloudflare's own message can quote what was sent, so only its number is shown.
      const err = new Error(`Cloudflare refused ${what}: HTTP ${res.status}, code ${(answer.errors ?? []).map(e => e?.code).filter(Number.isInteger).join(', ') || 'none'}`);
      err.status = res.status;
      throw err;
    }
    return answer;
  };
  const request = async (method, p, body) => (await whole(method, p, body)).result;
  /** Every row of a list. Some lists ignore paging and some cap it, so it reads until a page brings nothing new. */
  const list = async p => {
    const rows = new Map();
    for (let page = 1; ; page++) {
      const before = rows.size;
      for (const r of await request('GET', `${p}?page=${page}&per_page=100`)) rows.set(r.id ?? r.uuid, r);
      if (rows.size === before) return [...rows.values()];
    }
  };
  /** A file from R2 as bytes, or null when it is not there. */
  const object = async (bucket, key) => {
    const res = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${bucket}/objects/${key}`, { headers: { authorization: `Bearer ${env[tokenName]}`, 'user-agent': UA } }).catch(() => { throw new Error('Cloudflare could not be reached for a file in R2: no answer'); });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Cloudflare refused a file in R2: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  /** Every key in R2 that begins so. */
  const objects = async (bucket, prefix) => {
    const keys = [];
    for (let cursor = ''; ;) {
      const p = `r2/buckets/${bucket}/objects?per_page=1000&prefix=${encodeURIComponent(prefix)}${cursor && `&cursor=${encodeURIComponent(cursor)}`}`;
      const { result, result_info: info } = await whole('GET', p);
      if (!Array.isArray(result)) throw new Error('Cloudflare gave no list of the files in R2');
      keys.push(...result.map(o => o.key));
      if (!info?.is_truncated) return keys;
      if (!info.cursor || info.cursor === cursor) throw new Error('Cloudflare gave only a part of the list of files in R2');
      cursor = info.cursor;
    }
  };
  return { request, list, object, objects };
}

/** The Worker's address. Hidden, because the workers.dev name belongs to the account and not to this project. */
export async function hostFor(cf, worker) {
  const { subdomain } = (await cf.request('GET', 'workers/subdomain')) ?? {};
  if (!subdomain) throw new Stop('this Cloudflare account has no workers.dev address yet: open Workers & Pages once in the dashboard');
  hide(subdomain);
  return `${worker}.${subdomain}.workers.dev`;
}

/** An address of a Worker's own, beside the one Cloudflare gives it. The Owner adds it in the dashboard, after Access covers it (docs/80-runbook.md). */
export const OWN = { pentad: 'pentad.vitalos.co.uk' };

/**
 * The addresses one environment answers on now, the best one last. Cloudflare's own counts until `workers_dev` is false. Ours
 * counts from the moment its name is known: before that nobody can reach it. A question that got no answer is no "not known".
 */
export async function addresses(cf, target, { config = readConfig(), lookup = dns.lookup } = {}) {
  const { worker } = namesFor(target, config), host = await hostFor(cf, worker), own = OWN[worker], open = config.env[target].workers_dev !== false;
  const known = own && await lookup(own).then(() => true, e => { if (['ENOTFOUND', 'ENODATA'].includes(e?.code)) return false; throw new Error(`could not tell whether ${own} is there yet`); });
  if (!open && !known) throw new Stop(`${worker} has no address: Cloudflare's is switched off, and ${own ?? 'one of its own'} is not there`);
  return { host, own, used: [...(open ? [host] : []), ...(known ? [own] : [])] };
}

/**
 * What Access must hold for one environment, given its address at Cloudflare (ADR-014). Two applications: everything, and health.
 * Both cover the Worker's own address from the start, and Cloudflare's for good, also when it is switched off.
 */
export const accessApps = (worker, host) => ({
  main: { name: `${worker}`, uris: [host, `*-${host}`, ...(OWN[worker] ? [OWN[worker]] : [])] },
  health: { name: `${worker} health`, uris: [host, ...(OWN[worker] ? [OWN[worker]] : [])].map(h => `${h}/api/health`) },
});

// An application can name its addresses in three places, and with a scheme or a port. All of them count.
const plain = uri => uri.toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^([^/]*?):\d+(?=\/|$)/, '$1').replace(/\/+$/, '');
const uris = app => [...new Set([app.domain, ...(app.self_hosted_domains ?? []), ...(app.destinations ?? []).map(d => d.uri)].filter(Boolean).map(plain))].sort();
/** Kinds of destination that name no web address of ours. A hostname application, like ours, always goes before them. */
const ELSEWHERE = ['worker', 'preview_worker', 'all_workers', 'all_preview_workers', 'private', 'via_mcp_server_portal'];
const unreadable = app => (app.destinations ?? []).some(d => (d.type === 'public' ? !d.uri : !ELSEWHERE.includes(d.type)));
const one = (rules, kind) => Array.isArray(rules) && rules.length === 1 && Object.keys(rules[0]).length === 1 && Boolean(rules[0][kind]);
const narrow = p => !(p.exclude ?? []).length && !(p.require ?? []).length;
const ownerOnly = p => p.decision === 'allow' && one(p.include, 'email') && narrow(p);
const tokenOnly = p => p.decision === 'non_identity' && one(p.include, 'service_token') && narrow(p);

/** Anything on an application that lets a request past its policies: a public path, or an unchecked preflight. */
const hasHole = app => Boolean(app.options_preflight_bypass) || (app.destinations ?? []).some(d => d.type !== 'public' || (d.overrides ?? []).length > 0);
/** An address without its scheme, its port and its path. */
export const hostOf = uri => plain(uri).split('/')[0];
/** Whether an address with its wildcards, an Access one or a route's, covers this host on any path. */
export const matches = (uri, host) => new RegExp(`^${hostOf(uri).split('*').map(t => t.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i').test(host);
/** The same for a Worker's address, a preview address of it, and one of its own. */
const covers = (uri, host, own) => matches(uri, host) || matches(uri, `x-${host}`) || Boolean(own && matches(uri, own));

/**
 * What stands in the way before our applications are made, or beside them after: another application on one of our
 * addresses, by name or by wildcard, could be more specific than ours and let someone in. (One made for a whole Worker
 * or the whole account is always less specific than ours.) Our own names are told; another application's never is.
 */
export function inTheWay(apps, worker, host) {
  const ours = Object.values(accessApps(worker, host));
  const problems = [];
  for (const a of apps) {
    const own = ours.find(w => w.name === a.name);
    if (unreadable(a)) problems.push('an Access application has a destination this check cannot read');
    if (own && uris(a).some(u => !own.uris.includes(u))) problems.push(`an Access application called ${a.name} covers an address that is not ours`);
    if (!own && uris(a).some(u => covers(u, host, OWN[worker]))) problems.push(`another Access application also covers ${worker}`);
  }
  for (const w of ours) if (apps.filter(a => a.name === w.name).length > 1) problems.push(`there is more than one Access application called ${w.name}`);
  return [...new Set(problems)];
}

/** Every Access application with its policies' rules. Cloudflare may list a reusable policy by its id alone. */
export async function readApps(cf) {
  const apps = await cf.list('access/apps');
  if (apps.every(a => (a.policies ?? []).every(p => p.include))) return apps;
  const rules = new Map((await cf.list('access/policies')).map(p => [p.id, p]));
  return apps.map(a => ({ ...a, policies: (a.policies ?? []).map(p => (p.include ? p : rules.get(p.id ?? p) ?? p)) }));
}

/**
 * Why Access is not safe to deploy behind, or an empty list. Read from what Cloudflare says, not from what we sent.
 * `pass: false` is for provisioning alone, when Cloudflare refused the health check's service token: the health
 * application must then let in the Owner and nobody else. A deploy always wants the token.
 * `pin` is the id of the one-time code sign-in. A deploy may not read it, and checks that there is one method and no more:
 * an application that names none offers every method the account has.
 */
export function accessProblems(apps, worker, host, { pass = true, pin } = {}) {
  const want = accessApps(worker, host);
  const covered = (app, all) => uris(app).join() === [...all].sort().join();
  const problems = [];
  const main = apps.find(a => a.name === want.main.name);
  const health = apps.find(a => a.name === want.health.name);
  if (!main) problems.push(`Access has no application for ${worker}`);
  else {
    if (!covered(main, want.main.uris)) problems.push(`the Access application for ${worker} does not cover exactly its addresses and its preview addresses`);
    const p = main.policies ?? [];
    if (p.length !== 1 || !ownerOnly(p[0])) problems.push(`the Access application for ${worker} must have one policy that allows one email`);
  }
  if (!health) problems.push(`Access has no health application for ${worker}`);
  else {
    if (!covered(health, want.health.uris)) problems.push(`the health application for ${worker} must cover /api/health and nothing else`);
    const p = health.policies ?? [];
    if (p.length !== (pass ? 2 : 1) || !p.some(ownerOnly) || (pass && !p.some(tokenOnly))) problems.push(`the health application for ${worker} must allow one email${pass ? ' and one service token' : ''}, nothing else`);
  }
  for (const a of [main, health]) {
    const ways = a?.allowed_idps ?? [];
    if (a && (ways.length !== 1 || (pin && ways[0] !== pin))) problems.push(`the Access application ${a.name} must have One-time PIN as its only way to sign in`);
  }
  for (const a of [main, health]) if (a && hasHole(a)) problems.push(`the Access application ${a.name} lets some requests past its policies`);
  problems.push(...inTheWay(apps, worker, host));
  return problems;
}

/** Runs a script's main function: a Stop is a plain message, anything else is redacted. Never a stack with values in it. */
export async function run(main) {
  try { await main(); } catch (e) {
    // On the same output as the lines before it, or a log can show it above them.
    console.log(redact(e instanceof Stop ? e.message : `failed: ${e.message}`));
    process.exit(1);
  }
}
