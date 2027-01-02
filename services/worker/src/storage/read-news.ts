// The stories that came with the evening run, as the screens show them (APP-108, CMP-005): a headline, who published it and a link. Never a story's text, and no
// summary on the screen. The news page puts them beside the outlets' (news/front-page.ts).
import type { Asset, NewsItem } from '@pentad/shared/schemas';
import { poses } from '../agents/build.ts';
import { cleanText } from '../agents/clean.ts';
import { trusted } from '../agents/outlets.ts';
import type { FactSheet } from '../agents/sheet.ts';
import { bearsOut } from '../intel/matcher.ts';
import { isPictureAddress } from '../providers/picture.ts';
import type { NewsItem as Fetched } from '../providers/types.ts';
import { named, type ShownName } from './names.ts';
import { headlineKey, newsAsOf, type StoredNews } from './news.ts';
import { ownerDidIfChanged } from './owner.ts';

export const DAYS = 3;
/** Beside one story. */
export const MOST_NAMES = 3;
const EARNINGS = /\b(?:earnings|quarterly (?:results|profit|sales|revenue)|(?:first|second|third|fourth)[- ]quarter|q[1-4]|eps)\b/i;
const ANALYST = /\bprice targets?\b|\bpt\b|\bdowngrad(?:es|ed)\b|\bupgrad(?:es|ed)\b[^.;]{0,60}\b(?:to|from|at|by|rating|buy|hold|neutral|overweight|outperform)\b|\b(?:initiat|start|begin|assum|resum)\w*\b[^.;]{0,40}\bcoverage\b|\bcoverage (?:initiated|started)\b/i;

/** From the headline's words. It is a tag on the row and says nothing of what happened. */
export const kindOf = (n: Pick<StoredNews, 'provider' | 'headline'>): NewsItem['kind'] =>
  (n.provider === 'sec' ? 'filing' : ANALYST.test(n.headline) ? 'analyst' : EARNINGS.test(n.headline) ? 'earnings' : 'company');
const PROVIDER: Record<string, string> = { alpaca: 'Alpaca', finnhub: 'Finnhub', sec: 'SEC EDGAR' };

/** Whose page it is: the names Pentad covers or covered, those held, and those held or pinned, in the Owner's order. */
export interface Reader { accountId: string; names: ReadonlyMap<string, ShownName>; held: ReadonlySet<string>; own: readonly string[] }

/**
 * `recent`: about any name in today's list, of the last three days, newest first. `saved`: whatever was saved, the last one first. `byDay`: headlines that came since
 * the evening and are stored nowhere (news/by-day.ts). One that is stored as well stands as it is stored; the others can't be saved, and have no picture.
 */
export async function storedStories(db: D1Database, { accountId, names, held, own }: Reader, which: 'recent' | 'saved', now: string, byDay: readonly Fetched[] = []): Promise<NewsItem[]> {
  const saved = (await db.prepare('SELECT news_id AS id FROM saved_news WHERE account_id = ? ORDER BY saved_at DESC, news_id').bind(accountId).all<{ id: string }>()).results.map(r => r.id);
  const rows = which === 'saved' ? await newsById(db, saved) : await newsAsOf(db, [...names.values()].filter(n => n.current).map(n => n.symbol), new Date(Date.parse(now) - DAYS * 86_400_000).toISOString(), now);
  const stored = new Set(rows.map(r => r.id)), known = new Set(rows.filter(r => r.provider === 'alpaca').map(r => r.providerId));
  const since = byDay.filter(n => !known.has(n.providerId)).flatMap(n => n.symbols.map((symbol): StoredNews => ({ ...n, id: `now-${n.providerId}`, symbol, headlineKey: headlineKey(n.headline), fetchedAt: now })));
  const items = asItems([...rows, ...since], own);
  return (since.length > 0 ? items.sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0)) : items).map((r): NewsItem => ({
    id: r.id, kind: kindOf(r), source: sourceOf(r), outlet: null, also: [], names: r.about.slice(0, MOST_NAMES).map(symbol => ({ ...named(names, symbol), held: held.has(symbol), mine: own.includes(symbol), colour: null, change_bps: null })), published_at: r.publishedAt, headline: r.headline, standfirst: null,
    url: linkOf(r), page: null, image: stored.has(r.id) && isPictureAddress(r.imageUrl) ? `/api/pictures/${r.id}` : null, used_by: null, reading: null, saved: stored.has(r.id) ? saved.includes(r.id) : null,
  }));
}

const sourceOf = (r: StoredNews): string | null => r.source ?? PROVIDER[r.provider] ?? null, linkOf = (r: StoredNews): string | null => (r.url.startsWith('https://') ? r.url : null);
/** Screen 09: the newest about one name, without a picture. A wire's story that names it neither in its headline nor in its first lines isn't about it. */
export const newsOf = async (db: D1Database, symbol: string, now: string): Promise<Asset['news']> =>
  asItems(await newsAsOf(db, [symbol], new Date(Date.parse(now) - DAYS * 86_400_000).toISOString(), now), [symbol]).filter(r => r.about.length > 0 || bearsOut(symbol, (r.summary ?? '').slice(0, 500))).slice(0, 4).map(r => ({ id: r.id, headline: r.headline, published_at: r.publishedAt, source: sourceOf(r), url: linkOf(r), page: null }));

/** `about`: the stocks it is tagged with that its headline bears out, his own first. */
interface Item extends StoredNews { about: string[] }
/** The same headline from two sources is one story. */
function asItems(rows: readonly StoredNews[], own: readonly string[]): Item[] {
  const stories = new Map<string, Item>(), headlines = new Map<string, string>();
  const rank = (symbol: string): number => { const k = own.indexOf(symbol); return k === -1 ? own.length : k; };
  for (const r of rows) {
    // An outlet that calls itself one of our sources, or us: as on the fact sheets. SEC's own filings come from SEC itself.
    if (r.provider !== 'sec' && poses(r)) continue;
    const id = headlines.get(r.headlineKey) ?? r.id, one = stories.get(id) ?? { ...r, about: [] };
    headlines.set(r.headlineKey, id); stories.set(id, one);
    if (one.id === r.id && (r.provider === 'sec' || bearsOut(r.symbol, r.headline))) one.about.push(r.symbol);
  }
  for (const s of stories.values()) s.about.sort((a, b) => rank(a) - rank(b));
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
export async function usedBy({ DB, RAW }: { DB: D1Database; RAW: R2Bucket }, accountId: string, n: NewsItem): Promise<NewsItem['used_by']> {
  // The same headline from a source that is not on the list was on no sheet (ADR-023).
  if (!trusted(n)) return null;
  const { results } = await DB.prepare(`SELECT v.check_name AS agent, v.cited, (SELECT f.r2_key FROM fact_sheets f WHERE f.run_id = v.run_id AND f.symbol = v.symbol AND f.agent = v.check_name ORDER BY f.rowid DESC LIMIT 1) AS file
    FROM verdicts v WHERE v.symbol = ?1 AND v.check_name IN ('fundamentals', 'sentiment') AND v.cited IS NOT NULL
      AND v.run_id = (SELECT id FROM runs WHERE account_id = ?2 AND kind = 'daily' ORDER BY london_date DESC LIMIT 1) ORDER BY v.check_name`).bind(n.names[0]?.symbol ?? '', accountId).all<{ agent: 'fundamentals' | 'sentiment'; cited: string; file: string | null }>();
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
