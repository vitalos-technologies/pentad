// How each source of the register stands (docs/36-intelligence.md section 2), worked out from the tries at it and nothing else.
import register from '../../../../config/intel-sources.json';
import settings from '../../../../config/intelligence.json';
import { FRED } from '@pentad/shared/credits';
import { isQuiet } from './slots.ts';

export interface Source { id: string; name: string; url: string; uses: string; stored: string; ai: 'yes' | 'figures' | 'no'; kept: string; credit: string | null }
export const SOURCES = register.sources as Source[];
const byId = new Map(SOURCES.map(s => [s.id, s]));
/** One that isn't in the register goes by its own word: a story's site, for one. FRED's days come from the daily run, whose credit is in shared/credits.ts. */
export const nameOfSource = (id: string): string => byId.get(id)?.name ?? (id === 'fred' ? 'FRED' : id);
/** What the sources ask to stand beside their figures (INT-012), in the register's order. */
export const creditsOf = (ids: Iterable<string>): { text: string; url: string }[] => {
  const used = new Set(ids);
  return [...SOURCES.flatMap(s => (used.has(s.id) && s.credit !== null ? [{ text: s.credit, url: s.url }] : [])), ...(used.has('fred') ? [FRED] : [])];
};

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** These are read by the evening run and never asked by the engine, so nothing here knows how they stand. */
const EVENING: ReadonlySet<string> = new Set(['alpaca_prices', 'alpaca_news']);
/** When silence says something: GDELT is asked every 15 minutes, the BLS once a day, the others three times a day. */
const SILENT = { gdelt: { late: 45 * MINUTE, down: 3 * HOUR }, bls: { late: 26 * HOUR, down: 50 * HOUR }, others: { late: 14 * HOUR, down: 26 * HOUR } };
/** In the evening run's time nothing is asked, and the first turn after it comes a little later: that silence says nothing. */
const rests = (now: number): boolean => isQuiet(now) || isQuiet(now - SILENT.gdelt.late);
const isOn = (id: string): boolean => (id === 'gdelt' ? settings.on.gdelt : id === 'sec' ? settings.on.sec : settings.on.macro);

export interface SourceState { id: string; state: 'ok' | 'late' | 'down' | 'off' | 'evening'; lastOkAt: string | null; goodSharePct: number | null; items24h: number }
interface Row { id: string; asked: number; lastOk: string | null; good: number | null; tries: number; items: number | null }

export const sourceRows = (db: D1Database, now: string): D1PreparedStatement => db.prepare(`SELECT s.value AS id, EXISTS (SELECT 1 FROM intel_fetches x WHERE x.source = s.value AND x.started_at <= ?4) AS asked, MAX(CASE WHEN f.ok = 1 THEN f.finished_at END) AS lastOk, SUM(f.ok) AS good, COUNT(f.id) AS tries,
    SUM(CASE WHEN f.started_at >= ?3 THEN f.items ELSE 0 END) AS items
  FROM json_each(?1) s LEFT JOIN intel_fetches f ON f.source = s.value AND f.started_at BETWEEN ?2 AND ?4 GROUP BY s.value`).bind(JSON.stringify(SOURCES.map(s => s.id)), new Date(Date.parse(now) - 7 * DAY).toISOString(), new Date(Date.parse(now) - DAY).toISOString(), now);

/** The newest hour in which the risks and opportunities were looked through, of the last six: that leaves room for the evening, when nothing is looked at. What was seen before that says nothing of now. */
export const looked = (db: D1Database, now: string): D1PreparedStatement => db.prepare("SELECT MAX(finished_at) AS at FROM intel_fetches WHERE source = 'readings' AND ok = 1 AND started_at BETWEEN ? AND ?").bind(new Date(Date.parse(now) - 6 * HOUR).toISOString(), now);

/** `off`: switched off, or never asked yet. Without a good answer in seven days nobody says when the last one was. */
export function statesOf(rows: readonly unknown[], now: string): SourceState[] {
  const found = new Map((rows as Row[]).map(r => [r.id, r]));
  return SOURCES.map(({ id }) => {
    const r = found.get(id), { late, down } = id === 'gdelt' || id === 'bls' ? SILENT[id] : SILENT.others, silent = r?.lastOk ? Date.parse(now) - Date.parse(r.lastOk) : Infinity;
    return { id, state: EVENING.has(id) ? 'evening' : !isOn(id) || !r?.asked ? 'off' : silent > down ? 'down' : silent > late && !rests(Date.parse(now)) ? 'late' : 'ok', lastOkAt: r?.lastOk ?? null, goodSharePct: r?.tries ? Math.round((100 * (r.good ?? 0)) / r.tries) : null, items24h: r?.items ?? 0 };
  });
}
