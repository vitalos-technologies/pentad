// What the Intelligence Engine reads from outside, as it came (docs/36-intelligence.md, migration 0027). Rows are only added: the same one twice is one.
import type { EventType } from '@pentad/shared/schemas';
import type { InsiderLine } from '../providers/ownership.ts';
import { instant } from './asof.ts';
import { distinct, writeRows } from './write.ts';

/** One try at a source and slot. `id` is made of both and the number of the try, so that a step that runs again writes it once. */
export interface Try { source: string; slot: string; number: number; ok: boolean; items: number; kept: number; bytes: number; newestAt: string | null; note: string | null; startedAt: string; finishedAt: string }
export async function addTry(db: D1Database, t: Try): Promise<void> {
  await db.prepare('INSERT OR IGNORE INTO intel_fetches (id, source, slot, ok, items, kept, bytes, newest_at, note, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(`${t.source}:${t.slot}:${t.number}`, t.source, t.slot, t.ok ? 1 : 0, t.items, t.kept, t.bytes, t.newestAt, t.note?.slice(0, 500) ?? null, t.startedAt, t.finishedAt).run();
}

/** How each of these slots stands: whether it was read, how often it was tried and when last. One that was never tried is not there. */
export interface Stand { done: boolean; tries: number; at: string }
export async function standsOf(db: D1Database, source: string, slots: readonly string[]): Promise<Map<string, Stand>> {
  const { results } = await db.prepare('SELECT slot, MAX(ok) AS done, COUNT(*) AS tries, MAX(finished_at) AS at FROM intel_fetches WHERE source = ?1 AND slot IN (SELECT value FROM json_each(?2)) GROUP BY slot').bind(source, JSON.stringify(slots)).all<{ slot: string; done: number; tries: number; at: string }>();
  return new Map(results.map(r => [r.slot, { done: r.done === 1, tries: r.tries, at: r.at }]));
}
/** A file that came whole so many times and could not be read will not be read: it is as good as not there. */
export const TRIES_TO_READ = 3;
/** Those of the slots that are still to be had: not read yet, and never answered with "there is none" (404). */
export const slotsLeft = async (db: D1Database, source: string, slots: readonly string[]): Promise<string[]> =>
  (await db.prepare(`SELECT j.value AS slot FROM json_each(?2) j WHERE NOT EXISTS (SELECT 1 FROM intel_fetches f WHERE f.source = ?1 AND f.slot = j.value AND (f.ok = 1 OR f.note LIKE '%(404)%'))
    AND (SELECT COUNT(*) FROM intel_fetches f WHERE f.source = ?1 AND f.slot = j.value AND f.note LIKE '% unreadable%') < ?3 ORDER BY j.key`).bind(source, JSON.stringify(slots), TRIES_TO_READ).all<{ slot: string }>()).results.map(r => r.slot);

export interface Article {
  id: string; url: string; site: string; ownerKey: string; standing: 0 | 1 | 2 | 3; titleKey: string; sig: string; tone: number | null; words: number | null; themes: string; eventType: EventType | null; direction: -1 | 0 | 1; publishedAt: string | null;
  mentions: { symbol: string; confidence: number; state: 'counts' | 'aside'; why: string }[];
}
/** `seenAt` is the time of the file, `fetchedAt` when we read it. An article that comes again in a later file stays as it was first seen. */
export async function addArticles(db: D1Database, articles: readonly Article[], seenAt: string, fetchedAt: string): Promise<number> {
  const at = { seenAt, fetchedAt };
  const added = await writeRows(db, `INSERT OR IGNORE INTO intel_articles (id, url, site, owner_key, standing, title_key, sig, tone, words, themes, event_type, direction, published_at, seen_at, fetched_at)
    SELECT j.value ->> 'id', j.value ->> 'url', j.value ->> 'site', j.value ->> 'ownerKey', j.value ->> 'standing', j.value ->> 'titleKey', j.value ->> 'sig', j.value ->> 'tone', j.value ->> 'words', j.value ->> 'themes', j.value ->> 'eventType', j.value ->> 'direction', j.value ->> 'publishedAt',
      j.value ->> 'seenAt', j.value ->> 'fetchedAt' FROM json_each(?1) j`, articles.map(a => ({ ...a, mentions: undefined, organisations: undefined, ...at })));
  // With the time the article has, which can be an earlier file's.
  await writeRows(db, `INSERT OR IGNORE INTO intel_mentions (article_id, symbol, confidence, state, why, seen_at)
    SELECT a.id, j.value ->> 'symbol', j.value ->> 'confidence', j.value ->> 'state', j.value ->> 'why', a.seen_at FROM json_each(?1) j JOIN intel_articles a ON a.id = j.value ->> 'articleId'`, articles.flatMap(a => a.mentions.map(m => ({ ...m, articleId: a.id }))));
  return added;
}

export interface Insider extends InsiderLine { symbol: string; accession: string; filedAt: string; url: string; fetchedAt: string }
/**
 * The lines of one form. An amended form says most lines again, and the days before are read newest first, so that it can come before the form it
 * amends. Whichever of the two is read first stands: of the other only what that person had not told of that day and kind is added. Two forms that
 * amend nothing never stand in each other's way: a long one is filed in parts.
 */
export const addInsiders = (db: D1Database, rows: readonly Insider[], amended: boolean): Promise<number> => writeRows(db, `INSERT OR IGNORE INTO intel_insiders
    (id, symbol, accession, person_key, person, role, title, kind, code, planned, qty, price, value_cents, held_after, traded_on, filed_at, url, fetched_at, amended)
  SELECT j.value ->> 'id', j.value ->> 'symbol', j.value ->> 'accession', j.value ->> 'personKey', j.value ->> 'person', j.value ->> 'role', j.value ->> 'title', j.value ->> 'kind', j.value ->> 'code', j.value ->> 'planned', j.value ->> 'qty', j.value ->> 'price', j.value ->> 'valueCents',
    j.value ->> 'heldAfter', j.value ->> 'tradedOn', j.value ->> 'filedAt', j.value ->> 'url', j.value ->> 'fetchedAt', j.value ->> 'amended' FROM json_each(?1) j
  WHERE NOT EXISTS (SELECT 1 FROM intel_insiders b WHERE b.symbol = j.value ->> 'symbol' AND b.person_key = j.value ->> 'personKey' AND b.traded_on = j.value ->> 'tradedOn' AND b.code = j.value ->> 'code' AND b.accession <> j.value ->> 'accession'
    AND (b.amended = 1 OR j.value ->> 'amended' = 1))`,
rows.map(r => ({ ...r, id: `${r.accession}:${r.line}:${r.symbol}`, amended: amended ? 1 : 0 })));

export interface CompanyEvent { symbol: string; type: EventType; direction: -1 | 0 | 1; weight: 1 | 2 | 3; lastsDays: number; confidence: number; standing: 'confirmed' | 'reported'; source: string; ref: string; url: string; detail: string | null; announcedAt: string; fetchedAt: string }
export const addCompanyEvents = (db: D1Database, rows: readonly CompanyEvent[]): Promise<number> => writeRows(db, `INSERT OR IGNORE INTO intel_events (id, symbol, type, direction, weight, lasts_days, confidence, standing, source, ref, url, detail, announced_at, fetched_at)
  SELECT j.value ->> 'id', j.value ->> 'symbol', j.value ->> 'type', j.value ->> 'direction', j.value ->> 'weight', j.value ->> 'lastsDays', j.value ->> 'confidence', j.value ->> 'standing', j.value ->> 'source', j.value ->> 'ref', j.value ->> 'url', j.value ->> 'detail', j.value ->> 'announcedAt', j.value ->> 'fetchedAt'
  FROM json_each(?1) j`, rows.map(r => ({ ...r, id: `${r.source}:${r.ref}:${r.type}:${r.symbol}` })));

export interface MacroRow { series: string; period: string; value: string | null; unit: string | null; title: string; state: 'due' | 'out' | 'news'; source: string; url: string; at: string }
/** Figures and releases that are out. A figure that is changed later is a row of its own: the newest one of a series and period counts. */
export const addMacro = (db: D1Database, rows: readonly MacroRow[], fetchedAt: string): Promise<number> => addMacroRows(db, distinct(rows.map(r => ({ ...r, id: `${r.source}:${r.series}:${r.period}:${r.value ?? r.url}`, fetchedAt })), r => r.id));
const addMacroRows = (db: D1Database, rows: readonly (MacroRow & { id: string; fetchedAt: string })[]): Promise<number> => writeRows(db, `INSERT OR IGNORE INTO intel_macro (id, series, period, value, unit, title, state, source, url, at, fetched_at)
  SELECT j.value ->> 'id', j.value ->> 'series', j.value ->> 'period', j.value ->> 'value', j.value ->> 'unit', j.value ->> 'title', j.value ->> 'state', j.value ->> 'source', j.value ->> 'url', j.value ->> 'at', j.value ->> 'fetchedAt' FROM json_each(?1) j`, rows);

/**
 * The days ahead that one source gives are one answer: it is stored whole when any of it changed, so a day that was moved is gone from the newest
 * answer. Days that are over drop out by themselves and are no change.
 */
export async function addDays(db: D1Database, source: string, days: readonly Omit<MacroRow, 'state' | 'source' | 'value' | 'unit'>[], fetchedAt: string): Promise<number> {
  const words = (all: readonly { series: string; at: string; title: string }[]): string => JSON.stringify(all.filter(d => d.at > fetchedAt).map(d => [d.series, d.at, d.title]).sort());
  const before = await db.prepare("SELECT series, at, title FROM intel_macro WHERE source = ?1 AND state = 'due' AND fetched_at = (SELECT MAX(fetched_at) FROM intel_macro WHERE source = ?1 AND state = 'due')").bind(source).all<{ series: string; at: string; title: string }>();
  if (words(before.results) === words(days)) return 0;
  return addMacroRows(db, days.map(d => ({ ...d, id: `${source}:${d.series}:${d.period}:due:${fetchedAt}`, state: 'due', source, value: null, unit: null, fetchedAt })));
}
/** What is due after a moment, as each source's newest answer by then has it. */
export const daysAheadAsOf = async (db: D1Database, asOf: string): Promise<(Omit<MacroRow, 'value' | 'unit'> & { fetchedAt: string })[]> =>
  (await db.prepare(`SELECT t.series, t.period, t.title, t.state, t.source, t.url, t.at, t.fetched_at AS fetchedAt FROM intel_macro t WHERE t.state = 'due' AND t.at > ?1
    AND t.fetched_at = (SELECT MAX(v.fetched_at) FROM intel_macro v WHERE v.source = t.source AND v.state = 'due' AND v.fetched_at <= ?1) ORDER BY t.at, t.series`).bind(instant(asOf)).all<Omit<MacroRow, 'value' | 'unit'> & { fetchedAt: string }>()).results;

/** By name and UTC day. A value that is changed in the course of its day is a row of its own. */
export const addMoods = (db: D1Database, name: string, moods: readonly { day: string; value: number; label: string }[], fetchedAt: string): Promise<number> => writeRows(db, `INSERT OR IGNORE INTO intel_moods (id, name, day, value, label, fetched_at)
  SELECT j.value ->> 'id', j.value ->> 'name', j.value ->> 'day', j.value ->> 'value', j.value ->> 'label', j.value ->> 'fetchedAt' FROM json_each(?1) j`, moods.map(m => ({ ...m, id: `${name}:${m.day}:${m.value}`, name, fetchedAt })));
