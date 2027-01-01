// What the Intelligence screens and the alerts read of the engine's tables. Each statement goes through an index, and none reads the
// articles: those are many and only the stories made of them are shown.
import { fromBase64url, toBase64url } from '@pentad/core/passkey';
import { READINGS, type FeedItem, type ReadingName } from '@pentad/shared/schemas';
import {
  eventItem, findingItem, macroItem, reportItem, readingItem, stamp, storyItem, tradeItem,
  type EventRow, type FindingRow, type MacroRow, type ReadingRow, type StoryRow, type TradeRow,
} from './answer-words.ts';
import { nameOfSource } from './source-states.ts';

export const HOUR = 3_600_000, DAY = 24 * HOUR;
export const back = (now: string, ms: number): string => new Date(Date.parse(now) - ms).toISOString();
export const rowsOf = <T>(result: D1Result | undefined): T[] => (result?.results ?? []) as T[];

const STORY = 't.id, t.symbol, t.event_type AS type, t.direction, t.articles, t.sites, t.lead_url AS url, t.lead_site AS site, t.first_seen AS first, t.last_seen AS at';
const EVENT = 't.id, t.symbol, t.type, t.direction, t.weight, t.lasts_days AS lasts, t.confidence, t.standing, t.source, t.url, t.detail, t.announced_at AS at';
const INSIDER = 't.id, t.symbol, t.accession, t.person_key AS personKey, t.person, t.role, t.kind, t.planned, t.qty, t.value_cents AS cents, t.held_after AS heldAfter, t.traded_on AS tradedOn, t.filed_at AS at, t.url';
/** Several lines of one form about one person and one kind of trade are one trade: it goes by the first of them. */
const SAME = 'g.symbol = t.symbol AND g.filed_at = t.filed_at AND g.accession = t.accession AND g.person_key = t.person_key AND g.kind = t.kind AND g.planned IS t.planned';
const FIRST_LINE = `t.id = (SELECT MIN(g.id) FROM intel_insiders g WHERE ${SAME})`;
const TRADE = `t.id, t.symbol, t.role, t.kind, t.planned, t.url, t.traded_on AS tradedOn, t.filed_at AS at, (SELECT group_concat(g.qty, ' ') FROM intel_insiders g WHERE ${SAME}) AS qtys, (SELECT CASE WHEN COUNT(g.value_cents) = COUNT(*) THEN SUM(g.value_cents) END FROM intel_insiders g WHERE ${SAME}) AS cents`;
const FINDING = 't.id, t.kind, t.subject, t.level, t.strength, t.body, t.opened_at AS at, t.changed_at AS changedAt';
const MACRO = "t.id, t.series, t.period, t.value, t.unit, t.title, t.state, t.source, t.url, t.at, (SELECT json_array(b.value, b.unit) FROM intel_macro b WHERE b.series = t.series AND b.state = 'out' AND b.at <= t.at AND (b.at < t.at OR b.period < t.period) ORDER BY b.at DESC, b.period DESC, b.fetched_at DESC LIMIT 1) AS before";
/** An office gives a year of months at once: of what came at one time the newest period stands, as it was last given. */
const NEWEST_PERIOD = "t.id = (SELECT x.id FROM intel_macro x WHERE x.series = t.series AND x.at = t.at AND x.state = 'out' ORDER BY x.period DESC, x.fetched_at DESC LIMIT 1)";
const REPORT = "t.id, t.subject, t.created_at AS at, t.body ->> '$.summary[0].text' AS first";
const READING = 't.id, t.subject, t.reading, t.value, t.level, t.direction, t.freshness, t.why, t.parts, t.evidence, t.as_of AS at';

const newestReadings = (columns: string) => (db: D1Database, subjects: readonly string[], readings: readonly ReadingName[], at: string): D1PreparedStatement =>
  db.prepare(`SELECT ${columns} FROM json_each(?1) s CROSS JOIN json_each(?2) k CROSS JOIN intel_readings t ON t.subject = s.value AND t.reading = k.value AND t.as_of = (SELECT MAX(x.as_of) FROM intel_readings x WHERE x.subject = s.value AND x.reading = k.value AND x.as_of <= ?3)`)
    .bind(JSON.stringify(subjects), JSON.stringify(readings), at);
/** The newest reading of each kind asked for, as of a moment; `valuesAt`, the figure alone. */
export const readingsAt = newestReadings(READING), valuesAt = newestReadings('t.subject, t.reading, t.value');

/** Risks and opportunities that stand now. */
export const openFindings = (db: D1Database): D1PreparedStatement => db.prepare(`SELECT ${FINDING} FROM intel_findings t WHERE t.kind IN ('risk', 'opportunity') AND t.closed_at IS NULL`);

/** What is due from now on, or came out since `since`, up to `until`. A source's newest answer has all its days: one that was moved stands in the older ones only. A yield comes every day and is no release. */
export const macroBetween = (db: D1Database, since: string, now: string, until: string): D1PreparedStatement =>
  db.prepare(`SELECT ${MACRO} FROM intel_macro t WHERE t.at BETWEEN ?1 AND ?3 AND ((t.state = 'due' AND t.at >= ?2 AND t.fetched_at = (SELECT MAX(v.fetched_at) FROM intel_macro v WHERE v.source = t.source AND v.state = 'due' AND v.at >= ?4))
    OR (t.state = 'out' AND t.at <= ?2 AND t.source <> 'treasury' AND ${NEWEST_PERIOD})) ORDER BY t.at, t.id`).bind(since, now, until, back(now, 40 * DAY));

export const reportsOf = (db: D1Database, subject: string, limit: number): D1PreparedStatement =>
  db.prepare("SELECT id, subject, as_of AS at, body, dropped FROM intel_reports WHERE subject = ? AND outcome = 'ok' ORDER BY created_at DESC LIMIT ?").bind(subject, limit);

export const insidersOf = (db: D1Database, symbol: string, from: string, limit: number): D1PreparedStatement =>
  db.prepare(`SELECT ${INSIDER} FROM intel_insiders t WHERE t.symbol = ?1 AND t.filed_at >= ?2 ORDER BY t.filed_at DESC, t.id DESC LIMIT ?3`).bind(symbol, from, limit);
export const eventsOf = (db: D1Database, symbol: string, from: string, now: string, limit: number): D1PreparedStatement =>
  db.prepare(`SELECT ${EVENT} FROM intel_events t WHERE t.symbol = ?1 AND t.announced_at BETWEEN ?2 AND ?3 ORDER BY t.announced_at DESC, t.id DESC LIMIT ?4`).bind(symbol, from, now, limit);

export interface Learned { /** When Pentad read it. */ known: string }
/** What came to be known since `since`: findings that opened or changed, and events and open-market trades no plan had set that are at most three days old. A filing can come days late, and an old one read for the first time is no news. */
export async function learnedOf(db: D1Database, since: string, now: string): Promise<{ findings: FindingRow[]; events: (EventRow & Learned)[]; trades: (TradeRow & Learned)[] }> {
  const young = back(now, 3 * DAY).slice(0, 10);
  const [findings, events, trades] = await db.batch([
    db.prepare(`SELECT ${FINDING} FROM intel_findings t WHERE t.kind IN ('risk', 'opportunity') AND t.closed_at IS NULL AND t.changed_at BETWEEN ?1 AND ?2`).bind(since, now),
    db.prepare(`SELECT ${EVENT}, t.fetched_at AS known FROM intel_events t WHERE t.announced_at BETWEEN ?1 AND ?3 AND t.fetched_at BETWEEN ?2 AND ?3`).bind(young, since, now),
    db.prepare(`SELECT ${TRADE}, t.fetched_at AS known FROM intel_insiders t WHERE t.filed_at BETWEEN ?1 AND ?3 AND t.fetched_at BETWEEN ?2 AND ?3 AND t.kind IN ('buy', 'sale') AND t.planned IS NOT 1 AND ${FIRST_LINE}`).bind(young, since, now),
  ]);
  return { findings: rowsOf(findings), events: rowsOf(events), trades: rowsOf(trades) };
}

// ---- the feed ----
/** A page ends at a time and an id: a whole round of the files has one time. An id can hold an address, so it goes as base64url. */
const CURSOR = /^(\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?)~([\w-]{1,280})$/;
export function cursorOf(text: string): [at: string, id: string] | null {
  const m = CURSOR.exec(text), id = m && fromBase64url(m[2]!);
  return id ? [m[1]!, new TextDecoder().decode(id)] : null;
}

export interface Asked { /** Null: every name. */ symbols: readonly string[] | null; from: string; before: readonly [at: string, id: string]; limit: number; /** Small stories too, that no other site had and no kind is known of. */ all?: boolean }
interface Found { item: FeedItem; at: string; id: string; source: string }
const newestFirst = (a: Found, b: Found): number => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1);

/** Newest first. `next` asks for what came before; null at the end. For all names it reads by time, for some by name. */
export async function feedOf(db: D1Database, asked: Asked): Promise<{ items: FeedItem[]; next: string | null; sources: string[] }> {
  const { from, before: [at, id], limit } = asked;
  const of = (columns: string, table: string, subject: string, time: string, where: string): D1PreparedStatement => db.prepare(
    `SELECT ${columns} FROM ${asked.symbols ? `json_each(?5) s CROSS JOIN ${table} t ON t.${subject} = s.value AND` : `${table} t WHERE`} t.${time} BETWEEN ?1 AND ?2 AND (t.${time} < ?2 OR t.id < ?3)${where} ORDER BY t.${time} DESC, t.id DESC LIMIT ?4`,
  ).bind(from, at, id, limit + 1, ...(asked.symbols ? [JSON.stringify(asked.symbols)] : []));
  const [stories, events, insiders, reports, findings, macro] = await db.batch([
    of(STORY, 'intel_stories', 'symbol', 'last_seen', asked.all ? '' : ' AND (t.event_type IS NOT NULL OR t.sites >= 3)'),
    // What only stories tell stands as the story itself.
    of(EVENT, 'intel_events', 'symbol', 'announced_at', " AND t.standing = 'confirmed'"),
    of(TRADE, 'intel_insiders', 'symbol', 'filed_at', ` AND t.kind IN ('buy', 'sale') AND ${FIRST_LINE}`),
    of(REPORT, 'intel_reports', 'subject', 'created_at', " AND t.outcome = 'ok'"),
    of(`${FINDING}, t.body ->> '$.triggers[0]' AS first`, 'intel_findings', 'subject', 'opened_at', ''),
    ...(asked.symbols ? [] : [of(MACRO, 'intel_macro', 'id', 'at', ` AND (t.state = 'news' OR (t.state = 'out' AND (t.source <> 'treasury' OR t.series = 'us_yield_10y') AND ${NEWEST_PERIOD}))`)]),
  ]);
  const found: Found[] = [
    ...rowsOf<StoryRow>(stories).map(r => ({ item: storyItem(r), at: r.at, id: r.id, source: 'gdelt' })),
    ...rowsOf<EventRow>(events).map(r => ({ item: eventItem(r), at: r.at, id: r.id, source: r.source })),
    ...rowsOf<TradeRow>(insiders).map(r => ({ item: tradeItem(r), at: r.at, id: r.id, source: 'sec' })),
    ...rowsOf<Parameters<typeof reportItem>[0]>(reports).map(r => ({ item: reportItem(r), at: r.at, id: r.id, source: '' })),
    ...rowsOf<FindingRow & { first: string | null }>(findings).map(r => ({ item: findingItem(r, r.first), at: r.at, id: r.id, source: '' })),
    ...rowsOf<MacroRow>(macro).map(r => ({ item: macroItem(r), at: r.at, id: r.id, source: r.source })),
  ].sort(newestFirst);
  const shown = found.slice(0, limit), last = shown.at(-1);
  return { items: shown.map(f => f.item), next: last && found.length > limit ? `${last.at}~${toBase64url(new TextEncoder().encode(last.id))}` : null, sources: [...new Set(shown.map(f => f.source))] };
}

/** The rows that findings rest on, as lines of the feed, by "kind:id". A reading is named by its row or as "NOVA:news", which is the newest. A bar is no line: the trigger says what it showed. */
export async function evidenceOf(db: D1Database, refs: readonly { kind: string; id: string }[]): Promise<{ items: Map<string, FeedItem>; sources: string[] }> {
  const by = (kind: string, sql: string): D1PreparedStatement => db.prepare(sql).bind(JSON.stringify([...new Set(refs.filter(r => r.kind === kind).map(r => r.id))]));
  if (!refs.length) return { items: new Map(), sources: [] };
  const from = (columns: string, table: string): string => `SELECT ${columns} FROM json_each(?1) s CROSS JOIN ${table} t ON t.id = s.value`;
  const named = db.prepare(`SELECT COALESCE(s.value ->> 'as', t.id) AS asked, ${READING} FROM json_each(?1) s CROSS JOIN intel_readings t ON t.id = COALESCE(s.value ->> 'id', (SELECT x.id FROM intel_readings x WHERE x.subject = s.value ->> 'subject' AND x.reading = s.value ->> 'reading' ORDER BY x.as_of DESC LIMIT 1))`)
    .bind(JSON.stringify([...new Set(refs.filter(r => r.kind === 'reading').map(r => r.id))].map(id => { const k = id.lastIndexOf(':'), reading = id.slice(k + 1); return k > 0 && (READINGS as readonly string[]).includes(reading) ? { as: id, subject: id.slice(0, k), reading } : { id }; })));
  const [stories, events, insiders, macro, readings, moods] = await db.batch([
    by('story', from(STORY, 'intel_stories')), by('event', from(EVENT, 'intel_events')), by('insider', `SELECT s.value AS asked, ${TRADE} FROM json_each(?1) s CROSS JOIN intel_insiders r ON r.id = s.value CROSS JOIN intel_insiders t ON t.id = (SELECT MIN(g.id) FROM intel_insiders g WHERE ${SAME.replaceAll('t.', 'r.')})`), by('macro', from(MACRO, 'intel_macro')), named,
    by('mood', from('t.id, t.name, t.day, t.value, t.label', 'intel_moods')),
  ]);
  const items = new Map<string, FeedItem>(), sources = new Set<string>();
  const put = (kind: string, id: string, item: FeedItem, source?: string): void => { items.set(`${kind}:${id}`, item); if (source) sources.add(source); };
  for (const r of rowsOf<StoryRow>(stories)) put('story', r.id, storyItem(r), 'gdelt');
  for (const r of rowsOf<EventRow>(events)) put('event', r.id, eventItem(r), r.source);
  for (const r of rowsOf<TradeRow & { asked: string }>(insiders)) put('insider', r.asked, tradeItem(r), 'sec');
  for (const r of rowsOf<MacroRow>(macro)) put('macro', r.id, macroItem(r), r.source);
  for (const r of rowsOf<ReadingRow & { asked: string }>(readings)) put('reading', r.asked, readingItem(r));
  for (const r of rowsOf<Mood & { id: string }>(moods)) put('mood', r.id, moodItem(r), r.name);
  return { items, sources: [...sources] };
}

export interface Mood { name: string; day: string; value: number; label: string }
const moodItem = (m: Mood & { id: string }): FeedItem => ({ id: m.id, kind: 'macro', symbol: null, line: `Fear and Greed at ${m.value}: ${m.label.toLowerCase()}`, more: null, tone: 'neither', source: nameOfSource(m.name), url: null, at: stamp(m.day), inferred: false });
