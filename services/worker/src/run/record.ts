// What a run writes about itself (ENG-070, DAT-004): one job_runs row for each step, and one for each kind of call it gave up on.
import trading from '../../../../config/trading.json';
import { londonDate as dayOf } from '@pentad/core/days';
import type { Drop } from '../providers/client.ts';
import { cameLater } from '../storage/universe.ts';

export interface JobRow { id: string; runId: string; step: string; startedAt: string; finishedAt: string; ok: boolean; items: number; dropped: number; costMicroUsd: number; note: string | null }

/** The first row stands: a step that was cut off after writing it runs again, at another time, and must not fail for that. */
export async function recordJob(db: D1Database, j: JobRow): Promise<void> {
  await db.prepare(`INSERT INTO job_runs (id, run_id, step, started_at, finished_at, ok, items, dropped, cost_micro_usd, note, created_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?5 WHERE NOT EXISTS (SELECT 1 FROM job_runs WHERE id = ?1)`)
    .bind(j.id, j.runId, j.step, j.startedAt, j.finishedAt, j.ok ? 1 : 0, j.items, j.dropped, j.costMicroUsd, j.note?.slice(0, 1000) ?? null).run();
}

/** In the note of a build whose list waits for the Owner: before the list's name. */
export const WAITS_AS = 'it waits as ';

/** Calls given up on, by endpoint and reason: a provider that is down for 130 names is one row that says 130. */
export async function recordDrops(db: D1Database, runId: string, step: string, drops: readonly Drop[], at: string): Promise<void> {
  const kinds = new Map<string, Drop[]>();
  for (const d of drops) { const key = `${d.endpoint}:${d.reason}`; kinds.set(key, [...(kinds.get(key) ?? []), d]); }
  for (const [key, all] of kinds) {
    const [{ endpoint, reason, status }] = all as [Drop];
    await recordJob(db, { id: `${runId}:${step}:drop:${key}`, runId, step: `${step}: dropped`, startedAt: at, finishedAt: at, ok: false, items: 0, dropped: all.length, costMicroUsd: 0, note: `${endpoint} ${reason}${status ? ` (${status})` : ''}` });
  }
}

const HOUR = 3_600_000;
/**
 * What is known of an evening's news stands in rows of their own, because the step's own row says only whether every call went well. `NEWS_READ`: it
 * came, if not for everybody; its note has the names the provider refused. `NEWS_LEFT`: names whose news did not all come, in full in the note, so
 * many a row that none is cut off. `OLDER_READ`: the names whose news from before they came to the list was read.
 */
export const NEWS_READ = 'news was read', NEWS_LEFT = 'news not read', OLDER_READ = 'older news was read';
const NAMES_A_ROW = 50;
const namesIn = (note: string | null): string[] => note?.split(' ') ?? [];
const nameRow = (db: D1Database, runId: string, step: string, k: number, ok: boolean, names: readonly string[], startedAt: string, at: string): Promise<void> =>
  recordJob(db, { id: `${runId}:${step} ${k}`, runId, step, startedAt, finishedAt: at, ok, items: names.length, dropped: 0, costMicroUsd: 0, note: names.join(' ') || null });
/** `begun`: when the evening first asked. Nothing is written when nobody's news came: that is the evening without the row. */
export async function markNews(db: D1Database, runId: string, { of, left, refused, begun, at }: { of: number; left: readonly string[]; refused: readonly string[]; begun: string; at: string }): Promise<void> {
  if (left.length >= of) return;
  for (let k = 0; k < left.length; k += NAMES_A_ROW) await nameRow(db, runId, NEWS_LEFT, k / NAMES_A_ROW + 1, false, left.slice(k, k + NAMES_A_ROW), begun, at);
  await nameRow(db, runId, NEWS_READ, 1, true, refused, begun, at); // last: with it the others are there too
}
export const markOlder = (db: D1Database, runId: string, k: number, names: readonly string[], at: string): Promise<void> => nameRow(db, runId, OLDER_READ, k, true, names, at, at);

/** The names whose news of this evening isn't known although others' came, or null when nobody's did. */
export async function newsLeft(db: D1Database, runId: string): Promise<Set<string> | null> {
  const { results } = await db.prepare('SELECT step, note FROM job_runs WHERE run_id = ?1 AND step IN (?2, ?3)').bind(runId, NEWS_READ, NEWS_LEFT).all<{ step: string; note: string | null }>();
  return results.some(r => r.step === NEWS_READ) ? new Set(results.flatMap(r => namesIn(r.note))) : null;
}
/**
 * The names whose older news is still to be read: never read by then, or not since they last came to the list. `later`: those of them that were not
 * on the very first list, or not all the time since.
 */
export async function unreadBack(db: D1Database, symbols: readonly string[], londonDate: string, asOf: string): Promise<{ unread: string[]; later: Set<string> }> {
  const [{ results }, came] = await Promise.all([db.prepare('SELECT note, finished_at AS at FROM job_runs WHERE step = ? AND finished_at <= ? ORDER BY finished_at').bind(OLDER_READ, asOf).all<{ note: string | null; at: string }>(), cameLater(db, symbols, londonDate)]);
  const read = new Map(results.flatMap(r => namesIn(r.note).map(name => [name, dayOf(r.at)] as const)));
  return { unread: symbols.filter(s => (read.get(s) ?? '') < (came.get(s) ?? '0')), later: new Set(came.keys()) };
}

/** As long as the longest stop after a headline: further back nothing can stop a buy. */
export const LONGEST_STOP_MS = Math.max(...Object.values(trading.news.NO_BUY_DAYS_AFTER_NEWS)) * 24 * HOUR;
/**
 * From when to ask for whose news: for each name an hour before the last evening that had its news began, at most as far as a headline can stop a buy; three days on the very
 * first. Evenings from before these rows were written count by the step's own.
 */
export async function newsSince(db: D1Database, accountId: string, runId: string, names: readonly string[], now: number): Promise<{ since: string; names: string[] }[]> {
  const { results } = await db.prepare(`SELECT run_id AS run, step, started_at AS at, note FROM job_runs WHERE step IN (?3, ?4, 'news') AND (ok = 1 OR step = ?4) AND started_at >= ?5
      AND run_id <> ?1 AND run_id IN (SELECT id FROM runs WHERE account_id = ?2)`).bind(runId, accountId, NEWS_READ, NEWS_LEFT, new Date(now - LONGEST_STOP_MS).toISOString()).all<{ run: string; step: string; at: string; note: string | null }>();
  const evenings = new Map<string, { at: string; left: Set<string> }>();
  for (const r of results) if (r.step !== NEWS_LEFT) evenings.set(r.run, { at: r.at, left: new Set() });
  for (const r of results) if (r.step !== 'news') for (const name of namesIn(r.note)) evenings.get(r.run)?.left.add(name);
  const newest = [...evenings.values()].sort((a, b) => (a.at < b.at ? 1 : -1)), by = new Map<string, string[]>();
  for (const name of names) {
    const last = newest.find(e => !e.left.has(name)), from = last ? Math.max(Date.parse(last.at) - HOUR, now - LONGEST_STOP_MS) : now - (newest.length ? LONGEST_STOP_MS : 3 * 24 * HOUR), since = new Date(from).toISOString();
    by.set(since, [...(by.get(since) ?? []), name]);
  }
  return [...by].map(([since, of]) => ({ since, names: of }));
}

/** The start of the run id of each weekly look at an export. */
export const EXPORT_CHECK = 'export-check-';
/** How the last one went: of which night, when it ended, and whether all was well. */
export async function lastExportCheck(db: D1Database): Promise<{ night: string; at: string; ok: boolean } | null> {
  const last = await db.prepare(`SELECT run_id AS id, finished_at AS at, ok FROM job_runs WHERE run_id >= '${EXPORT_CHECK}' AND run_id < '${EXPORT_CHECK}~' ORDER BY run_id DESC LIMIT 1`).first<{ id: string; at: string; ok: number }>();
  return last && { night: last.id.slice(EXPORT_CHECK.length), at: last.at, ok: last.ok === 1 };
}
