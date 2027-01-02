// The official records: the table of their notices, and the engine's own of the economy's figures (docs/46-database.md). Everything is added once and never changed.
import { instant } from '../../storage/asof.ts';
import { writeRows } from '../../storage/write.ts';
import type { MacroRow } from './figures.ts';

const TEN_DAYS = 10 * 86_400_000;
/** A notice of an official body as its feed had it. Another text on the same page is another row. */
export interface NoticeRow { id: string; source: string; url: string; title: string; summary: string | null; at: string | null; fetchedAt: string }
export const addNotices = (db: D1Database, rows: readonly NoticeRow[]): Promise<number> => writeRows(db, `INSERT OR IGNORE INTO intel_notices (id, source, url, title, summary, at, fetched_at)
  SELECT j.value ->> 'id', j.value ->> 'source', j.value ->> 'url', j.value ->> 'title', j.value ->> 'summary', j.value ->> 'at', j.value ->> 'fetchedAt' FROM json_each(?1) j`, rows);
/** What those bodies had published by then, every version of a page with a text of the last ten days, and the first that is known of each body: by that a new notice is told from what was there at the first look, however long a body was silent. */
export const noticesAsOf = async (db: D1Database, asOf: string, sources: readonly string[]): Promise<NoticeRow[]> => (await db.prepare(`SELECT id, source, url, title, summary, at, fetched_at AS fetchedAt FROM intel_notices
  WHERE fetched_at <= ?1 AND source IN (SELECT value FROM json_each(?3)) AND (fetched_at > ?2 OR (source, url) IN (SELECT source, url FROM intel_notices WHERE fetched_at > ?2 AND fetched_at <= ?1)
    OR id IN (SELECT id FROM (SELECT id, MIN(fetched_at) FROM intel_notices GROUP BY source))) ORDER BY fetched_at, id`).bind(instant(asOf), new Date(Date.parse(asOf) - TEN_DAYS).toISOString(), JSON.stringify(sources)).all<NoticeRow>()).results;
/** The records that Market news shows by themselves (INT-084): the economy's monthly and quarterly figures, every version, and the Federal Reserve's releases. */
export const shownMacroRows = async (db: D1Database, asOf: string, since: string): Promise<MacroRow[]> => (await db.prepare(`SELECT id, series, period, value, unit, title, state, source, url, at, fetched_at AS fetchedAt FROM intel_macro
  WHERE fetched_at <= ?1 AND (state = 'out' AND series IN ('us_cpi', 'us_payrolls', 'us_unemployment', 'us_gdp') OR state = 'news' AND series = 'fed_release' AND at >= ?2) ORDER BY series, period, fetched_at`).bind(instant(asOf), since).all<MacroRow>()).results;
