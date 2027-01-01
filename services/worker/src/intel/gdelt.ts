// The news of the world a quarter of an hour at a time: which rows of GDELT's file are about a name of ours (docs/36-intelligence.md sections 1 and 3). The
// headline is looked at here and goes no further (INT-011).
import type { Env } from '../env.ts';
import type { ProviderClient } from '../providers/client.ts';
import { Gdelt, timeOf, type GkgRow } from '../providers/gdelt.ts';
import { addArticles, type Article } from '../storage/intel.ts';
import { gzip } from '../storage/payload.ts';
import { answered, type Job, type Result } from './job.ts';
import { misfitsOf, type Matcher } from './matcher.ts';
import { quarters } from './slots.ts';

/** Kept in the database for a look at a row; all of them are in the file. */
const MOST_THEMES = 200;
type Kept = Omit<Article, 'id' | 'themes'> & { themes: string[]; organisations: string[] };

const hash = async (text: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).subarray(0, 16), b => b.toString(16).padStart(2, '0')).join('');
/** The keys of the story rules are kept as they are when they are plainly keys. Anything that could be words is not. */
const asKey = async (key: string): Promise<string> => (/^[0-9a-f,:.-]*$/i.test(key) ? key : hash(key));

function keep(row: GkgRow, m: Matcher, misfits: ReadonlySet<string>): Kept | null {
  const mentions = m.match(row, misfits);
  if (!mentions.length) return null;
  const { type, direction } = m.eventOf(row.title, row.themes), { owner, standing } = m.siteOf(row.site);
  return { url: row.url, site: row.site, ownerKey: owner, standing, titleKey: m.titleKey(row.title), sig: m.signature(row.title), tone: row.tone, words: row.words, themes: row.themes, organisations: row.organisations, eventType: type, direction, publishedAt: row.publishedAt, mentions };
}

export const fileKey = (stamp: string): string => `intel/gdelt/${stamp.slice(0, 4)}/${stamp.slice(4, 6)}/${stamp.slice(6, 8)}/${stamp}.jsonl.gz`;

/** Reads one file and stores what fits a name: in the database, and once more as it was, with every theme and organisation, in one file (the raw file is some 15 MB and isn't kept). */
export async function readQuarter({ DB, RAW }: Pick<Env, 'DB' | 'RAW'>, client: ProviderClient, stamp: string, m: Matcher): Promise<Result> {
  const misfits = await misfitsOf(DB), { file, kept, fetchedAt } = answered(await new Gdelt(client).file(stamp, row => keep(row, m, misfits))), seenAt = timeOf(stamp);
  const rows = await Promise.all(kept.map(async k => ({ ...k, id: await hash(k.url), titleKey: await asKey(k.titleKey), sig: await asKey(k.sig) })));
  if (rows.length) {
    const lines = new Blob([rows.map(r => JSON.stringify(r)).join('\n')]).stream() as ReadableStream<Uint8Array>;
    await RAW.put(fileKey(stamp), await new Response(gzip(lines)).arrayBuffer());
  }
  await addArticles(DB, rows.map(r => ({ ...r, themes: r.themes.join(';').slice(0, MOST_THEMES) })), seenAt, fetchedAt);
  return { items: file.rows, kept: rows.length, bytes: file.bytes, newestAt: seenAt, note: file.bad ? `${file.bad} rows could not be read` : null };
}

export const gdeltJob = (m: Matcher): Job => ({
  source: 'gdelt', slots: quarters, most: 8,
  work: ({ env, client, step }, stamp) => step(stamp, () => readQuarter(env, client(), stamp, m)),
});
