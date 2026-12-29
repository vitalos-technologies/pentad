// What a run writes about itself (ENG-070, DAT-004): one job_runs row for each step, and one for each kind of call it gave up on.
import type { Drop } from '../providers/client.ts';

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
/** From when to ask for news: an hour before the last run that had it all began, at most a week back, three days for the first. */
export async function lastNewsAt(db: D1Database, accountId: string, runId: string, now: number): Promise<string> {
  const last = await db.prepare("SELECT MAX(started_at) AS at FROM job_runs WHERE step = 'news' AND ok = 1 AND run_id <> ?1 AND run_id IN (SELECT id FROM runs WHERE account_id = ?2)").bind(runId, accountId).first<string>('at');
  const from = last ? Math.max(Date.parse(last) - HOUR, now - 7 * 24 * HOUR) : now - 3 * 24 * HOUR;
  return new Date(from).toISOString();
}

/** The start of the run id of each weekly look at an export. */
export const EXPORT_CHECK = 'export-check-';
/** How the last one went: of which night, when it ended, and whether all was well. */
export async function lastExportCheck(db: D1Database): Promise<{ night: string; at: string; ok: boolean } | null> {
  const last = await db.prepare(`SELECT run_id AS id, finished_at AS at, ok FROM job_runs WHERE run_id >= '${EXPORT_CHECK}' AND run_id < '${EXPORT_CHECK}~' ORDER BY run_id DESC LIMIT 1`).first<{ id: string; at: string; ok: number }>();
  return last && { night: last.id.slice(EXPORT_CHECK.length), at: last.at, ok: last.ok === 1 };
}
