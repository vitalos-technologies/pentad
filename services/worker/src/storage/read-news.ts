// Screen 07 (APP-108, CMP-005): a headline, who published it and a link. Never a story's text, and no summary on the screen.
import type { Asset, News, NewsItem, NewsTab } from '@pentad/shared/schemas';
import { poses } from '../agents/build.ts';
import { cleanText } from '../agents/clean.ts';
import { trusted } from '../agents/outlets.ts';
import type { FactSheet } from '../agents/sheet.ts';
import { isPictureAddress } from '../providers/picture.ts';
import { heldNames, named, pinnedNames, shownNames } from './names.ts';
import { newsAsOf, type StoredNews } from './news.ts';
import { ownerDidIfChanged } from './owner.ts';

const DAYS = 3, SHOWN = 30;
const EARNINGS = /\b(?:earnings|quarterly (?:results|profit|sales|revenue)|(?:first|second|third|fourth)[- ]quarter|q[1-4]|eps)\b/i;
const ANALYST = /\bprice targets?\b|\bpt\b|\bdowngrad(?:es|ed)\b|\bupgrad(?:es|ed)\b[^.;]{0,60}\b(?:to|from|at|by|rating|buy|hold|neutral|overweight|outperform)\b|\b(?:initiat|start|begin|assum|resum)\w*\b[^.;]{0,40}\bcoverage\b|\bcoverage (?:initiated|started)\b/i;

/** From the headline's words. It is a tag on the row and says nothing of what happened. */
export const kindOf = (n: Pick<StoredNews, 'provider' | 'headline'>): NewsItem['kind'] =>
  (n.provider === 'sec' ? 'filing' : ANALYST.test(n.headline) ? 'analyst' : EARNINGS.test(n.headline) ? 'earnings' : 'company');
const PROVIDER: Record<string, string> = { alpaca: 'Alpaca', finnhub: 'Finnhub', sec: 'SEC EDGAR' };

export async function readNews(env: { DB: D1Database; RAW: R2Bucket }, accountId: string, tab: NewsTab, now: string): Promise<Pick<News, 'feature' | 'latest'>> {
  const db = env.DB, names = await shownNames(db), held = await heldNames(db, accountId), own = [...new Set([...await pinnedNames(db, accountId), ...held])];
  const saved = (await db.prepare('SELECT news_id AS id FROM saved_news WHERE account_id = ? ORDER BY saved_at DESC, news_id').bind(accountId).all<{ id: string }>()).results.map(r => r.id);
  const since = new Date(Date.parse(now) - DAYS * 86_400_000).toISOString();
  const rows = tab === 'saved' ? await newsById(db, saved) : await newsAsOf(db, tab === 'watchlist' ? own : [...names.values()].filter(n => n.current).map(n => n.symbol), since, now);

  const items = asItems(rows, own).slice(0, SHOWN + 1).map((r): NewsItem => ({
    id: r.id, ...named(names, r.symbol), held: held.has(r.symbol), kind: kindOf(r), headline: r.headline, published_at: r.publishedAt, source: sourceOf(r),
    url: linkOf(r), image: isPictureAddress(r.imageUrl) ? `/api/pictures/${r.id}` : null, colour: null, used_by: null, saved: saved.includes(r.id),
  }));
  if (tab === 'saved' || !items.length) return { feature: null, latest: items };
  const [feature, ...latest] = items as [NewsItem, ...NewsItem[]];
  return { feature: { ...feature, used_by: await usedBy(env, accountId, feature) }, latest };
}

const sourceOf = (r: StoredNews): string | null => r.source ?? PROVIDER[r.provider] ?? null, linkOf = (r: StoredNews): string | null => (r.url.startsWith('https://') ? r.url : null);
/** Screen 09: the newest about one name, without a picture. */
export const newsOf = async (db: D1Database, symbol: string, now: string): Promise<Asset['news']> =>
  asItems(await newsAsOf(db, [symbol], new Date(Date.parse(now) - DAYS * 86_400_000).toISOString(), now), [symbol]).slice(0, 4).map(r => ({ id: r.id, headline: r.headline, published_at: r.publishedAt, source: sourceOf(r), url: linkOf(r) }));

/** One story is one row, under the name of his own that it is about, or its first. The same headline from two sources is one story. */
function asItems(rows: readonly StoredNews[], own: readonly string[]): StoredNews[] {
  const stories = new Map<string, StoredNews>(), headlines = new Map<string, string>();
  const rank = (symbol: string): number => { const k = own.indexOf(symbol); return k === -1 ? own.length : k; };
  for (const r of rows) {
    // An outlet that calls itself one of our sources, or us: as on the fact sheets. SEC's own filings come from SEC itself.
    if (r.provider !== 'sec' && poses(r)) continue;
    const id = headlines.get(r.headlineKey) ?? r.id, seen = stories.get(id);
    headlines.set(r.headlineKey, id);
    if (!seen) stories.set(id, r); else if (seen.id === r.id && rank(r.symbol) < rank(seen.symbol)) stories.set(id, r);
  }
  return [...stories.values()];
}

/** Where a stored story's picture is. */
export const pictureOf = (db: D1Database, id: string): Promise<string | null> => db.prepare('SELECT image_url AS at FROM news_items WHERE id = ?').bind(id).first<string>('at');

/** These versions of items, as they were saved, once for each name they are about, in the order given. */
async function newsById(db: D1Database, ids: readonly string[]): Promise<StoredNews[]> {
  const { results } = await db.prepare(`SELECT n.id, s.symbol, n.provider, n.provider_id AS providerId, n.kind, n.headline, n.summary, n.source, n.url, n.image_url AS imageUrl, n.published_at AS publishedAt, n.headline_key AS headlineKey, n.fetched_at AS fetchedAt
    FROM json_each(?) j JOIN news_items n ON n.id = j.value JOIN news_symbols s ON s.news_id = n.id ORDER BY j.key, s.symbol`).bind(JSON.stringify(ids)).all<StoredNews>();
  return results;
}

/** The check whose newest verdict on the name cites this story. The sheet names its stories N1, N2 …, so it is found by its headline. */
async function usedBy({ DB, RAW }: { DB: D1Database; RAW: R2Bucket }, accountId: string, n: NewsItem): Promise<NewsItem['used_by']> {
  // The same headline from a source that is not on the list was on no sheet (ADR-023).
  if (!trusted(n)) return null;
  const { results } = await DB.prepare(`SELECT v.check_name AS agent, v.cited, (SELECT f.r2_key FROM fact_sheets f WHERE f.run_id = v.run_id AND f.symbol = v.symbol AND f.agent = v.check_name ORDER BY f.rowid DESC LIMIT 1) AS file
    FROM verdicts v WHERE v.symbol = ?1 AND v.check_name IN ('fundamentals', 'sentiment') AND v.cited IS NOT NULL
      AND v.run_id = (SELECT id FROM runs WHERE account_id = ?2 AND kind = 'daily' ORDER BY london_date DESC LIMIT 1) ORDER BY v.check_name`).bind(n.symbol, accountId).all<{ agent: 'fundamentals' | 'sentiment'; cited: string; file: string | null }>();
  for (const { agent, cited, file } of results) {
    const sheet = file ? await (await RAW.get(file))?.json<FactSheet>() : null, ids = JSON.parse(cited) as string[];
    // Cleaned the same way on both sides; the sheet's is cut shorter.
    if (sheet?.items.some(i => i.kind === 'news' && ids.includes(i.id) && cleanText(n.headline, 1000).startsWith(i.headline.replace(/…$/, '')))) return agent;
  }
  return null;
}

/** False when there is no such story. Saving twice is saving once. */
export async function saveNews(db: D1Database, accountId: string, id: string, on: boolean, now: string): Promise<boolean> {
  if (!on) { await db.batch([db.prepare('DELETE FROM saved_news WHERE account_id = ? AND news_id = ?').bind(accountId, id), ownerDidIfChanged(db, accountId, 'news_unsaved', { kind: 'news', id }, {}, now)]); return true; }
  if (!await db.prepare('SELECT 1 FROM news_items WHERE id = ?').bind(id).first()) return false;
  await db.batch([db.prepare('INSERT INTO saved_news (account_id, news_id, saved_at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM saved_news WHERE account_id = ?1 AND news_id = ?2)').bind(accountId, id, now), ownerDidIfChanged(db, accountId, 'news_saved', { kind: 'news', id }, {}, now)]);
  return true;
}
