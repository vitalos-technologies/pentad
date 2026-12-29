// Writing to the journal (JRN-001). A step may run twice, and the journal refuses any insert that clashes with a row it
// holds, so a repeat has to notice its own row. The same row again is fine; a different one under the same id is an error.
type Value = string | number | null;

/** Adds the row, or finds it already there. True when it was added now. The names come from code, never from input. */
export async function appendOnce(db: D1Database, table: string, row: { id: string } & Record<string, Value>): Promise<boolean> {
  const names = Object.keys(row);
  for (const name of [table, ...names]) if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error('not a table or column name');
  const added = await db.prepare(`INSERT INTO ${table} (${names.join(', ')}) SELECT ${names.map(() => '?').join(', ')} WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE id = ?)`)
    .bind(...Object.values(row), row.id).run();
  if (added.meta.changes > 0) return true;
  const there = await db.prepare(`SELECT ${names.join(', ')} FROM ${table} WHERE id = ?`).bind(row.id).first<Record<string, Value>>();
  // `created_at` is when the row was written, and a repeat is written later: the first time stands.
  if (!there || names.some(n => n !== 'created_at' && there[n] !== row[n])) throw new Error(`the journal already holds a different row with this id in ${table}`);
  return false;
}
