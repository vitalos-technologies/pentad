#!/usr/bin/env node
// Does the key that GitHub holds for one provider work? One free question, by hand only (.github/workflows/check-key.yml, SEC-012).
//   PROVIDER=alpaca|anthropic|fred node scripts/check_key.mjs
// The log is public. So it says one of three fixed words and nothing else: never a status, a header, an address or a word of the
// provider's. "no answer" is not "refused": a provider that is down says nothing about a key, and nobody should swap one for that.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The question for each, which costs nothing and changes nothing. Alpaca's is the paper account's: a live key is refused there. */
const ASKS = {
  alpaca: e => ['https://paper-api.alpaca.markets/v2/clock', { 'apca-api-key-id': e.ALPACA_KEY_ID, 'apca-api-secret-key': e.ALPACA_SECRET_KEY }],
  anthropic: e => ['https://api.anthropic.com/v1/models?limit=1', { 'x-api-key': e.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }],
  fred: e => [`https://api.stlouisfed.org/fred/releases?limit=1&file_type=json&api_key=${encodeURIComponent(e.FRED_API_KEY)}`, {}],
};
const NEEDS = { alpaca: ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'], anthropic: ['ANTHROPIC_API_KEY'], fred: ['FRED_API_KEY'] };

export async function checkKey(env = process.env, fetcher = fetch) {
  const provider = env.PROVIDER;
  if (!Object.hasOwn(ASKS, provider ?? '')) return 'choose a provider';
  if (NEEDS[provider].some(n => !env[n]?.trim())) return 'refused'; // no key is no key that works
  // Without the blanks around it, as provision copies it to the Worker: this has to try the key that Pentad uses.
  const [url, headers] = ASKS[provider](Object.fromEntries(NEEDS[provider].map(n => [n, env[n].trim()])));
  // A redirect is never followed: the key would go along.
  const res = await fetcher(url, { headers: { ...headers, 'user-agent': 'pentad-check/1.0' }, redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (res?.status === 200) return 'works';
  // FRED says 400 for a key it does not know. Our question to it is fixed and right, so nothing else can be meant.
  return [401, 403].includes(res?.status) || (provider === 'fred' && res?.status === 400) ? 'refused' : 'no answer';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const said = await checkKey().catch(() => 'no answer');
  console.log(said);
  process.exitCode = said === 'works' ? 0 : 1;
}
