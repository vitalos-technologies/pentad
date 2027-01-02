// News: each version of an item is a row of its own, read as of a moment (DAT-003, DAT-020, DBS-003).
import type { NewsItem, Stored } from '../providers/types.ts';
import { instant } from './asof.ts';
import { countLost, distinct, noteSlow, writeRows, type Written } from './write.ts';

/** The headline without capitals, punctuation or spacing: the same story from two sources gives the same key (DAT-021). */
export const headlineKey = (headline: string): string => headline.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** What a version says, as an id: the same words and names always give the same one. */
async function contentId(n: NewsItem): Promise<string> {
  const words = JSON.stringify([n.provider, n.providerId, n.kind, n.headline, n.summary, n.source, n.author, n.url, n.imageUrl, n.publishedAt, n.symbols, n.updatedAt]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(words));
  return Array.from(new Uint8Array(digest).subarray(0, 16), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The id under which each is stored. A version that is the newest already keeps its id, so storing it again changes nothing. One that was stored before and has
 * had another after it is said anew: it gets an id of its own, with its time, or the one between would stay the newest.
 */
async function withIds<T extends NewsItem & Stored>(db: D1Database, items: readonly T[]): Promise<(T & { id: string })[]> {
  const all = await Promise.all(items.map(async n => ({ ...n, id: await contentId(n) })));
  const { results } = await db.prepare(`SELECT j.value ->> 'id' AS id, (SELECT n.id FROM news_items n WHERE n.provider = j.value ->> 'provider' AND n.provider_id = j.value ->> 'providerId' ORDER BY n.fetched_at DESC LIMIT 1) AS newest
      FROM json_each(?) j WHERE EXISTS (SELECT 1 FROM news_items k WHERE k.id = j.value ->> 'id')`).bind(JSON.stringify(all.map(({ id, provider, providerId }) => ({ id, provider, providerId })))).all<{ id: string; newest: string }>();
  const newest = new Map(results.map(r => [r.id, r.newest]));
  return all.map(n => { const now = newest.get(n.id); return now === undefined ? n : { ...n, id: now.split('-')[0] === n.id ? now : `${n.id}-${Date.parse(n.fetchedAt)}` }; });
}

export async function addNews(db: D1Database, items: readonly (NewsItem & Stored)[]): Promise<Written> {
  const rows = (await withIds(db, items)).map(n => ({ ...n, headlineKey: headlineKey(n.headline) }));
  const added = await writeRows(db, `INSERT OR IGNORE INTO news_items (id, provider, provider_id, kind, headline, summary, source, author, url, image_url, published_at, headline_key, raw_id, fetched_at)
    SELECT j.value ->> 'id', j.value ->> 'provider', j.value ->> 'providerId', j.value ->> 'kind', j.value ->> 'headline', j.value ->> 'summary', j.value ->> 'source', j.value ->> 'author', j.value ->> 'url', j.value ->> 'imageUrl', j.value ->> 'publishedAt', j.value ->> 'headlineKey', j.value ->> 'rawId', j.value ->> 'fetchedAt' FROM json_each(?1) j
    WHERE NOT EXISTS (SELECT 1 FROM news_items k WHERE k.id = j.value ->> 'id' OR (k.provider = j.value ->> 'provider' AND k.provider_id = j.value ->> 'providerId' AND k.fetched_at = j.value ->> 'fetchedAt'))`, distinct(distinct(rows, n => n.id), n => JSON.stringify([n.provider, n.providerId, n.fetchedAt])));
  // After the items: a step cut off in between runs again and adds the names then. An item without its names is never read.
  await writeRows(db, `INSERT OR IGNORE INTO news_symbols (news_id, symbol) SELECT DISTINCT j.value ->> 'id', s.value FROM json_each(?1) j, json_each(j.value, '$.symbols') s
    WHERE EXISTS (SELECT 1 FROM news_items n WHERE n.id = j.value ->> 'id') AND NOT EXISTS (SELECT 1 FROM news_symbols k WHERE k.news_id = j.value ->> 'id' AND k.symbol = s.value)`, rows);
  return { added, lost: await countLost(db, "SELECT COUNT(*) AS n FROM json_each(?1) j WHERE NOT EXISTS (SELECT 1 FROM news_items n WHERE n.id = j.value ->> 'id')", rows) };
}

export interface StoredNews { id: string; symbol: string; provider: string; providerId: string; kind: string; headline: string; summary: string | null; source: string | null; url: string; imageUrl: string | null; publishedAt: string; headlineKey: string; fetchedAt: string }

/** The newest version of each item that was fetched at or before `asOf`, published since `since`, newest first, once per name. */
export async function newsAsOf(db: D1Database, symbols: readonly string[], since: string, asOf: string): Promise<StoredNews[]> {
  const sql = `SELECT n.id, s.symbol, n.provider, n.provider_id AS providerId, n.kind, n.headline, n.summary, n.source, n.url, n.image_url AS imageUrl, n.published_at AS publishedAt, n.headline_key AS headlineKey, n.fetched_at AS fetchedAt
    FROM news_symbols s JOIN news_items n ON n.id = s.news_id
    WHERE s.symbol IN (SELECT value FROM json_each(?1)) AND n.published_at >= ?2 AND n.published_at <= ?3 AND n.fetched_at <= ?3
      AND NOT EXISTS (SELECT 1 FROM news_items v WHERE v.provider = n.provider AND v.provider_id = n.provider_id AND v.fetched_at <= ?3 AND v.fetched_at > n.fetched_at)
    ORDER BY n.published_at DESC, n.id, s.symbol`;
  const { results, meta } = await db.prepare(sql).bind(JSON.stringify(symbols), instant(since), instant(asOf)).all<StoredNews>();
  noteSlow(sql, meta.duration);
  return results;
}
