#!/usr/bin/env node
// Gate (FND-004, SEC-001): a request without a sign-in is turned away by Cloudflare Access, before the Worker runs.
//   node scripts/gate_access.mjs [preview|production]     default: both
// The Worker marks everything it answers with a `pentad-worker` header, so its presence means the request got through.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS, Stop, UA, addresses, client, run } from './cloudflare/lib.mjs';

/** Why this answer does not prove the request was stopped at Access, or null when it does. */
export function leak(res) {
  if (res.headers.get('pentad-worker')) return 'it reached the Worker';
  if (res.status === 401 || res.status === 403) {
    // Cloudflare refuses some clients for other reasons, so the refusal must say it is Access's.
    const access = res.headers.get('cf-access-domain') || res.headers.get('cf-access-aud') || /^cloudflare-access\b/i.test(res.headers.get('www-authenticate') ?? '');
    return access ? null : 'it was refused, but not by Access';
  }
  if (res.status >= 300 && res.status < 400) {
    let host = '';
    try { host = new URL(res.headers.get('location')).hostname; } catch { /* no usable address */ }
    return host.endsWith('.cloudflareaccess.com') ? null : 'it was sent somewhere other than the sign-in page';
  }
  return `it was answered with ${res.status}`;
}

/** The same for a request over http. Sent on to https on the same host is well too: nothing was answered, and there Access stands. */
export function httpLeak(res, host) {
  let to = null;
  try { to = new URL(res.headers.get('location')); } catch { /* no usable address */ }
  return !res.headers.get('pentad-worker') && [301, 302, 307, 308].includes(res.status) && to?.protocol === 'https:' && to.host === host ? null : leak(res);
}

/**
 * A new address takes a while to be known everywhere. This waits until Access answers there, at most a minute, and says
 * why when it does not. An answer by the Worker is never waited out: that is the leak this gate is for.
 */
export async function untilAccessAnswers(ask, pause = () => new Promise(r => setTimeout(r, 5000))) {
  for (let tries = 1; ; tries++) {
    const why = await ask().then(leak, () => 'nothing answered');
    if (!why || why === 'it reached the Worker' || tries === 12) return why;
    await pause();
  }
}

const TRIES = [['GET', '/'], ['GET', '/index.html'], ['GET', '/sw.js'], ['GET', '/manifest.webmanifest'], ['GET', '/api/health'], ['GET', '/api/today'], ['POST', '/api/today'], ['GET', '/api/health/x'], ['GET', '/no-such-page']];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const targets = process.argv[2] ? [process.argv[2]] : TARGETS;
  const cf = client();
  let bad = 0;
  const ask = (url, method = 'GET', more = {}) => fetch(url, { method, redirect: 'manual', headers: { 'user-agent': UA, ...more } });
  for (const target of targets) {
    const { host, used, own } = await addresses(cf, target), on = h => (h === own ? ` on ${own}` : '');
    if (own && !used.includes(own)) console.log(`${target}: ${own} is not there yet`);
    for (const h of used) {
      const early = await untilAccessAnswers(() => ask(`https://${h}/`));
      if (early) throw new Stop(`${target}: ${early}${on(h)}`);
      const tell = (what, why) => { if (why) { bad++; console.error(`FAIL  ${target}  ${what}${on(h)}: ${why}`); } };
      for (const [method, p] of TRIES) {
        for (const forged of [false, true]) tell(`${method} ${p}${forged ? ' with a forged token' : ''}`, leak(await ask(`https://${h}${p}`, method, forged ? { 'cf-access-jwt-assertion': 'forged', cookie: 'CF_Authorization=forged' } : {})));
        tell(`${method} ${p} over http`, httpLeak(await ask(`http://${h}${p}`, method), h));
      }
      console.log(`${target}: ${TRIES.length * 3} requests without a sign-in tried${on(h)}`);
    }
    if (!used.includes(host)) {
      let through = 0;
      for (const [method, p] of TRIES) if ((await ask(`https://${host}${p}`, method).catch(() => null))?.headers.get('pentad-worker')) through++;
      if (through) { bad += through; console.error(`FAIL  ${target}: Cloudflare's address is switched off, and ${through} request(s) reached the Worker there`); }
      else console.log(`${target}: Cloudflare's address is switched off, and nothing reached the Worker there`);
    }
  }
  if (bad) throw new Stop(`${bad} request(s) were not stopped at Access`);
});
