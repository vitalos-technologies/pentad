#!/usr/bin/env node
// Copies the providers' keys from GitHub to our two Workers, with the deploy token (.github/workflows/copy-keys.yml, docs/80-runbook.md "Give
// Pentad a new key"). For the keys alone: whatever has to do with the sign-in or the notifications is provision's. It prints names only.
//   OURS="preview=<code> production=<code>" node scripts/cloudflare/copy_keys.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stop, TARGETS, hide, redact, run } from './lib.mjs';
import { PRODUCTION_ONLY, putSecrets } from './provision.mjs';

/** What can be seen of two keys without asking anybody: a practice key's id begins with PK, a live one's with AK, and the secret is longer. */
export function shapeOf(id, secret) {
  if (/^[PA]K[A-Z0-9]+$/.test(secret) || id.length > secret.length) return 'swapped?';
  if (id.startsWith('AK')) return 'a live key?';
  return id.startsWith('PK') ? 'shape fine' : 'shape not known';
}

export const KEYS = ['ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY', 'COINGECKO_API_KEY'];
const say = text => console.log(redact(text));

export function copyKeys(env, put = putSecrets) {
  const given = Object.fromEntries(KEYS.flatMap(n => { const v = env[n]?.trim(); if (!v) return []; hide(env[n], v); return [[n, v]]; }));
  // Everything that can be wrong is looked at before the first key goes anywhere.
  const ours = (env.OURS ?? '').split(' ').flatMap(x => /^(preview|production)=[0-9a-f]{64}$/.exec(x)?.[1] ?? []), foreign = TARGETS.filter(t => !ours.includes(t));
  if (foreign.length) throw new Stop(`nothing was copied: the live version of ${foreign.join(' and ')} is not known as ours. Run ci by hand, then this again (docs/80-runbook.md, "The live version is not ours")`);
  if (Boolean(given.ALPACA_KEY_ID) !== Boolean(given.ALPACA_SECRET_KEY)) throw new Stop('nothing was copied: of the two Alpaca keys only one is in GitHub, and they belong together');
  // The log is public: it doesn't say which of the two it is. Nobody else needs to know that a key to real money may lie here.
  if (given.ALPACA_KEY_ID && ['swapped?', 'a live key?'].includes(shapeOf(given.ALPACA_KEY_ID, given.ALPACA_SECRET_KEY))) throw new Stop("nothing was copied: the Alpaca keys don't look like a pair for the paper account");
  if (!Object.keys(given).length) throw new Stop('nothing was copied: GitHub holds none of the keys');
  // Preview first. A refusal there ends it, and production still has what it had.
  for (const target of TARGETS) {
    const keys = Object.fromEntries(Object.entries(given).filter(([n]) => target === 'production' || !PRODUCTION_ONLY.includes(n)));
    if (!Object.keys(keys).length) { say(`${target}: none of its keys is in GitHub`); continue; }
    put(target, keys, env, env.CLOUDFLARE_API_TOKEN);
    say(`${target}: copied ${Object.keys(keys).join(', ')}`);
  }
  const none = KEYS.filter(n => !given[n]);
  if (none.length) say(`not in GitHub, so left as they are: ${none.join(', ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => copyKeys(process.env));
