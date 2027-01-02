#!/usr/bin/env node
// Gate (FND-005, ARC-007): the deployed Worker answers /api/health, has the migrations this code needs and has every secret.
//   node scripts/gate_health.mjs [preview|production]     default: preview
// It signs in with the service token that Access accepts on this one path. The token's secret is made fresh for each
// check, lives only in this process, and replaces the one before it (ADR-014).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stop, UA, addresses, client, hide, namesFor, root, run } from './cloudflare/lib.mjs';

/**
 * The migrations of the code that the database has not had. By name, as pull requests merge in any order: with 0027 applied a missing 0020
 * would not show. A version from before this list, put back by a rollback, tells only its newest.
 */
export const missingMigrations = (body, files) => {
  const newest = files.at(-1);
  return body.migrations ? files.filter(m => !body.migrations.includes(m)) : Number.parseInt(body.migration, 10) >= Number.parseInt(newest, 10) ? [] : [newest];
};

/** What is wrong with a health answer, by name. */
export function healthProblems(body, { migrations, build }) {
  const problems = [...(body.problems ?? [])];
  for (const [name, set] of Object.entries(body.secrets ?? {})) if (!set) problems.push(`secret ${name} is missing`);
  if (!Object.keys(body.secrets ?? {}).length) problems.push('no secrets were reported');
  // Preview is shared, so another branch may have moved it on. Newer is fine: the code before a migration still runs (OPS-012).
  const missing = missingMigrations(body, migrations);
  if (missing.length) problems.push(`the database is without ${missing.join(', ')}`);
  if (build && body.build !== build) problems.push('an older build answered');
  if (body.mode !== 'paper') problems.push('the mode is not paper');
  if (!body.ok && !problems.length) problems.push('it says it is not ok');
  return [...new Set(problems)];
}

/**
 * What only the real thing can show, told and not judged: whether the five-minute cron runs, that last night's try at the lock was made,
 * and the weekly look at the newest export. This log is public (ADR-013), so anything but "it holds" reads the same here, with R2's number for an answer nobody knows. The
 * Owner has the real words in the app and on the phone.
 */
export function alsoSeen(body, now) {
  const ago = at => { const m = Math.round((now - Date.parse(at)) / 60_000); return m < 120 ? `${m} minutes ago` : `${Math.round(m / 60)} hours ago`; };
  const { watched_at: watched, lock, export_check: copy } = body, numbers = [...new Set(String(lock?.why ?? '').match(/\(\d{4,6}\)/g))].join(' ');
  return [
    watched ? `the watchdog looked ${ago(watched)}` : 'the watchdog has not looked yet',
    lock ? `the lock on the journal's files, tried ${ago(lock.at)}: ${lock.state === 'ok' ? 'it holds' : `needs a look: the app, Agents${numbers && ` ${numbers}`}`}` : "the lock on the journal's files has not been tried yet: the night has not come",
    copy ? `the newest export, looked at ${ago(copy.at)}: ${copy.ok === true ? 'it holds' : 'needs a look: the app, Agents'}` : 'the newest export has not been looked at yet: the night has not come',
  ];
}

/** One question. An app that takes it and never answers is an app that doesn't answer, so each has an end. */
export async function reportOf(url, { id, secret }, method, ms = TRY_MS) {
  const res = await fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(ms), headers: { 'user-agent': UA, 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret } });
  // Cut off in the middle of its answer it has given none; an answer that is no report is another matter.
  const text = await res.text(); let body = null;
  try { body = JSON.parse(text); } catch { /* a sign-in page, for example */ }
  return { status: res.status, body, by: res.headers.get('pentad-worker') ? 'the Worker' : SIGN_IN };
}

/** Signs in as the health check does, with a fresh secret each time, and gives a way to ask. */
export async function healthOf(target) {
  const names = namesFor(target);
  const cf = client();
  const host = (await addresses(cf, target)).used.at(-1);
  const token = (await cf.list('access/service_tokens')).find(t => t.name === names.healthToken);
  if (!token) throw new Stop(`waiting: there is no service token called ${names.healthToken}. Run the provision workflow first.`);
  // A token lasts a year from its last refresh, and a new secret does not extend that.
  await cf.request('POST', `access/service_tokens/${token.id}/refresh`, {});
  return asking(async () => {
    const { client_id: id, client_secret: secret } = await cf.request('POST', `access/service_tokens/${token.id}/rotate`, {});
    hide(id, secret);
    return { id, secret };
  }, async ({ id, secret }, method = 'GET') => {
    return reportOf(`https://${host}/api/health`, { id, secret }, method);
  });
}

/** Cloudflare itself gave no pass, so nothing was asked. */
export class NoPass extends Stop {}
/** Turned away at the sign-in, in front of the app: the app itself was not asked. An app that breaks also answers without the Worker's mark, but not with these. */
const turnedAway = ({ by, status }) => by === SIGN_IN && [302, 401, 403].includes(status);

const SIGN_IN = "Cloudflare's sign-in", OLD_MS = 90_000, TRY_MS = 10_000, WHOLE_MS = 5 * 60_000;
/**
 * A way to ask with a fresh secret. Another check at the same time makes one too, and then this one's is worth nothing. So when the
 * sign-in still refuses it after a minute and a half, there is a new one.
 */
export function asking(renew, ask, now = Date.now) {
  let key = null, at = 0;
  return async method => {
    if (!key) { key = await renew().catch(() => { throw new NoPass('Cloudflare gave no pass for the check'); }); at = now(); }
    const answer = await ask(key, method);
    if (turnedAway(answer) && now() - at >= OLD_MS) key = null; // an app that breaks is not cured by a new one
    return answer;
  };
}

/**
 * Asks until the report has no problems, for three minutes: a new secret and a new deploy take a while to reach every Cloudflare
 * location, once more than a minute. When each try takes its whole time, five minutes at most. Gives the last report with what is wrong with it,
 * and `asked`: whether the app itself got the last question that was put, or the check never came as far as the app.
 */
export async function untilWell(ask, judge, pause = () => new Promise(done => setTimeout(done, 5000)), now = Date.now) {
  const began = now();
  let last = null;
  for (let tries = 1; ; tries++) {
    const got = await ask().catch(e => (e instanceof NoPass ? e : { status: 'nothing', by: 'nobody' }));
    // Without a pass no question was put, and what the one before it showed still stands.
    if (got instanceof NoPass) last ??= { asked: false, body: undefined, problems: [got.message] };
    else last = { asked: !turnedAway(got), body: got.body, problems: got.body?.secrets ? judge(got.body) : [`it answered ${got.status} without a health report (from ${got.by})`] };
    if (!last.problems.length || tries === 36 || now() - began >= WHOLE_MS) return last;
    await pause();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const target = process.argv[2] ?? 'preview', ask = await healthOf(target);
  const migrations = fs.readdirSync(path.join(root, 'packages/db/migrations')).filter(f => f.endsWith('.sql')).sort();
  const build = process.env.BUILD_SHA;
  const { body, problems } = await untilWell(ask, report => healthProblems(report, { migrations, build }));
  if (!problems.length) { console.log(`${target} is healthy: ${Object.keys(body.secrets).length} secrets present, all ${migrations.length} migrations in the database`); for (const line of alsoSeen(body, Date.now())) console.log(`  ${line}`); return; }
  throw new Stop(`${target} is not healthy: ${problems.join('; ')}`);
});
