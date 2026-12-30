// Writing many rows (DBS-004). The rows of one statement travel as one JSON parameter, because D1 allows 100 parameters a
// statement; statements go in groups of at most 50.
import { logWarning } from '../log.ts';

const ROWS = 500;
const STATEMENTS = 50;
const SLOW_MS = 200;

/** Runs `sql`, which reads its rows from json_each(?1), over all the rows. Returns how many rows were added. */
export async function writeRows(db: D1Database, sql: string, rows: readonly object[]): Promise<number> {
  const statement = db.prepare(sql);
  const all: D1PreparedStatement[] = [];
  for (let k = 0; k < rows.length; k += ROWS) all.push(statement.bind(JSON.stringify(rows.slice(k, k + ROWS))));
  let added = 0;
  for (let k = 0; k < all.length; k += STATEMENTS) {
    for (const { meta } of await db.batch(all.slice(k, k + STATEMENTS))) {
      added += meta.changes;
      noteSlow(sql, meta.duration);
    }
  }
  return added;
}

/** The first row of each key. Provider data refuses a second one (migration 0011), and one such row would end the whole statement. */
export const distinct = <T>(rows: readonly T[], keyOf: (row: T) => string): T[] => {
  const seen = new Set<string>();
  return rows.filter(r => { const key = keyOf(r); return !seen.has(key) && seen.add(key); });
};

/**
 * INSERT OR IGNORE says nothing about a row it could not add. `lost` is how many rows are not there afterwards, by a count
 * the caller gives as SQL over the same json_each(?1). The step that stores them records it.
 */
export interface Written { added: number; lost: number }

export async function countLost(db: D1Database, sql: string, rows: readonly object[]): Promise<number> {
  let lost = 0;
  for (let k = 0; k < rows.length; k += ROWS) {
    const { results, meta } = await db.prepare(sql).bind(JSON.stringify(rows.slice(k, k + ROWS))).all<{ n: number }>();
    noteSlow(sql, meta.duration);
    lost += results[0]?.n ?? 0;
  }
  return lost;
}

/** The slow-query log: the statement's opening words and its time, never a value. */
export function noteSlow(sql: string, ms: number): void {
  if (ms > SLOW_MS) logWarning('slow_query', { ms: Math.round(ms), sql: sql.replace(/\s+/g, ' ').trim().slice(0, 60) });
}
