// Articles put together into stories, and how much was written about each name in each hour (docs/36-intelligence.md sections 3 and 4).
// Stories are written over while copies still come in. An hour is counted once, when it is over, and never again.
import config from '../../../../config/intelligence.json' with { type: 'json' };
import { londonDate } from '@pentad/core/days';
import { storiesOf, type Copy, type Story } from '@pentad/core/intel/stories';
import { instant } from '../storage/asof.ts';
import { noteSlow, writeRows } from '../storage/write.ts';
import { namesOn } from '../storage/universe.ts';

const HOUR = 3_600_000, WITHIN = config.stories.same_within_hours, NAMES_A_QUERY = 25;
/** A file that is late is waited for this long. Then the hour is counted with the files that are there. */
const WAIT_HOURS = 3;
const KEPT_HOURS = (config.momentum.baseline_days + 1) * 24;
const iso = (ms: number): string => new Date(ms).toISOString();
/** "2026123112" and back: an hour as GDELT's files are named. */
const stamp = (ms: number): string => iso(ms).replace(/\D/g, '').slice(0, 10);
const hourOf = (s: string): number => Date.parse(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:00:00.000Z`);

interface Article extends Copy { symbol: string }
/** What counts for these names, seen from one moment to another and known by `asOf`. Older than 72 hours when it came, or dated in the future, is no news (INT-023). */
async function articlesOf(db: D1Database, symbols: readonly string[], from: number, to: number, asOf: string): Promise<Map<string, Article[]>> {
  const out = new Map<string, Article[]>(symbols.map(s => [s, []]));
  for (let k = 0; k < symbols.length; k += NAMES_A_QUERY) {
    const { results, meta } = await db.prepare(`SELECT m.symbol, a.id, a.url, a.site, a.owner_key AS ownerKey, a.standing, a.title_key AS titleKey, a.sig, a.tone, a.event_type AS eventType, a.direction, a.seen_at AS seenAt, a.published_at AS publishedAt
      FROM intel_mentions m CROSS JOIN intel_articles a ON a.id = m.article_id WHERE m.symbol IN (SELECT value FROM json_each(?1)) AND m.state = 'counts' AND m.seen_at >= ?2 AND m.seen_at <= ?3 AND a.fetched_at <= ?4`)
      .bind(JSON.stringify(symbols.slice(k, k + NAMES_A_QUERY)), iso(from), iso(to), asOf).all<Article & { publishedAt: string | null }>();
    noteSlow('intel: articles', meta.duration);
    for (const { publishedAt, ...a } of results) {
      const age = publishedAt === null ? 0 : Date.parse(a.seenAt) - Date.parse(publishedAt);
      if (age <= config.stories.too_old_hours * HOUR && age >= -HOUR) out.get(a.symbol)!.push(a);
    }
  }
  return out;
}

export interface StoriesDone { stories: number; hours: number; /** Hours before that are still to be counted. */ left: boolean }
export async function writeStories(db: D1Database, slot: string): Promise<StoriesDone> {
  const asOf = instant(slot), now = Date.parse(asOf), symbols = (await namesOn(db, londonDate(asOf))).map(c => c.symbol);
  if (!symbols.length) return { stories: 0, hours: 0, left: false };
  // A story takes in copies for 72 hours from its first: one that can still grow or be counted began within them, and its copies with it.
  const from = now - 2 * WITHIN * HOUR, since = iso(now - WITHIN * HOUR), articles = await articlesOf(db, symbols, from, now, asOf), all = new Map([...articles].map(([symbol, own]) => [symbol, storiesOf(own, WITHIN)]));
  const rows = [...all].flatMap(([symbol, stories]) => stories.map(s => rowOf(symbol, s))).filter(r => r.firstSeen >= since);
  // Only where something about it is new. A slot that comes late never writes over a later one.
  const written = await writeRows(db, `INSERT INTO intel_stories (id, symbol, event_type, direction, articles, sites, best_standing, tone, lead_url, lead_site, first_seen, last_seen, updated_at)
    SELECT j.value ->> 'id', j.value ->> 'symbol', j.value ->> 'eventType', j.value ->> 'direction', j.value ->> 'articles', j.value ->> 'sites', j.value ->> 'bestStanding', j.value ->> 'tone', j.value ->> 'leadUrl', j.value ->> 'leadSite', j.value ->> 'firstSeen', j.value ->> 'lastSeen', j.value ->> 'asOf' FROM json_each(?1) j WHERE 1
    ON CONFLICT (id) DO UPDATE SET event_type = excluded.event_type, direction = excluded.direction, articles = excluded.articles, sites = excluded.sites, best_standing = excluded.best_standing, tone = excluded.tone, lead_url = excluded.lead_url, lead_site = excluded.lead_site, last_seen = excluded.last_seen, updated_at = excluded.updated_at
    WHERE excluded.updated_at > intel_stories.updated_at AND (excluded.articles, excluded.sites, excluded.event_type, excluded.direction, excluded.last_seen) IS NOT (intel_stories.articles, intel_stories.sites, intel_stories.event_type, intel_stories.direction, intel_stories.last_seen)`, rows.map(r => ({ ...r, asOf })));
  // Two that a later copy showed to be one: the second would count twice.
  for (let k = 0; k < symbols.length; k += NAMES_A_QUERY) {
    const names = new Set(symbols.slice(k, k + NAMES_A_QUERY));
    await db.prepare(`DELETE FROM intel_stories WHERE rowid IN (SELECT s.rowid FROM json_each(?1) n JOIN intel_stories s ON s.symbol = n.value AND s.last_seen >= ?2 WHERE s.first_seen >= ?2 AND s.updated_at <= ?3 AND s.id NOT IN (SELECT value FROM json_each(?4)))`)
      .bind(JSON.stringify([...names]), since, asOf, JSON.stringify(rows.filter(r => names.has(r.symbol)).map(r => r.id))).run();
  }

  const files = await filesRead(db, now), over = Math.floor(now / HOUR) * HOUR, ready = [...files].filter(([h, n]) => h < over && h >= now - WITHIN * HOUR && (n >= 4 || over - h > WAIT_HOURS * HOUR)).map(([h]) => h);
  const { results: had } = await db.prepare('SELECT c.symbol, c.hour FROM json_each(?1) n JOIN intel_counts c ON c.symbol = n.value AND c.hour >= ?2').bind(JSON.stringify(symbols), iso(now - WITHIN * HOUR - HOUR)).all<{ symbol: string; hour: string }>(), counted = new Set(had.map(c => `${c.symbol} ${c.hour}`));
  await addCounts(db, symbols.flatMap(symbol => countsOf(symbol, ready.filter(h => !counted.has(`${symbol} ${iso(h)}`)), articles.get(symbol)!, all.get(symbol)!, files)));
  return { stories: written, hours: ready.length, left: await countBefore(db, symbols, files, asOf) };
}

function rowOf(symbol: string, s: Story<Article>) {
  const first = s.copies[0]!, lead = [...s.copies].sort((a, b) => b.standing - a.standing || (a.seenAt < b.seenAt ? -1 : a.seenAt > b.seenAt ? 1 : a.id < b.id ? -1 : 1))[0]!, tones = s.copies.flatMap(c => (c.tone === null ? [] : [c.tone]));
  return {
    id: `${symbol}:${first.id}`, symbol, eventType: s.eventType, direction: s.direction, articles: s.copies.length, sites: s.sites, bestStanding: lead.standing, tone: tones.length ? Math.round(100 * tones.reduce((a, b) => a + b, 0) / tones.length) / 100 : null,
    leadUrl: lead.url, leadSite: lead.site, firstSeen: first.seenAt, lastSeen: s.copies.at(-1)!.seenAt,
  };
}

// ---------- how much is usual ----------

/** How many of the four files of each hour were read, as far back as the baseline goes or for so many hours. */
async function filesRead(db: D1Database, now: number, hours = KEPT_HOURS): Promise<Map<number, number>> {
  const { results } = await db.prepare("SELECT substr(slot, 1, 10) AS hour, COUNT(DISTINCT slot) AS n FROM intel_fetches WHERE source = 'gdelt' AND slot >= ?1 AND slot <= ?2 AND ok = 1 AND length(slot) = 14 AND finished_at <= ?3 GROUP BY 1").bind(stamp(now - hours * HOUR), stamp(now + HOUR), iso(now)).all<{ hour: string; n: number }>();
  return new Map(results.map(r => [hourOf(r.hour), Math.min(4, r.n)]));
}

/** How many files of the last 72 whole hours were read by then. */
export async function newsFiles(db: D1Database, asOf: string): Promise<number> {
  const over = Math.floor(Date.parse(asOf) / HOUR) * HOUR, files = await filesRead(db, Date.parse(asOf), config.stories.too_old_hours + 1);
  return [...files].reduce((n, [h, read]) => (h < over && h >= over - config.stories.too_old_hours * HOUR ? n + read : n), 0);
}

/** One row for each hour, those without a story included: that nothing was written is what is usual for many. An article without a tone takes that of the others. */
function countsOf(symbol: string, hours: readonly number[], articles: readonly Article[], stories: readonly Story<Article>[], files: ReadonlyMap<number, number>): object[] {
  if (!hours.length) return [];
  const hour = (at: string): number => Math.floor(Date.parse(at) / HOUR) * HOUR, own = new Map<number, Article[]>(), begun = new Map<number, number>();
  for (const a of articles) { const h = hour(a.seenAt); own.set(h, [...own.get(h) ?? [], a]); }
  for (const s of stories) { const h = hour(s.copies[0]!.seenAt); begun.set(h, (begun.get(h) ?? 0) + 1); }
  return hours.map(h => {
    const its = own.get(h) ?? [], tones = its.flatMap(a => (a.tone === null ? [] : [a.tone]));
    return { symbol, hour: iso(h), stories: begun.get(h) ?? 0, articles: its.length, sites: new Set(its.map(a => a.ownerKey)).size, toneSum: tones.length ? tones.reduce((a, b) => a + b, 0) / tones.length * its.length : 0, files: files.get(h)! };
  });
}
const addCounts = (db: D1Database, rows: readonly object[]): Promise<number> => writeRows(db, `INSERT OR IGNORE INTO intel_counts (symbol, hour, stories, articles, sites, tone_sum, files)
  SELECT j.value ->> 'symbol', j.value ->> 'hour', j.value ->> 'stories', j.value ->> 'articles', j.value ->> 'sites', j.value ->> 'toneSum', j.value ->> 'files' FROM json_each(?1) j`, rows);

/**
 * The hours before a name was first counted, 72 of them a call, backwards, for every name that has some left among them: the 30 days that are read when the engine begins, and those of a name that
 * joins the list later. Counted from the day it was first written about, because before that nobody may have looked for it. Files of the past are read
 * the newest first, so an hour waits until the 72 before it were read too: without them an old story would count as a new one. The 31 days begin with a
 * whole hour: an article in the rest of a cut one would be taken for one from before the first count, in every hour again.
 */
async function countBefore(db: D1Database, symbols: readonly string[], files: ReadonlyMap<number, number>, asOf: string): Promise<boolean> {
  const now = Date.parse(asOf), { results } = await db.prepare(`SELECT n.value AS symbol, (SELECT MIN(c.hour) FROM intel_counts c WHERE c.symbol = n.value AND c.hour >= ?2) AS counted, (SELECT MIN(m.seen_at) FROM intel_mentions m WHERE m.symbol = n.value AND m.state = 'counts' AND m.seen_at >= ?2) AS seen FROM json_each(?1) n`)
    .bind(JSON.stringify(symbols), iso(Math.floor(now / HOUR) * HOUR - KEPT_HOURS * HOUR)).all<{ symbol: string; counted: string | null; seen: string | null }>();
  const due = results.flatMap(r => { const until = r.counted ? Date.parse(r.counted) : null, first = r.seen ? Math.floor(Date.parse(r.seen) / HOUR) * HOUR : null; return until !== null && first !== null && first < until ? [{ symbol: r.symbol, first, until }] : []; });
  if (!due.length) return false;
  const until = Math.max(...due.map(d => d.until)), from = until - WITHIN * HOUR, names = due.filter(d => d.until > from), read = (k: number): boolean => files.has(until - (k + 1) * HOUR);
  // Each file's slot is a time. The one that is words says that the days before were all read.
  const past = await db.prepare("SELECT 1 FROM intel_fetches WHERE source = 'gdelt' AND slot > '9' AND ok = 1 LIMIT 1").first();
  if (!past && ![...Array(2 * WITHIN).keys()].every(read)) return true;
  const articles = await articlesOf(db, names.map(n => n.symbol), from - WITHIN * HOUR, until - 1, asOf), hours = [...files.keys()].filter(h => h >= from && h < until);
  await addCounts(db, names.flatMap(d => { const own = articles.get(d.symbol)!; return countsOf(d.symbol, hours.filter(h => h >= d.first && h < d.until), own, storiesOf(own, WITHIN), files); }));
  return hours.length > 0;
}
