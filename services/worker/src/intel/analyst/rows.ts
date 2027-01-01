// The stored rows an analyst's sheet is made from (docs/36-intelligence.md section 5), as of a moment: nothing that was fetched later is read.
import config from '../../../../../config/intelligence.json' with { type: 'json' };
import { londonDate } from '@pentad/core/days';
import type { Env } from '../../env.ts';
import { mayGoToTheModel } from '../../agents/sources.ts';
import { instant } from '../../storage/asof.ts';
import { namesOn } from '../../storage/universe.ts';
import { VERSION } from './prompt.ts';
import type { EventRow, FindingRow, Holding, InsiderRow, MacroRow, MoodRow, ReadingRow, Rows, StoryRow } from './sheet.ts';

const DAY = 86_400_000;
export const back = (asOf: string, days: number): string => new Date(Date.parse(asOf) - days * DAY).toISOString();
/** A story stays on the sheet this long after it was last seen. */
const STORY_DAYS = config.stories.too_old_hours / 24;

export interface Covered { symbol: string; name: string; crypto: boolean }
/** The names in the list in force on that London day, and those that are held and have left it. A name goes by its symbol when the model may not see who gave it. */
export async function coveredOn(env: Pick<Env, 'DB' | 'DATA_SOURCE'>, day: string, held: readonly string[]): Promise<Covered[]> {
  const may: ReadonlySet<string> = mayGoToTheModel(env.DATA_SOURCE);
  return (await namesOn(env.DB, day, held)).map(n => ({ symbol: n.symbol, name: n.nameSource !== null && (n.nameSource === 'symbol' || may.has(n.nameSource)) ? n.name : n.symbol.split('/')[0]!, crypto: n.assetClass === 'crypto' }));
}

/** How large a part of the portfolio each holding is, in three words. No amount leaves the Worker. */
export async function holdings(db: D1Database, asOf: string): Promise<Map<string, Holding>> {
  const row = await db.prepare('SELECT positions_json AS held, value_cents AS all_cents FROM equity_snapshots WHERE taken_at <= ? ORDER BY taken_at DESC LIMIT 1').bind(asOf).first<{ held: string; all_cents: number }>();
  const held = row ? JSON.parse(row.held) as { symbol: string; value_cents: number | null }[] : [];
  return new Map(held.map(h => { const bps = h.value_cents === null || row!.all_cents <= 0 ? 0 : Math.floor(h.value_cents * 10_000 / row!.all_cents); return [h.symbol, bps < 200 ? 'small' : bps > 500 ? 'large' : 'middling']; }));
}

const READINGS = JSON.stringify(['overall', 'news', 'momentum', 'insiders', 'events', 'reaction', 'sector', 'macro', 'risk', 'opportunity', 'confidence']);
/** The newest of each reading of each subject by then. */
export async function readingsBy(db: D1Database, subjects: readonly string[], asOf: string, only = READINGS): Promise<ReadingRow[]> {
  const out: ReadingRow[] = [];
  for (let k = 0; k < subjects.length; k += 50) {
    const { results } = await db.prepare(`SELECT r.subject, r.reading, r.value, r.level, r.direction, r.freshness, r.why, r.parts, r.evidence, r.as_of FROM json_each(?1) s CROSS JOIN json_each(?2) k
      JOIN intel_readings r ON r.rowid = (SELECT x.rowid FROM intel_readings x WHERE x.subject = s.value AND x.reading = k.value AND x.as_of <= ?3 ORDER BY x.as_of DESC LIMIT 1)`)
      .bind(JSON.stringify(subjects.slice(k, k + 50)), only, asOf).all<ReadingRow>();
    out.push(...results);
  }
  return out;
}

const STORY = 'id, symbol, event_type, direction, articles, sites, best_standing, tone, lead_url, lead_site, first_seen, last_seen', INSIDER = 'id, symbol, role, kind, planned, qty, value_cents, held_after, traded_on, url';
const EVENT = 'id, symbol, type, direction, weight, standing, source, ref, url, detail, announced_at', MACRO = 'id, period, value, unit, title, state, source, url, at, NULL AS text';
const FINDING = 'id, kind, subject, level, body', OPEN = 'opened_at <= ?2 AND (closed_at IS NULL OR closed_at > ?2)';

/**
 * What came in the last days and what is due in the next: of a figure its newest only, and of the days ahead those that still stand, which a source's
 * newest answer has all of. A day without a time counts until it is over.
 */
const ECONOMY = `SELECT ${MACRO} FROM intel_macro m WHERE fetched_at <= ?2 AND CASE state
    WHEN 'due' THEN at >= IIF(length(at) = 10, substr(?2, 1, 10), ?2) AND at <= ?3 AND fetched_at = (SELECT MAX(n.fetched_at) FROM intel_macro n WHERE n.source = m.source AND n.state = 'due' AND n.fetched_at <= ?2)
    WHEN 'out' THEN at BETWEEN ?1 AND ?2 AND m.rowid = (SELECT n.rowid FROM intel_macro n WHERE n.series = m.series AND n.state = 'out' AND n.fetched_at <= ?2 ORDER BY n.period DESC, n.fetched_at DESC LIMIT 1)
    ELSE at BETWEEN ?1 AND ?2 END ORDER BY ABS(julianday(at) - julianday(?2)), id LIMIT 40`;

/** The page of a filing as it was kept when it was read: the press release first, then the form itself. Once for a filing, however many events it has. */
async function withPages(raw: R2Bucket, events: readonly (Omit<EventRow, 'text'> & { ref: string })[]): Promise<EventRow[]> {
  const seen = new Set<string>();
  return Promise.all(events.map(async ({ ref, ...e }) => {
    if (e.source !== 'sec' || seen.has(ref) || !/^[\w-]+$/.test(ref)) return { ...e, text: null };
    seen.add(ref);
    const kept = await raw.get(`intel/filings/${ref}.json.gz`);
    if (!kept) return { ...e, text: null };
    const { release, page } = await new Response(kept.body.pipeThrough(new DecompressionStream('gzip'))).json<{ release?: string | null; page?: string | null }>();
    return { ...e, text: [release, page].filter(Boolean).join('\n') || null };
  }));
}
/** What the last report said had changed, so that it isn't told as new again. One that was written under other rules may hold what these leave out. */
async function lastSaid(db: D1Database, subject: string, asOf: string): Promise<string[]> {
  const body = await db.prepare("SELECT body FROM intel_reports WHERE subject = ? AND outcome = 'ok' AND as_of <= ? AND prompt_version = ? ORDER BY created_at DESC LIMIT 1").bind(subject, asOf, VERSION).first<string>('body');
  return body === null ? [] : (JSON.parse(body) as { changed: { text: string }[] }).changed.map(s => s.text);
}

/** Where the events and the economy's figures and days came from that these rest on. */
export async function sourcesOf(db: D1Database, readings: readonly ReadingRow[], findings: readonly FindingRow[] = []): Promise<Map<string, string>> {
  const ids = [...readings.map(r => JSON.parse(r.evidence) as unknown), ...findings.map(f => (JSON.parse(f.body) as { evidence?: unknown }).evidence)].flatMap(e => (Array.isArray(e) ? e as { id: string }[] : [])).map(e => e.id);
  const { results } = await db.prepare('SELECT id, source FROM intel_macro WHERE id IN (SELECT value FROM json_each(?1)) UNION SELECT id, source FROM intel_events WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify([...new Set(ids)])).all<{ id: string; source: string }>();
  return new Map(results.map(r => [r.id, r.source]));
}

export interface Around { covered: ReadonlyMap<string, Covered>; held: ReadonlyMap<string, Holding> }
export interface Linked { symbol: string; how: string }
const namesFor = (covered: Around['covered'], symbols: readonly string[]): Map<string, string> => new Map(symbols.flatMap(s => { const c = covered.get(s); return c ? [[s, c.name]] : []; }));

export async function rowsOfName(env: Pick<Env, 'DB' | 'RAW'>, of: Covered, asOf: string, around: Around, links: readonly Linked[] = []): Promise<Rows> {
  const db = env.DB, at = instant(asOf), { symbol } = of, all = async <T>(sql: string, ...given: string[]): Promise<T[]> => (await db.prepare(sql).bind(symbol, at, ...given).all<T>()).results;
  const [readings, before, stories, insiders, events, findings, said, others] = await Promise.all([
    readingsBy(db, [symbol], at), readingsBy(db, [symbol], back(at, config.direction.days)),
    all<StoryRow>(`SELECT ${STORY} FROM intel_stories WHERE symbol = ?1 AND last_seen BETWEEN ?3 AND ?2 AND updated_at <= ?2 ORDER BY sites DESC, best_standing DESC, last_seen DESC, id LIMIT 12`, back(at, STORY_DAYS)),
    all<InsiderRow>(`SELECT ${INSIDER} FROM intel_insiders WHERE symbol = ?1 AND filed_at BETWEEN ?3 AND ?2 AND fetched_at <= ?2 ORDER BY kind IN ('buy','sale') DESC, traded_on DESC, id LIMIT 8`, back(at, config.insiders.days)),
    all<Omit<EventRow, 'text'> & { ref: string }>(`SELECT ${EVENT} FROM intel_events WHERE symbol = ?1 AND announced_at BETWEEN ?3 AND ?2 AND fetched_at <= ?2 ORDER BY announced_at DESC, weight DESC, id LIMIT 10`, back(at, config.events.days)),
    all<FindingRow>(`SELECT ${FINDING} FROM intel_findings WHERE subject = ?1 AND ${OPEN} ORDER BY strength DESC LIMIT 4`),
    lastSaid(db, symbol, at), readingsBy(db, links.map(l => l.symbol), at, '["overall"]'),
  ]);
  // Those that its reading of the economy rests on, and no others: the rest would be the same on every sheet.
  const macroIds = readings.filter(r => r.reading === 'macro').flatMap(r => JSON.parse(r.evidence) as { kind: string; id: string }[]).filter(e => e.kind === 'macro').map(e => e.id);
  const macro = macroIds.length ? (await db.prepare(`SELECT ${MACRO} FROM intel_macro WHERE id IN (SELECT value FROM json_each(?1)) AND fetched_at <= ?2 ORDER BY at, id LIMIT 40`).bind(JSON.stringify(macroIds), at).all<MacroRow>()).results : [];
  const connected = others.map(reading => ({ symbol: reading.subject, how: links.find(l => l.symbol === reading.subject)!.how, reading })).sort((a, b) => Math.abs(b.reading.value ?? 0) - Math.abs(a.reading.value ?? 0));
  return {
    subject: symbol, name: of.name, crypto: of.crypto, asOf: at, readings, before, stories, insiders, events: await withPages(env.RAW, events), macro, moods: [], findings, connected, said,
    held: [{ symbol, as: around.held.get(symbol) ?? 'no' }], names: namesFor(around.covered, [symbol, ...connected.map(c => c.symbol)]),
    sources: await sourcesOf(db, [...readings, ...before, ...others], findings),
  };
}

/** The day's market: itself, its sectors and the coins, the names whose overall reading moved most, and the widest of what happened in the last day. */
export async function rowsOfMarket(env: Pick<Env, 'DB' | 'RAW'>, asOf: string, around: Around): Promise<Rows> {
  const db = env.DB, at = instant(asOf), symbols = [...around.covered.keys()], list = JSON.stringify(symbols), day = back(at, 1), all = async <T>(sql: string, ...given: string[]): Promise<T[]> => (await db.prepare(sql).bind(list, at, ...given).all<T>()).results;
  const { results: sectors } = await db.prepare("SELECT DISTINCT subject FROM intel_readings WHERE subject >= 'sector:' AND subject < 'sector;' AND as_of BETWEEN ? AND ?").bind(back(at, 3), at).all<{ subject: string }>();
  const whole = ['market', 'crypto', ...sectors.map(s => s.subject)], then = back(at, config.direction.days), IN = 'symbol IN (SELECT value FROM json_each(?1))';
  const [own, ownBefore, now, before, stories, insiders, events, findings, macro, mood, said] = await Promise.all([
    readingsBy(db, whole, at), readingsBy(db, whole, then), readingsBy(db, symbols, at, '["overall"]'), readingsBy(db, symbols, then, '["overall"]'),
    all<StoryRow>(`SELECT ${STORY} FROM intel_stories WHERE last_seen BETWEEN ?3 AND ?2 AND ${IN} AND updated_at <= ?2 ORDER BY sites DESC, best_standing DESC, id LIMIT 12`, day),
    all<InsiderRow>(`SELECT ${INSIDER} FROM intel_insiders WHERE ${IN} AND filed_at BETWEEN ?3 AND ?2 AND fetched_at <= ?2 AND kind IN ('buy','sale') ORDER BY value_cents DESC, id LIMIT 8`, day),
    all<Omit<EventRow, 'text'> & { ref: string }>(`SELECT ${EVENT} FROM intel_events WHERE ${IN} AND announced_at BETWEEN ?3 AND ?2 AND fetched_at <= ?2 ORDER BY weight DESC, announced_at DESC, id LIMIT 10`, day),
    all<FindingRow>(`SELECT ${FINDING} FROM intel_findings WHERE ${OPEN} AND subject IN (SELECT value FROM json_each(?1)) ORDER BY strength DESC, id LIMIT 4`),
    db.prepare(ECONOMY).bind(back(at, 3), at, back(at, -7)).all<MacroRow>().then(r => r.results),
    db.prepare("SELECT id, name, day, value, label FROM intel_moods WHERE name = 'fear_greed' AND day <= ?1 AND fetched_at <= ?2 ORDER BY day DESC LIMIT 1").bind(londonDate(at), at).all<MoodRow>().then(r => r.results),
    lastSaid(db, 'market', at),
  ]);
  const was = new Map(before.map(r => [r.subject, r.value])), by = (r: ReadingRow): number => Math.abs((r.value ?? 0) - (was.get(r.subject) ?? 0));
  const moved = now.filter(r => r.value !== null && was.get(r.subject) != null && by(r) >= config.direction.moved_by).sort((a, b) => by(b) - by(a) || (a.subject < b.subject ? -1 : 1)).slice(0, 12), held = [...around.held].map(([symbol, as]) => ({ symbol, as }));
  return {
    subject: 'market', name: 'The market', crypto: false, asOf: at, readings: [...own, ...moved], before: [...ownBefore, ...before], stories, insiders, events: await withPages(env.RAW, events), macro, moods: mood, findings, connected: [], said, held,
    names: namesFor(around.covered, [...moved, ...[...stories, ...insiders, ...events].map(r => ({ subject: r.symbol })), ...findings, ...held.map(h => ({ subject: h.symbol }))].map(r => r.subject)),
    sources: await sourcesOf(db, [...own, ...moved, ...ownBefore, ...before], findings),
  };
}
