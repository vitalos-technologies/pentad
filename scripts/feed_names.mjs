#!/usr/bin/env node
// Which feeds do Alpaca's news stories come from, and to which sites do their addresses lead? One look, by hand only (.github/workflows/feed-names.yml), for the list of sources that
// may go to the model (services/worker/src/agents/sources.ts).
//   node scripts/feed_names.mjs
// EACH START NEEDS THE OWNER'S OWN YES, and it is for exactly this: ONE request, read only, for the newest stories. Kept of them are the
// feeds' names, the names of the sites that the stories' addresses lead to, how many stories each has, and how many of those name no author;
// and for the newsrooms' own sites the first part of the path. Never a title, a text, an author's name or anything else of an address. So there is no second page and no second try,
// and nothing is stored in the app.
// The log is public: it gets one of a few fixed words. The names and counts go into one file that only the holder of the private key can
// read (scripts/private_run.mjs says how).
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seal } from './private_run.mjs';

const PATIENCE_MS = 20_000, NO_NAME = '(no name)', NO_SITE = '(no address that can be read)', ODD_SITE = '(an address of another kind)';
/**
 * 50 is the most that one page holds. The hours are those of one US session, before and in it, so it doesn't matter when it is asked: without
 * a `start` Alpaca takes the beginning of the day, and then the page can be nearly empty. It sorts by when a story was last changed.
 * What comes back says how many of the newest 50 in them came from each feed: one that is not among them may exist all the same.
 */
export const ADDRESS = 'https://data.alpaca.markets/v1beta1/news?start=2026-12-29T13:00:00Z&end=2026-12-29T21:05:00Z&limit=50&sort=desc&include_content=false';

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

/** The newsrooms' own sites (pt07's list for ADR-023). Of these alone the first part of the path is kept too: it can say "press-releases". */
export const NEWSROOMS = [];
/** The first part of a path: "/Press-Releases/2026/x" is "press-releases". One that holds a digit can be a story's own, so it is not kept. */
const sectionOf = path => { const first = path.split('/')[1].toLowerCase(); return !first ? '(none)' : /\d/.test(first) ? '(number)' : first.slice(0, 40); };
/** The name of the site, and the section for a newsroom's: nothing else of an address is ever kept. One with a user name, a port or another scheme than https is only counted. */
export function placeOf(url, newsrooms = NEWSROOMS) {
  if (typeof url !== 'string' || !URL.canParse(url)) return { site: NO_SITE };
  const u = new URL(url), site = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !site) return { site: ODD_SITE };
  return newsrooms.includes(site) ? { site, section: sectionOf(u.pathname) } : { site };
}

const pageOf = text => { try { return JSON.parse(text)?.news; } catch { return null; } };

/** What can be seen of two keys without asking anybody: a practice key's id begins with PK, a live one's with AK, and the secret is longer. */
export function shapeOf(id, secret) {
  if (/^[PA]K[A-Z0-9]+$/.test(secret) || id.length > secret.length) return 'swapped?';
  if (id.startsWith('AK')) return 'a live key?';
  return id.startsWith('PK') ? 'shape fine' : 'shape not known';
}

/** Letters and digits alone, all small, percent signs undone: however a key is written, it reads the same. */
const bare = s => s.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/[^a-z0-9]/gi, '').toLowerCase();
const PIECE = 6;
/** The beginning of a refusal's text. Null when any piece of a key stands anywhere in the text. A long run of signs is left out: it can be a key in another writing. */
export function wordsOf(text, keys) {
  const all = bare(text), pieces = keys.map(bare).flatMap(k => Array.from({ length: Math.max(1, k.length - PIECE + 1) }, (_, i) => k.slice(i, i + PIECE)));
  return pieces.some(p => all.includes(p)) ? null : text.replace(/[A-Za-z0-9+/=_-]{16,}/g, '…').slice(0, 1000);
}

/**
 * Fixed words, and what is kept: with "done" what was counted, and with a refusal its status and the beginning of its text (`wordsOf`). Nothing
 * else of the answer leaves this function. Keys that look swapped or live are never sent, and which of the two it is stands in the encrypted
 * file alone: nobody else needs to know that a key to real money may lie here.
 */
export async function feedNames(env = process.env, ask = askOnce, newsrooms = NEWSROOMS) {
  const id = env.ALPACA_KEY_ID?.trim(), secret = env.ALPACA_SECRET_KEY?.trim();
  if (!id || !secret) return { say: 'no key' };
  const shape = shapeOf(id, secret);
  if (shape === 'swapped?' || shape === 'a live key?') return { say: 'the keys are not as expected, nothing was asked', kept: { shape } };
  const { say, kept } = await answered(id, secret, ask, newsrooms);
  return { say: `${shape}; ${say}`, isDone: say === 'done', kept };
}

async function answered(id, secret, ask, newsrooms) {
  const { status, text } = await ask(ADDRESS, { 'apca-api-key-id': id, 'apca-api-secret-key': secret, 'user-agent': 'pentad-check/1.0' });
  if (status === null) return { say: 'no answer' };
  // Alpaca's page: 401 is a key that is missing or not valid. 403 can be that too, or a subscription that doesn't cover the question.
  if (status === 401 || status === 403) {
    return { say: status === 401 ? 'not known at Alpaca' : 'not allowed', kept: { status, words: text === null ? null : wordsOf(text, [id, secret]) } };
  }
  if (status === 429) return { say: 'too many calls' };
  if (status >= 500) return { say: 'a fault at Alpaca' };
  if (status !== 200) return { say: 'a wrong question' };
  if (text === null) return { say: 'cut off' };
  const news = pageOf(text);
  if (!Array.isArray(news)) return { say: 'not a page of news' };
  if (!news.length) return { say: 'an empty page' };
  const feeds = new Map();
  for (const story of news) {
    // As it came, blanks too: the list of sources is compared with it.
    const name = typeof story?.source === 'string' && story.source.trim() ? story.source : NO_NAME;
    const feed = feeds.get(name) ?? { stories: 0, sites: new Map() }, { site: key, section } = placeOf(story?.url, newsrooms), site = feed.sites.get(key) ?? { stories: 0, no_author: 0 };
    feeds.set(name, feed); feed.sites.set(key, site);
    if (section) (site.sections ??= {})[section] = (site.sections[section] ?? 0) + 1;
    feed.stories++; site.stories++;
    if (typeof story?.author !== 'string' || !story.author.trim()) site.no_author++;
  }
  const most = map => [...map].sort(([, a], [, b]) => b.stories - a.stories);
  return { say: 'done', kept: { stories: news.length, feeds: most(feeds).map(([name, f]) => ({ name, stories: f.stories, sites: most(f.sites).map(([site, n]) => ({ site, ...n })) })) } };
}

/** Looks, and encrypts what was counted. That it can encrypt is tried first: afterwards it would cost the answer. */
export async function look(env, ask, certificate, file) {
  const canSeal = seal('', certificate, file);
  fs.rmSync(file, { force: true });
  if (!canSeal) return { say: 'could not be encrypted, so nothing was asked', isDone: false };
  const { say, isDone = false, kept } = await feedNames(env, ask);
  return kept && !seal(JSON.stringify(kept, null, 1), certificate, file) ? { say: 'could not be encrypted', isDone: false } : { say, isDone };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { say, isDone } = await look(process.env, askOnce, path.join(root, '.github/live-run.pem'), path.join(root, 'feed-names.cms')).catch(() => ({ say: 'a fault of ours', isDone: false }));
  console.log(say);
  process.exitCode = isDone ? 0 : 1;
}
