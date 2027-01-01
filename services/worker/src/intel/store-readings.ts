// What the readings are worked out from, and where they go (docs/36-intelligence.md section 4). Everything is read as of a moment: no row that
// was fetched later is asked for, and `assess` drops one that got here all the same (INT-030).
import config from '../../../../config/intelligence.json' with { type: 'json' };
import { londonDate } from '@pentad/core/days';
import { parseDecimal } from '@pentad/core/decimal';
import type { Earlier, World } from '@pentad/core/intel/assess';
import type { OpenFinding, Step } from '@pentad/core/intel/findings';
import type { Before, CountRow, DayBar, EventRow, InsiderRow, MacroRow, MoodRow, NameFacts, Reading, StoryRow } from '@pentad/core/intel/rows';
import { isWholeDay } from '../pipeline/bars.ts';
import { instant } from '../storage/asof.ts';
import { barsAsOf, finalAt } from '../storage/bars.ts';
import { nextEarningsAsOf } from '../storage/company.ts';
import type { Named } from '../storage/universe.ts';
import { noteSlow, writeRows } from '../storage/write.ts';

const DAY = 86_400_000, NAMES_A_QUERY = 25, IN = 'IN (SELECT value FROM json_each(?1))';
/** How far back each table is read. Insider trades go back to the month three years before the oldest one that counts: a habit takes years to see. */
const BACK = { stories: 3, counts: 32, events: 31, bars: 115, macro: 9, insiders: config.insiders.routine_years * 366 + config.insiders.days + 31 } as const;
const before = (asOf: string, days: number): string => new Date(Date.parse(asOf) - days * DAY).toISOString();

export type Covered = Pick<Named, 'symbol' | 'assetClass' | 'sector'>;

export async function readWorld(db: D1Database, covered: readonly Covered[], asOf: string): Promise<World> {
  const at = instant(asOf), names: NameFacts[] = [], nextResults = new Map<string, string>();
  const all = async <T>(sql: string, ...given: string[]): Promise<T[]> => { const { results, meta } = await db.prepare(sql).bind(...given).all<T>(); noteSlow(sql, meta.duration); return results; };
  for (let k = 0; k < covered.length; k += NAMES_A_QUERY) {
    const group = covered.slice(k, k + NAMES_A_QUERY), symbols = group.map(c => c.symbol), asked = JSON.stringify(symbols);
    const stories = by(await all<StoryRow>(`SELECT id, symbol, event_type AS eventType, direction, articles, sites, best_standing AS bestStanding, tone, first_seen AS firstSeen, last_seen AS lastSeen, updated_at AS updatedAt FROM intel_stories
      WHERE symbol ${IN} AND last_seen >= ?2 AND last_seen <= ?3 AND updated_at <= ?3`, asked, before(at, BACK.stories), at));
    const counts = by(await all<CountRow>(`SELECT symbol, hour, stories, articles, tone_sum AS toneSum, files FROM intel_counts WHERE symbol ${IN} AND hour >= ?2 AND hour < ?3`, asked, before(at, BACK.counts), at));
    const insiders = by(await all<InsiderRow>(`SELECT id, symbol, accession, person_key AS personKey, role, kind, planned, qty, price, value_cents AS valueCents, held_after AS heldAfter, traded_on AS tradedOn, filed_at AS filedAt, fetched_at AS fetchedAt FROM intel_insiders
      WHERE symbol ${IN} AND filed_at >= ?4 AND filed_at <= ?2 AND fetched_at <= ?2 AND (kind IN ('buy','sale') OR traded_on >= ?3) ORDER BY symbol, traded_on, filed_at, id`, asked, at, before(at, 91).slice(0, 10), before(at, BACK.insiders)));
    const events = by(await all<EventRow>(`SELECT id, symbol, type, direction, weight, lasts_days AS lastsDays, confidence, standing, announced_at AS announcedAt, fetched_at AS fetchedAt FROM intel_events
      WHERE symbol ${IN} AND announced_at >= ?2 AND announced_at <= ?3 AND fetched_at <= ?3`, asked, before(at, BACK.events), at));
    const bars = new Map((await readBars(db, group, before(at, BACK.bars), at)).map(r => [r.of.symbol, r.bars]));
    for (const c of group) names.push({ ...c, stories: stories.get(c.symbol) ?? [], counts: counts.get(c.symbol) ?? [], insiders: insiders.get(c.symbol) ?? [], events: events.get(c.symbol) ?? [], bars: bars.get(c.symbol) ?? [] });
    for (const e of await nextEarningsAsOf(db, symbols, londonDate(at), at)) if (!nextResults.has(e.symbol)) nextResults.set(e.symbol, e.date);
  }
  // Of the days ahead only what each source said last: one that was moved stands in its older answers.
  const macro = await all<MacroRow>(`SELECT id, series, source, value, title, state, at, fetched_at AS fetchedAt FROM intel_macro t WHERE at BETWEEN ?1 AND ?2 AND fetched_at <= ?3
    AND (state <> 'due' OR fetched_at = (SELECT MAX(v.fetched_at) FROM intel_macro v WHERE v.source = t.source AND v.state = 'due' AND v.fetched_at <= ?3))`, before(at, BACK.macro), before(at, -BACK.macro), at);
  const moods = await all<MoodRow>(`SELECT id, name, day, value, label, fetched_at AS fetchedAt FROM intel_moods WHERE name = 'fear_greed' AND day >= ?1 AND fetched_at <= ?2`, before(at, BACK.macro).slice(0, 10), at);
  return { names, macro, moods, nextResults };
}
/** Whole days only, each with the newest price known by then. */
export async function readBars(db: D1Database, covered: readonly Covered[], from: string, asOf: string): Promise<{ of: Covered; bars: DayBar[] }[]> {
  const at = instant(asOf), out = covered.map(of => ({ of, bars: [] as DayBar[] })), own = new Map(out.map(o => [o.of.symbol, o.bars]));
  for (let k = 0; k < covered.length; k += NAMES_A_QUERY) {
    for (const b of await barsAsOf(db, covered.slice(k, k + NAMES_A_QUERY).map(c => c.symbol), from.slice(0, 10), at.slice(0, 10), at)) {
      if (!isWholeDay(b)) continue;
      try { own.get(b.symbol)!.push({ day: b.sessionDate, open: parseDecimal(b.open), high: parseDecimal(b.high), low: parseDecimal(b.low), close: parseDecimal(b.close), volume: Number(b.volume), closedAt: finalAt(b), fetchedAt: b.fetchedAt }); } catch { /* one that can't be read is a day without a price */ }
    }
  }
  return out;
}
const by = <T extends { symbol: string }>(rows: readonly T[]): Map<string, T[]> => { const out = new Map<string, T[]>(); for (const r of rows) { const own = out.get(r.symbol); if (own) own.push(r); else out.set(r.symbol, [r]); } return out; };

/** What a reading last said, before this hour. */
export interface Last { value: number | null; level: string | null; direction: string | null; freshness: string; why: string | null; asOf: string }
interface Past { last: Last | null; before: Before }
/** For each subject and reading: what it said last, a day ago and `days` days ago. Three looks into an index for each. */
export async function pastReadings(db: D1Database, subjects: readonly string[], readings: readonly string[], asOf: string, days: number): Promise<{ earlier: Earlier; last: (subject: string, reading: string) => Last | null }> {
  const at = instant(asOf), newest = (up: string): string => `(SELECT r.rowid FROM intel_readings r WHERE r.subject = s.value AND r.reading = k.value AND r.as_of ${up} ORDER BY r.as_of DESC LIMIT 1)`, all = new Map<string, Past>();
  for (let k = 0; k < subjects.length; k += 50) {
    const { results } = await db.prepare(`SELECT s.value AS subject, k.value AS reading, l.value, l.level, l.direction, l.freshness, l.why, l.as_of AS asOf, d.value AS day1, e.value AS day3
      FROM json_each(?1) s CROSS JOIN json_each(?2) k JOIN intel_readings l ON l.rowid = ${newest('< ?3')} LEFT JOIN intel_readings d ON d.rowid = ${newest('<= ?4')} LEFT JOIN intel_readings e ON e.rowid = ${newest('<= ?5')}`)
      .bind(JSON.stringify(subjects.slice(k, k + 50)), JSON.stringify(readings), at, before(at, 1), before(at, days)).all<Last & { subject: string; reading: string; day1: number | null; day3: number | null }>();
    for (const r of results) all.set(`${r.subject} ${r.reading}`, { last: r, before: { day1: r.day1, day3: r.day3 } });
  }
  return { earlier: (subject, reading) => all.get(`${subject} ${reading}`)?.before ?? {}, last: (subject, reading) => all.get(`${subject} ${reading}`)?.last ?? null };
}

/** From how much on a value is another one. Momentum counts in times usual and the others in points. */
const MOVED = (reading: string): number => (reading === 'momentum' ? 0.5 : 1);
/**
 * Whether a reading says something else than its last row. `daily`: the reading that gets a row each London day all the same, so that a line can be
 * drawn and nobody takes silence for a stop.
 */
export function saysMore(now: Reading, last: Last | null, asOf: string, daily: boolean): boolean {
  if (!last) return true;
  if ((now.value === null) !== (last.value === null) || (now.value !== null && last.value !== null && Math.abs(now.value - last.value) >= MOVED(now.reading))) return true;
  return now.level !== last.level || now.direction !== last.direction || now.freshness !== last.freshness || now.why !== last.why || (daily && londonDate(asOf) !== londonDate(last.asOf));
}

export async function addReadings(db: D1Database, rows: readonly { subject: string; reading: Reading }[], version: string, asOf: string): Promise<number> {
  const at = instant(asOf), now = new Date().toISOString();
  return writeRows(db, `INSERT OR IGNORE INTO intel_readings (id, subject, reading, value, level, direction, freshness, why, parts, evidence, sum_version, as_of, created_at)
    SELECT j.value ->> 'id', j.value ->> 'subject', j.value ->> 'reading', j.value ->> 'value', j.value ->> 'level', j.value ->> 'direction', j.value ->> 'freshness', j.value ->> 'why', j.value ->> 'parts', j.value ->> 'evidence', j.value ->> 'version', j.value ->> 'at', j.value ->> 'now' FROM json_each(?1) j`,
  rows.map(({ subject, reading: { parts, evidence, ...r } }) => ({ ...r, id: `${subject}:${r.reading}:${at}`, subject, parts: JSON.stringify(parts), evidence: JSON.stringify(evidence), version, at, now })));
}

/** By kind and subject. */
export async function openFindings(db: D1Database): Promise<Map<string, OpenFinding>> {
  const { results } = await db.prepare('SELECT id, kind, subject, level, strength, body, opened_at AS openedAt, changed_at AS changedAt FROM intel_findings WHERE closed_at IS NULL').all<Omit<OpenFinding, 'body'> & { body: string }>();
 
  return new Map(results.map(f => [`${f.kind} ${f.subject}`, { ...f, body: JSON.parse(f.body) as OpenFinding['body'] }]));
}
/** All of an hour's or none, so that a second go sees either. */
export async function writeFindings(db: D1Database, steps: readonly Step[], asOf: string): Promise<void> {
  if (!steps.length) return;
  const at = instant(asOf);
  await db.batch(steps.map(s => (s.do === 'close'
    ? db.prepare('UPDATE intel_findings SET closed_at = ?2, closed_why = ?3 WHERE id = ?1 AND closed_at IS NULL').bind(s.id, at, s.why)
    : db.prepare(`INSERT INTO intel_findings (id, kind, subject, level, strength, body, opened_at, changed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        ON CONFLICT (id) DO UPDATE SET level = excluded.level, strength = excluded.strength, body = excluded.body, changed_at = excluded.changed_at WHERE closed_at IS NULL`)
      .bind(s.row.id, s.row.kind, s.row.subject, s.row.level, s.row.strength, JSON.stringify(s.row.body), s.row.openedAt, s.row.changedAt))));
}
