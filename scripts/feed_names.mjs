#!/usr/bin/env node
// To which sites do the addresses of Alpaca's news stories lead? One look, by hand only (.github/workflows/feed-names.yml), for the list of
// sources that may go to the model (services/worker/src/agents/sources.ts).
//   node scripts/feed_names.mjs
// EACH START NEEDS THE OWNER'S OWN YES. The one of 30 Dec 2026 is for exactly this: at most FIVE requests with the practice key, read only, of
// which are kept: the names of the sites and how many stories lead to each, the feed's name beside each site, and for the newsrooms' own sites
// alone the first part of the path with a count. Never a title, a text, an author or anything else of an address. No next page and no second
// try, and nothing is stored in the app.
// The log is public: it gets a few fixed words. The names and counts go into one file that only the holder of the private key can read
// (scripts/private_run.mjs says how).
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seal } from './private_run.mjs';

const PATIENCE_MS = 20_000, MOST_REQUESTS = 5, NO_NAME = '(no name)', NO_SITE = '(no address that can be read)', ODD_SITE = '(an address of another kind)';
/**
 * What is asked for, one request each: three sessions of New York on different weekdays, at different hours of them, then coins on a weekday and on
 * a Saturday. 50 is the most that one page holds, and it sorts by when a story was last changed: so these are the last 50 before each end.
 * A site that is not among them may exist all the same.
 */
export const WINDOWS = [
  { about: 'shares, Monday', start: '2026-12-21T14:30:00Z', end: '2026-12-21T18:00:00Z' },
  { about: 'shares, Wednesday', start: '2026-12-16T11:00:00Z', end: '2026-12-16T16:00:00Z' },
  { about: 'shares, Thursday', start: '2026-12-10T13:00:00Z', end: '2026-12-10T21:05:00Z' },
  { about: 'coins, Tuesday', start: '2026-12-15T00:00:00Z', end: '2026-12-16T00:00:00Z', symbols: 'BTCUSD,ETHUSD,SOLUSD,XRPUSD,DOGEUSD' },
  { about: 'coins, Saturday', start: '2026-12-19T00:00:00Z', end: '2026-12-20T00:00:00Z', symbols: 'BTCUSD,ETHUSD,SOLUSD,XRPUSD,DOGEUSD' },
];
export const addressOf = ({ start, end, symbols }) => `https://data.alpaca.markets/v1beta1/news?start=${start}&end=${end}${symbols ? `&symbols=${symbols}` : ''}&limit=50&sort=desc&include_content=false`;

/**
 * One request, whatever comes back. Not `fetch`, which asks a second time by itself when the answer is 421. A redirect is not followed: the
 * key would go along. `status` is null when there was no answer, `text` when it was cut off.
 */
export function askOnce(address, headers, { request = https.request, patienceMs = PATIENCE_MS } = {}) {
  return new Promise(done => {
    let status = null;
    const failed = () => done({ status, text: null });
    const asked = request(address, { headers, agent: false, signal: AbortSignal.timeout(patienceMs) }, res => {
      status = res.statusCode;
      const pieces = [];
      res.on('data', piece => pieces.push(piece)).on('end', () => done({ status, text: Buffer.concat(pieces).toString('utf8') })).on('error', failed).on('close', failed);
    });
    asked.on('error', failed).end();
  });
}

/** The name of the site, and nothing else of an address. One with a user name, a port or another scheme than https is only counted. */
export function siteOf(url) {
  if (typeof url !== 'string' || !URL.canParse(url)) return NO_SITE;
  const u = new URL(url), site = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  return u.protocol !== 'https:' || u.username || u.password || u.port || !site ? ODD_SITE : site;
}

/** The six newsrooms' own sites, two of them of one house, and no other subdomain than "www." (ADR-023). */
export const NEWSROOMS = ['benzinga.com', 'reuters.com', 'bloomberg.com', 'wsj.com', 'dowjones.com', 'apnews.com', 'ft.com'];
/**
 * Of a newsroom's address the first part of the path, in small letters, when it looks like a section: letters and at most three words, with more of
 * the path behind it. Anything else can well be a headline or a person's name, so it is not kept. Null for every other site.
 */
export function sectionOf(url) {
  if (!NEWSROOMS.includes(siteOf(url))) return null;
  const [first, ...rest] = new URL(url).pathname.toLowerCase().split('/').filter(Boolean);
  if (!first) return '(no path)';
  if (!rest.length) return '(the only part)';
  return /^[a-z]+(?:[-_][a-z]+){0,2}$/.test(first) && first.length <= 40 ? first : '(no section)';
}

/** What can be seen of two keys without asking anybody: a practice key's id begins with PK, a live one's with AK, and the secret is longer. */
export function shapeOf(id, secret) {
  if (/^[PA]K[A-Z0-9]+$/.test(secret) || id.length > secret.length) return 'swapped?';
  if (id.startsWith('AK')) return 'a live key?';
  return id.startsWith('PK') ? 'shape fine' : 'shape not known';
}

/** One fixed word for an answer, and with "done" the counts. Nothing else of the answer leaves this function. */
export function readAnswer({ status, text }) {
  if (status === null) return { say: 'no answer' };
  // Alpaca's page: 401 is a key that is missing or not valid. 403 can be that too, or a subscription that doesn't cover the question.
  if (status === 401) return { say: 'not known at Alpaca', stop: true };
  if (status === 403) return { say: 'not allowed', stop: true };
  if (status === 429) return { say: 'too many calls', stop: true };
  if (status >= 500) return { say: 'a fault at Alpaca' };
  if (status !== 200) return { say: 'a wrong question' };
  if (text === null) return { say: 'cut off' };
  let news = null;
  try { news = JSON.parse(text)?.news; } catch { /* not a page */ }
  if (!Array.isArray(news)) return { say: 'not a page of news' };
  if (!news.length) return { say: 'an empty page' };
  const sites = new Map(), sections = new Map();
  const one = (map, ...of) => { const key = JSON.stringify(of); map.set(key, (map.get(key) ?? 0) + 1); }, most = map => [...map].sort(([, a], [, b]) => b - a).map(([key, n]) => [...JSON.parse(key), n]);
  for (const story of news) {
    const site = siteOf(story?.url), first = sectionOf(story?.url);
    one(sites, site, typeof story?.source === 'string' && story.source.trim() ? story.source : NO_NAME);
    if (first) one(sections, site, first);
  }
  return { say: 'done', kept: { stories: news.length, sites: most(sites), sections: most(sections) } };
}

/**
 * Asks for each window once, one after the other, and for no more than five. A refusal ends it: the next would be refused too. Keys that look
 * swapped or live are never sent, and which of the two it is stands in the encrypted file alone: nobody else needs to know that a key to real
 * money may lie here.
 */
export async function lookAtSites(env = process.env, ask = askOnce, windows = WINDOWS) {
  const id = env.ALPACA_KEY_ID?.trim(), secret = env.ALPACA_SECRET_KEY?.trim();
  if (!id || !secret) return { say: 'no key', isDone: false };
  const shape = shapeOf(id, secret);
  if (shape === 'swapped?' || shape === 'a live key?') return { say: 'the keys are not as expected, nothing was asked', isDone: false, kept: { shape } };
  const words = [], kept = [], asked = windows.slice(0, MOST_REQUESTS);
  for (const w of asked) {
    const got = readAnswer(await ask(addressOf(w), { 'apca-api-key-id': id, 'apca-api-secret-key': secret, 'user-agent': 'pentad-check/1.0' }));
    words.push(got.say);
    if (got.kept) kept.push({ about: w.about, start: w.start, end: w.end, ...got.kept });
    if (got.stop) break;
  }
  return { say: `${shape}; ${words.join(', ')}`, isDone: words.length === asked.length && words.every(w => w === 'done'), ...(kept.length ? { kept } : {}) };
}

/** Looks, and encrypts what was counted. That it can encrypt is tried first: afterwards it would cost the answers. */
export async function look(env, ask, certificate, file) {
  const canSeal = seal('', certificate, file);
  fs.rmSync(file, { force: true });
  if (!canSeal) return { say: 'could not be encrypted, so nothing was asked', isDone: false };
  const { say, isDone, kept } = await lookAtSites(env, ask);
  return kept && !seal(JSON.stringify(kept, null, 1), certificate, file) ? { say: 'could not be encrypted', isDone: false } : { say, isDone };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { say, isDone } = await look(process.env, askOnce, path.join(root, '.github/live-run.pem'), path.join(root, 'feed-names.cms')).catch(() => ({ say: 'a fault of ours', isDone: false }));
  console.log(say);
  process.exitCode = isDone ? 0 : 1;
}
