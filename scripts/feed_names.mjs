#!/usr/bin/env node
// Which feeds do Alpaca's news stories come from? One look, by hand only (.github/workflows/feed-names.yml), for the list of sources that
// may go to the model (services/worker/src/agents/sources.ts).
//   node scripts/feed_names.mjs
// The Owner's yes of 30 Dec 2026 is for exactly this: ONE request, read only, for the newest stories, of which only the feeds' names and
// how many stories came from each are kept. So there is no second page and no second try, and nothing is stored in the app.
// The log is public: it gets one of a few fixed words. The names and counts go into one file that only the holder of the private key can
// read (scripts/private_run.mjs says how).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seal } from './private_run.mjs';

/** 50 is the most that one page holds. */
export const ADDRESS = 'https://data.alpaca.markets/v1beta1/news?limit=50&sort=desc&include_content=false';
const NO_NAME = '(no name)';

/** One fixed word, and with "done" what was counted. Nothing else of the answer leaves this function. */
export async function feedNames(env = process.env, fetcher = fetch) {
  const id = env.ALPACA_KEY_ID?.trim(), secret = env.ALPACA_SECRET_KEY?.trim();
  if (!id || !secret) return { say: 'refused' }; // no key is no key that works
  // A redirect is never followed: the key would go along.
  const res = await fetcher(ADDRESS, { headers: { 'apca-api-key-id': id, 'apca-api-secret-key': secret, 'user-agent': 'pentad-check/1.0' }, redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res) return { say: 'no answer' };
  if ([401, 403].includes(res.status)) return { say: 'refused' };
  if (res.status === 429) return { say: 'too many calls' };
  const news = res.status === 200 ? (await res.json().catch(() => null))?.news : null;
  if (!Array.isArray(news)) return { say: 'not a page of news' };
  const feeds = new Map();
  for (const story of news) {
    const name = typeof story?.source === 'string' && story.source.trim() ? story.source : NO_NAME;
    feeds.set(name, (feeds.get(name) ?? 0) + 1);
  }
  return { say: 'done', kept: { stories: news.length, feeds: [...feeds].sort(([, a], [, b]) => b - a) } };
}

/** Looks, and encrypts what was counted. "done" only when it can be read afterwards. */
export async function look(env, fetcher, certificate, file) {
  const { say, kept } = await feedNames(env, fetcher);
  return kept && !seal(JSON.stringify(kept, null, 1), certificate, file) ? 'could not be encrypted' : say;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const said = await look(process.env, fetch, path.join(root, '.github/live-run.pem'), path.join(root, 'feed-names.cms')).catch(() => 'no answer');
  console.log(said);
  process.exitCode = said === 'done' ? 0 : 1;
}
