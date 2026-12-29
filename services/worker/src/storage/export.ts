// The whole database as lines of JSON (DAT-060, OPS-010), and those lines as SQL again. Cloudflare's own export stops every query
// while it runs and needs a token that can rewrite the database, so the Worker reads its own tables page by page instead.
//
//   {"pentad":"export","version":1,"made_at":…}   {"schema":[…]}   {"table":"runs","columns":[…]}   [row number, value, …] …
//   {"counts":{"runs":…}}                                           the last line: a file without it was cut off
//
// Row numbers are kept, because the journal's manifests count by them (manifest.ts). No imports that need the Worker: scripts/
// restore_export.mjs runs this file in Node.
import type { Query } from './manifest.ts';

type Value = string | number | null;
interface Made { type: 'table' | 'index' | 'trigger' | 'view'; name: string; sql: string }

const PAGE = 1000;
/** D1 takes no longer statement. */
const MAX_STATEMENT = 100_000;
const quoted = (name: string): string => { if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error('not a plain name'); return `"${name}"`; };

/** Every line, without its line end. All tables are read up to the same moment; rows that come later are for the next export. */
export async function* exportLines(query: Query, madeAt: string): AsyncGenerator<string> {
  const schema = await query<Made>("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name NOT LIKE '!_cf!_%' ESCAPE '!' ORDER BY rowid");
  const tables = schema.filter(s => s.type === 'table').map(s => s.name);
  const [upto] = await query<Record<string, number>>(`SELECT ${tables.map(t => `(SELECT COALESCE(MAX(rowid), 0) FROM ${quoted(t)}) AS ${quoted(t)}`).join(', ')}`);
  yield JSON.stringify({ pentad: 'export', version: 1, made_at: madeAt });
  yield JSON.stringify({ schema });
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const columns = (await query<{ name: string }>('SELECT name FROM pragma_table_info(?)', table)).map(c => c.name);
    yield JSON.stringify({ table, columns });
    counts[table] = 0;
    for (let from = 0; ;) {
      const rows = await query<Record<string, Value>>(`SELECT rowid AS row_place, ${columns.map(quoted).join(', ')} FROM ${quoted(table)} WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ${PAGE}`, from, upto![table]!);
      if (!rows.length) break;
      counts[table] += rows.length;
      from = Number(rows.at(-1)!.row_place);
      yield rows.map(r => JSON.stringify([r.row_place, ...columns.map(c => r[c] ?? null)])).join('\n');
    }
  }
  yield JSON.stringify({ counts });
}

const literal = (v: Value): string => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);

export interface Restorable { madeAt: string; counts: Record<string, number>; /** In this order: tables, rows, then indexes, views and triggers. */ statements: string[] }

/**
 * An export as SQL for an empty database. The guards come last: they would refuse old rows that come all at once, a confirmation
 * without the approval in front of it for one. Throws on a file that is cut off, or whose rows are not as many as it says.
 */
export function restorable(text: string): Restorable {
  const lines = text.split('\n').filter(Boolean).map(l => JSON.parse(l) as unknown);
  const first = lines[0] as { pentad?: string; version?: number; made_at?: string } | undefined, { schema } = (lines[1] ?? {}) as { schema?: Made[] }, { counts } = (lines.at(-1) ?? {}) as { counts?: Record<string, number> };
  if (first?.pentad !== 'export' || first.version !== 1 || !first.made_at || !schema) throw new Error('this is not an export of Pentad');
  if (!counts) throw new Error('the export is cut off: its last line is missing');
  const statements = schema.filter(s => s.type === 'table').map(s => s.sql), found: Record<string, number> = {};
  let table = '', head = '', values: string[] = [], size = 0;
  const flush = (): void => { if (values.length) statements.push(`${head}${values.join(',')}`); values = []; size = 0; };
  for (const line of lines.slice(2, -1)) {
    if (Array.isArray(line)) {
      const row = `(${(line as Value[]).map(literal).join(',')})`, bytes = new TextEncoder().encode(row).length + 1;
      if (head.length + bytes > MAX_STATEMENT) throw new Error(`a row of ${table} is too long for one statement`);
      if (head.length + size + bytes > MAX_STATEMENT) flush();
      values.push(row); size += bytes; found[table]!++;
    } else {
      flush();
      const next = line as { table: string; columns: string[] };
      table = next.table; found[table] = 0;
      head = `INSERT INTO ${quoted(table)} (rowid,${next.columns.map(quoted).join(',')}) VALUES `;
    }
  }
  flush();
  for (const t of new Set([...Object.keys(counts), ...Object.keys(found)])) if (counts[t] !== found[t]) throw new Error(`the export says ${counts[t] ?? 'no'} rows of ${t} and holds ${found[t] ?? 'none'}`);
  return { madeAt: first.made_at, counts, statements: [...statements, ...(['index', 'view', 'trigger'] as const).flatMap(type => schema.filter(s => s.type === type).map(s => s.sql))] };
}
