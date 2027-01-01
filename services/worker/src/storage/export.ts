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

/** The largest tables of the Intelligence Engine, which the files in R2 under intel/gdelt/ hold as well (docs/36-intelligence.md). A restored database has them empty. */
export const LEFT_OUT: readonly string[] = ['intel_articles', 'intel_mentions', 'intel_counts'];
const PAGE = 1000;
/** D1 takes no longer statement. */
const MAX_STATEMENT = 100_000;
const quoted = (name: string): string => { if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error('not a plain name'); return `"${name}"`; };

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
const headOf = (table: string, columns: readonly string[]): string => `INSERT INTO ${quoted(table)} (rowid,${columns.map(quoted).join(',')}) VALUES `;
const rowOf = (row: readonly Value[]): string => `(${row.map(literal).join(',')})`;
/** SQL can hold neither a text with a zero byte nor a statement longer than D1 takes. A short line needs no second look. */
const fits = (head: string, row: readonly Value[], line: string): boolean =>
  !(line.includes('\\u0000') && row.some(v => typeof v === 'string' && v.includes('\0'))) && (line.length * 3 + head.length < MAX_STATEMENT / 2 || head.length + bytesOf(rowOf(row)) + 1 <= MAX_STATEMENT);

/** Every line, without its line end. All tables are read up to the same moment; rows that come later are for the next export.
 * Ends with the tables that hold a row which cannot be put back. */
export async function* exportLines(query: Query, madeAt: string): AsyncGenerator<string, string[]> {
  const schema = await query<Made>("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name NOT LIKE '!_cf!_%' ESCAPE '!' ORDER BY rowid");
  const tables = schema.filter(s => s.type === 'table').map(s => s.name).filter(t => !LEFT_OUT.includes(t));
  const [upto] = await query<Record<string, number>>(`SELECT ${tables.map(t => `(SELECT COALESCE(MAX(rowid), 0) FROM ${quoted(t)}) AS ${quoted(t)}`).join(', ')}`);
  yield JSON.stringify({ pentad: 'export', version: 1, made_at: madeAt });
  yield JSON.stringify({ schema });
  const counts: Record<string, number> = {}, unfit = new Set<string>();
  for (const table of tables) {
    const columns = (await query<{ name: string }>('SELECT name FROM pragma_table_info(?)', table)).map(c => c.name);
    yield JSON.stringify({ table, columns });
    counts[table] = 0;
    const head = headOf(table, columns);
    for (let from = 0; ;) {
      const rows = await query<Record<string, Value>>(`SELECT rowid AS row_place, ${columns.map(quoted).join(', ')} FROM ${quoted(table)} WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ${PAGE}`, from, upto![table]!);
      if (!rows.length) break;
      counts[table] += rows.length;
      from = Number(rows.at(-1)!.row_place);
      yield rows.map(r => {
        const row = [r.row_place ?? null, ...columns.map(c => r[c] ?? null)], line = JSON.stringify(row);
        if (!fits(head, row, line)) unfit.add(table);
        return line;
      }).join('\n');
    }
  }
  yield JSON.stringify({ counts });
  return [...unfit];
}

const literal = (v: Value): string => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);

export interface Restorable { madeAt: string; counts: Record<string, number>; /** In this order: tables, rows, then indexes, views and triggers. */ statements: string[] }

/**
 * An export as SQL for an empty database. The guards come last: they would refuse old rows that come all at once, a confirmation
 * without the approval in front of it for one. Throws on a file that is cut off, or whose rows are not as many as it says. Its errors
 * name a line or a table of ours and never quote the file: they are printed in public (ADR-013).
 */
export function restorable(text: string): Restorable {
  const lines = text.split('\n').filter(Boolean).map((l, k) => { try { return JSON.parse(l) as unknown; } catch { throw new Error(`line ${k + 1} of the export cannot be read`); } });
  const first = lines[0] as { pentad?: string; version?: number; made_at?: string } | undefined, { schema } = (lines[1] ?? {}) as { schema?: Made[] }, { counts } = (lines.at(-1) ?? {}) as { counts?: Record<string, number> };
  if (first?.pentad !== 'export' || first.version !== 1 || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(first.made_at ?? '') || !Array.isArray(schema)) throw new Error('this is not an export of Pentad');
  if (!counts) throw new Error('the export is cut off: its last line is missing');
  const statements = schema.filter(s => s.type === 'table').map(s => s.sql), found: Record<string, number> = {};
  const ours = new Set(schema.filter(s => s.type === 'table').map(s => s.name)), said = (t: string): string => (ours.has(t) && /^\w+$/.test(t) ? t : 'a table that is not in it');
  let table = '', head = '', values: string[] = [], size = 0;
  const flush = (): void => { if (values.length) statements.push(`${head}${values.join(',')}`); values = []; size = 0; };
  for (const line of lines.slice(2, -1)) {
    if (Array.isArray(line)) {
      if ((line as Value[]).some(v => typeof v === 'string' && v.includes('\0'))) throw new Error(`a row of ${table} has a text with a zero byte`);
      const row = rowOf(line as Value[]), bytes = bytesOf(row) + 1;
      if (head.length + bytes > MAX_STATEMENT) throw new Error(`a row of ${table} is too long for one statement`);
      if (head.length + size + bytes > MAX_STATEMENT) flush();
      values.push(row); size += bytes; found[table]!++;
    } else {
      flush();
      const next = line as { table: string; columns: string[] } | null;
      if (!next || !ours.has(next.table) || !Array.isArray(next.columns)) throw new Error('the export has rows of a table that is not in it');
      table = next.table; found[table] = 0;
      head = headOf(table, next.columns);
    }
  }
  flush();
  for (const t of new Set([...Object.keys(counts), ...Object.keys(found)])) if (counts[t] !== found[t]) throw new Error(`the export says ${counts[t] ?? 'no'} rows of ${said(t)} and holds ${found[t] ?? 'none'}`);
  return { madeAt: first.made_at!, counts, statements: [...statements, ...(['index', 'view', 'trigger'] as const).flatMap(type => schema.filter(s => s.type === type).map(s => s.sql))] };
}
