// What the app shows of the newsroom (APP-309). Only what was published, as it was known by then; a draft, a dropped article and the lines behind a sentence are on no screen.
import type { ArticleCard, NewsArticle } from '@pentad/shared/schemas';
import config from '../../../../../config/intelligence.json';
import type { Env } from '../../env.ts';
import { named, shownNames } from '../../storage/names.ts';
import { creditsOf } from '../source-states.ts';
import type { Article } from './answer.ts';
import { REVISED } from './corrections.ts';
import { SHOWN_DAYS, type Became } from '../official/official.ts';
import { layerOf, refusedAs } from './fates.ts';
import { BODIES, creditOf } from './notices.ts';
import { articleById, fatesSince, publishedArticles, type ArticleRow } from './store.ts';

/** Each once, however many of its pages are behind the article. */
const creditsFor = (ids: readonly string[]): NewsArticle['credits'] => { const all = [...creditsOf(ids), ...BODIES.filter(b => ids.includes(b.id)).map(creditOf)]; return all.filter((c, k) => all.findIndex(x => x.text === c.text) === k); };
const names = (r: ArticleRow): string[] => JSON.parse(r.names) as string[];
const cardOf = (r: ArticleRow): ArticleCard => ({ id: r.id, kind: r.kind, source: 'Pentad', names: names(r), published_at: r.published_at, title: r.title, standfirst: r.standfirst, cover: { kind: r.kind, seed: r.id }, path: `/news/${r.id}` });
/** The published articles for a list such as the News page's, newest edition first. `symbol`: only those about this name. None while the newsroom is off. */
export const publishedCards = async (db: D1Database, o: { asOf: string; most: number; symbol?: string | null; not?: string | null }): Promise<ArticleCard[]> => (config.on.newsroom ? (await publishedArticles(db, o)).map(cardOf) : []);

/** One article. Of one that was withdrawn, the title and the reason are left. */
export async function readArticle(env: Env, id: string, now: string): Promise<NewsArticle | null> {
  const [found, more, all] = await Promise.all([articleById(env.DB, id, now), publishedCards(env.DB, { asOf: now, most: 5, not: id }), shownNames(env.DB)]);
  if (!found) return null;
  const { article: r, notes } = found, told = notes.map(n => ({ text: n.text, at: n.noted_at })), gone = notes.findIndex(n => n.state === 'withdrawn'), is = gone !== -1, sources = JSON.parse(r.sources) as (NewsArticle['sources'][number] & { of: string })[];
  return {
    as_of: now, mode: env.TRADING_MODE, sample: false, ...cardOf(r), names: names(r).map(s => named(all, s)), ...(is && { standfirst: '' }),
    paragraphs: is ? [] : (JSON.parse(r.body) as Article).paragraphs.map(p => p.sentences.map(s => s.text).join(' ')), graphics: is ? [] : JSON.parse(r.graphics) as NewsArticle['graphics'],
    sources: sources.map(({ name, what, url, at }) => ({ name, what, url, at })), credits: creditsFor(sources.map(s => s.of)), revised: is ? [] : told.filter(n => n.text.startsWith(REVISED)), notes: is ? [] : told.filter(n => !n.text.startsWith(REVISED)), withdrawn: is ? told[gone]! : null, more,
  };
}

/** What became of the last days' official records here, for the page where they stand (INT-086). Null while the newsroom is off. */
export async function becameOf(db: D1Database, asOf: string): Promise<Became | null> {
  if (!config.on.newsroom) return null;
  const fates = await fatesSince(db, asOf, new Date(Date.parse(asOf) - SHOWN_DAYS * 86_400_000).toISOString()), out = fates.filter(f => f.verdict === 'published'), no = fates.filter(f => f.verdict === 'dropped'), written = new Set(out.filter(f => f.kind === 'notice' || f.kind === 'economy').map(f => f.subject));
  return {
    written, refused: new Map(no.filter(f => !written.has(f.subject)).map(f => [f.subject, refusedAs(f)])),
    week: { articles: out.length, refused: [...new Set(no.map(layerOf))].map(by => ({ by, count: no.filter(f => layerOf(f) === by).length })) },
  };
}
