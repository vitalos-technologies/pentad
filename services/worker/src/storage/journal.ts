// Writing to the journal (JRN-001). A step may run twice, and the journal refuses any insert that clashes with a row it
// holds, so a repeat has to notice its own row. The same row again is fine; a different one under the same id is an error.
type Value = string | number | null;

type Row = { id: string } & Record<string, Value>;

/** Adds the row, or finds it already there. True when it was added now. The names come from code, never from input. */
export const appendOnce = async (db: D1Database, table: string, row: Row): Promise<boolean> => (await appendTogether(db, [[table, row]]))[0]!;

/** The same for rows that belong together: all of them are written, or none. */
export async function appendTogether(db: D1Database, rows: readonly (readonly [table: string, row: Row])[]): Promise<boolean[]> {
  if (!rows.length) return [];
  for (const [table, row] of rows) for (const name of [table, ...Object.keys(row)]) if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error('not a table or column name');
  const results = await db.batch(rows.map(([table, row]) => {
    const names = Object.keys(row);
    return db.prepare(`INSERT INTO ${table} (${names.join(', ')}) SELECT ${names.map(() => '?').join(', ')} WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE id = ?)`).bind(...Object.values(row), row.id);
  }));
  const added = results.map(r => r.meta.changes > 0);
  for (const [i, [table, row]] of rows.entries()) {
    if (added[i]) continue;
    const names = Object.keys(row);
    const there = await db.prepare(`SELECT ${names.join(', ')} FROM ${table} WHERE id = ?`).bind(row.id).first<Record<string, Value>>();
    // `created_at` is when the row was written, and a repeat is written later: the first time stands.
    if (!there || names.some(n => n !== 'created_at' && there[n] !== row[n])) throw new Error(`the journal already holds a different row with this id in ${table}`);
  }
  return added;
}
