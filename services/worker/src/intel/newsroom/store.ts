// The newsroom's own tables, and the one table of the engine it writes from (docs/46-database.md). Everything is added once and never changed (ADR-042).
import { london } from '../../run/schedule.ts';
import { instant } from '../../storage/asof.ts';
import { appendTogether } from '../../storage/journal.ts';
import { writeRows } from '../../storage/write.ts';
import type { Graphic } from '../../../../../packages/shared/schemas/newsroom.ts';
import type { Article } from './answer.ts';
import { REVISED, type Note } from './corrections.ts';
import type { MacroRow, Source } from './economy.ts';
import type { Kind, NewsSheet } from './facts.ts';
import type { Tried } from './plan.ts';
import type { Refusal } from './write.ts';

const DAY = 86_400_000, back = (at: string, days: number): string => new Date(Date.parse(at) - days * DAY).toISOString();
/** So long an article is held against the records behind it. */
export const WATCHED_DAYS = 100;

/** What the economy's offices had said by then, every version of it: thirteen months of figures and the days of the watched articles. */
export async function macroRowsAsOf(db: D1Database, asOf: string, sources: readonly string[]): Promise<MacroRow[]> {
  const at = instant(asOf);
  return (await db.prepare(`SELECT id, series, period, value, unit, title, state, source, url, at, fetched_at AS fetchedAt FROM intel_macro
    WHERE fetched_at <= ?1 AND source IN (SELECT value FROM json_each(?2)) AND (state = 'due' AND at > ?3 OR state = 'news' AND at > ?4 OR state = 'out' AND (at > ?3 OR series NOT LIKE 'us_yield%')) ORDER BY series, period, fetched_at`)
    .bind(at, JSON.stringify(sources), back(at, WATCHED_DAYS + 45), back(at, 9)).all<MacroRow>()).results;
}

/** What was written or dropped for the days since. */
export async function triedSince(db: D1Database, day: string): Promise<Tried[]> {
  const { results } = await db.prepare(`SELECT id, kind, subject, london_date AS day, 1 AS written FROM intel_news_articles WHERE london_date >= ?1 UNION ALL SELECT id, kind, subject, london_date, 0 FROM intel_news_drops WHERE london_date >= ?1`).bind(day).all<Omit<Tried, 'written'> & { written: number }>();
  return results.map(r => ({ ...r, written: r.written === 1 }));
}

interface Made { sheet: NewsSheet; day: string; model: string; prompt: string; micro: number }
/** An article that waits for the chief editor, and its sheet: both or neither. */
export async function addArticle(db: D1Database, m: Made & { article: Article; rewritten: boolean; significance: number; graphics: readonly Graphic[]; sources: readonly Source[]; names: readonly string[]; editor: string; at: string }): Promise<void> {
  const told = linesOf(m.article);
  await appendTogether(db, [
    ['intel_news_sheets', { id: m.sheet.id, as_of: m.sheet.as_of, sheet: JSON.stringify(m.sheet) }],
    ['intel_news_articles', {
      id: m.sheet.id, kind: m.sheet.kind, subject: m.sheet.subject, london_date: m.day, title: m.article.title.text, standfirst: m.article.standfirst.text, body: JSON.stringify(m.article), graphics: JSON.stringify(m.graphics), names: JSON.stringify(m.names),
      sources: JSON.stringify(m.sources.filter(s => s.facts.some(f => told.has(f)))), significance: m.significance, written_at: m.at, model: m.model, editor_model: m.editor, prompt_version: m.prompt, rewritten: m.rewritten ? 1 : 0, cost_micro_usd: m.micro,
    }],
  ]);
}
/** What was refused, by which layer and rule. The draft is kept for whoever works on the rules, and no answer of the API holds it. */
export async function drop(db: D1Database, m: Made & { layer: string; problems: readonly Refusal[]; draft: Article | null; at: string }): Promise<void> {
  await appendTogether(db, [
    ['intel_news_sheets', { id: m.sheet.id, as_of: m.sheet.as_of, sheet: JSON.stringify(m.sheet) }],
    ['intel_news_drops', { id: m.sheet.id, kind: m.sheet.kind, subject: m.sheet.subject, london_date: m.day, layer: m.layer, reasons: JSON.stringify(m.problems), draft: m.draft && JSON.stringify(m.draft), dropped_at: m.at, model: m.model, prompt_version: m.prompt, cost_micro_usd: m.micro }],
  ]);
}

/** Every line that an article names. */
export const linesOf = (a: Article): Set<string> => new Set([a.title, a.standfirst, ...a.paragraphs.flatMap(p => p.sentences)].flatMap(s => s.facts));
export interface Waiting { id: string; kind: Kind; body: string; sheet: string; written_at: string }
/** The articles nobody has decided on yet. */
export const waiting = async (db: D1Database): Promise<Waiting[]> => (await db.prepare(`SELECT a.id, a.kind, a.body, a.written_at, s.sheet FROM intel_news_articles a JOIN intel_news_sheets s ON s.id = a.id
  WHERE NOT EXISTS (SELECT 1 FROM intel_news_decisions d WHERE d.article_id = a.id) ORDER BY a.significance DESC, a.id`).all<Waiting>()).results;
export interface Decision { article_id: string; verdict: 'published' | 'dropped'; place: number | null; layer: 'code again' | 'chief editor'; why: string | null }
/** An edition comes out in one statement: all of it or nothing. */
export const decide = (db: D1Database, edition: string, all: readonly Decision[], at: string): Promise<number> => writeRows(db, `INSERT INTO intel_news_decisions (article_id, edition, verdict, place, layer, why, decided_at)
  SELECT j.value ->> 'article_id', j.value ->> 'edition', j.value ->> 'verdict', j.value ->> 'place', j.value ->> 'layer', j.value ->> 'why', j.value ->> 'at' FROM json_each(?1) j WHERE NOT EXISTS (SELECT 1 FROM intel_news_decisions d WHERE d.article_id = j.value ->> 'article_id')`, all.map(d => ({ ...d, edition, at })));

/** The published articles that may still have to be corrected, with the lines each of them names. */
export async function watched(db: D1Database, asOf: string): Promise<{ sheet: NewsSheet; told: Set<string> }[]> {
  const { results } = await db.prepare(`SELECT s.sheet, a.body FROM intel_news_decisions d JOIN intel_news_articles a ON a.id = d.article_id JOIN intel_news_sheets s ON s.id = a.id WHERE d.verdict = 'published' AND d.decided_at > ?1 AND NOT EXISTS (SELECT 1 FROM intel_news_notes n WHERE n.article_id = a.id AND n.state = 'withdrawn')`).bind(back(asOf, WATCHED_DAYS)).all<{ sheet: string; body: string }>();
  return results.map(r => ({ sheet: JSON.parse(r.sheet) as NewsSheet, told: linesOf(JSON.parse(r.body) as Article) }));
}
export const addNotes = (db: D1Database, notes: readonly Note[], at: string): Promise<number> => writeRows(db, `INSERT OR IGNORE INTO intel_news_notes (id, article_id, state, text, record, noted_at)
  SELECT j.value ->> 'id', j.value ->> 'article_id', j.value ->> 'state', j.value ->> 'text', j.value ->> 'record', j.value ->> 'at' FROM json_each(?1) j`, notes.map(n => ({ ...n, at })));

// ---------- what the screens read ----------
export interface ArticleRow { /** 1: a figure it tells was revised since. */ revised: number; id: string; kind: Kind; title: string; standfirst: string; body: string; graphics: string; names: string; sources: string; published_at: string }
export interface NoteRow { state: 'correction' | 'withdrawn'; text: string; noted_at: string }
const PUBLISHED = `SELECT a.id, a.kind, a.title, a.standfirst, a.body, a.graphics, a.names, a.sources, d.decided_at AS published_at, EXISTS (SELECT 1 FROM intel_news_notes n WHERE n.article_id = a.id AND n.noted_at <= ?1 AND substr(n.text, 1, ${REVISED.length}) = '${REVISED}') AS revised FROM intel_news_decisions d JOIN intel_news_articles a ON a.id = d.article_id WHERE d.verdict = 'published' AND d.decided_at <= ?1`;
/** More than a day has articles, so that the last day asked for is there as a whole. */
const A_DAY = 48;
/** Newest edition first and each in its chief editor's order, without the withdrawn; of one day, those with a figure revised since come last. `symbol`: only those about this name. */
export async function publishedArticles(db: D1Database, { asOf, most, symbol = null, not = null }: { asOf: string; most: number; symbol?: string | null; not?: string | null }): Promise<ArticleRow[]> {
  const { results } = await db.prepare(`${PUBLISHED} AND (?3 IS NULL OR EXISTS (SELECT 1 FROM json_each(a.names) WHERE value = ?3)) AND (?4 IS NULL OR a.id <> ?4)
    AND NOT EXISTS (SELECT 1 FROM intel_news_notes n WHERE n.article_id = a.id AND n.state = 'withdrawn' AND n.noted_at <= ?1) ORDER BY d.decided_at DESC, d.place, a.id LIMIT ?2`).bind(instant(asOf), most + A_DAY, symbol, not).all<ArticleRow>(), day = (a: ArticleRow): string => london(Date.parse(a.published_at)).date;
  return results.sort((a, b) => (day(a) === day(b) ? a.revised - b.revised : day(a) < day(b) ? 1 : -1)).slice(0, most);
}
export async function articleById(db: D1Database, id: string, asOf: string): Promise<{ article: ArticleRow; notes: NoteRow[] } | null> {
  const [found, notes] = await db.batch([db.prepare(`${PUBLISHED} AND a.id = ?2`).bind(instant(asOf), id), db.prepare('SELECT state, text, noted_at FROM intel_news_notes WHERE article_id = ?1 AND noted_at <= ?2 ORDER BY noted_at, id').bind(id, instant(asOf))]);
  const article = (found!.results as ArticleRow[])[0];
  return article ? { article, notes: notes!.results as NoteRow[] } : null;
}

/** What became of the articles of those days: published, withdrawn since, or refused, by which layer and for which reason of its closed list, the first of them. What code pointed at in a draft stays here. */
export interface Fate { subject: string; kind: string; verdict: 'published' | 'withdrawn' | 'dropped'; layer: string | null; why: string | null; word: string | null }
export const fatesSince = async (db: D1Database, asOf: string, since: string): Promise<Fate[]> => (await db.prepare(`SELECT a.subject, a.kind, CASE WHEN d.verdict = 'published' AND EXISTS (SELECT 1 FROM intel_news_notes n WHERE n.article_id = a.id AND n.state = 'withdrawn' AND n.noted_at <= ?1) THEN 'withdrawn' ELSE d.verdict END AS verdict, d.layer, d.why, NULL AS word FROM intel_news_decisions d JOIN intel_news_articles a ON a.id = d.article_id WHERE d.decided_at > ?2 AND d.decided_at <= ?1
  UNION ALL SELECT subject, kind, 'dropped', layer, reasons ->> '$[0].why', CASE WHEN layer = 'code' THEN NULL ELSE reasons ->> '$[0].word' END FROM intel_news_drops WHERE dropped_at > ?2 AND dropped_at <= ?1`).bind(instant(asOf), since).all<Fate>()).results;
