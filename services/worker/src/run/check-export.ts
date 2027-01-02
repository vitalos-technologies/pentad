// The weekly look at the newest export (OPS-010): is the file whole, does each table hold as many rows as it says, and do the last
// evenings' rows in it fit their manifests? It is read as a stream and never held whole. It builds no database: that is done by
// hand with scripts/restore_export.mjs (docs/80-runbook.md).
import journal from '../../../../config/journal-tables.json' with { type: 'json' };
import { onR2, open, rowHash, type Manifest, type Stored } from '../storage/manifest.ts';

type Value = string | number | null;
const EVENINGS = 10;
/** This version's own, and those a later version brings: after a way back the manifests name them too (../storage/manifest.ts). */
const isJournal = (table: string): boolean => journal.tables.includes(table) || (journal.announced as string[]).includes(table);

export interface Checked { tables: number; rows: number; evenings: number; /** Tables and days only, never what a row holds. */ faults: string[] }

async function* linesOf(bucket: R2Bucket, key: string): AsyncGenerator<string> {
  const file = await bucket.get(key);
  if (!file) throw new Error('the export is not there');
  let rest = '';
  for await (const part of file.body.pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream())) {
    const lines = (rest + part).split('\n');
    rest = lines.pop()!;
    yield* lines;
  }
  if (rest) yield rest;
}

/** Every row once, with its table. Gives how many rows each table is said to have, or null when the last line is missing. */
async function read(bucket: R2Bucket, key: string, row: (table: string, place: number, columns: readonly string[], values: readonly Value[]) => Promise<void> | void): Promise<Record<string, number> | null> {
  let table = '', columns: string[] = [], counts: Record<string, number> | null = null;
  for await (const line of linesOf(bucket, key)) {
    const got = JSON.parse(line) as Value[] | { table?: string; columns?: string[]; counts?: Record<string, number> };
    if (Array.isArray(got)) await row(table, Number(got[0]), columns, got.slice(1));
    else if (got.table) { table = got.table; columns = got.columns!; }
    else counts = got.counts ?? null;
  }
  return counts;
}
const named = (columns: readonly string[], values: readonly Value[]): Record<string, Value> => Object.fromEntries(columns.map((c, k) => [c, values[k] ?? null]));

export async function checkExport(bucket: R2Bucket, key: string): Promise<Checked> {
  const found: Record<string, number> = {}, faults: string[] = [], records: Stored[] = [];
  const counts = await read(bucket, key, (table, _, columns, values) => {
    found[table] = (found[table] ?? 0) + 1;
    if (table !== journal.manifests) return;
    const r = named(columns, values) as { london_date: string; row_count: number; manifest_hash: string; prev_hash: string | null; r2_key: string };
    records.push({ date: r.london_date, count: r.row_count, hash: r.manifest_hash, previous: r.prev_hash, key: r.r2_key });
  });
  if (!counts) return { tables: 0, rows: 0, evenings: 0, faults: ['the file is cut off'] };
  for (const t of new Set([...Object.keys(counts), ...Object.keys(found)])) if ((counts[t] ?? 0) !== (found[t] ?? 0)) faults.push(`${t} says ${counts[t] ?? 0} rows and holds ${found[t] ?? 0}`);

  const manifests: Manifest[] = [];
  for (const s of records.sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-EVENINGS)) {
    const m = await open(onR2(bucket).read, s);
    if (typeof m === 'string') faults.push(`${s.date}: ${m}`); else manifests.push(m);
  }
  // Each table's rows of those evenings, in their order, each as its id and hash: the same words a manifest has.
  const from = (t: string): number => Math.min(...manifests.map(m => m.after[t] ?? 0)), there = new Map<string, { place: number; word: string }[]>();
  if (manifests.length) await read(bucket, key, async (table, place, columns, values) => {
    if (!isJournal(table) || place <= from(table)) return;
    const row = named(columns, values);
    const word = { place, word: `${row.id} ${await rowHash(table, row)}` }, own = there.get(table);
    if (own) own.push(word); else there.set(table, [word]);
  });
  for (const m of manifests) for (const t of new Set([...Object.keys(m.upto), ...m.rows.map(([table]) => table)])) {
    const held = (there.get(t) ?? []).filter(r => r.place > (m.after[t] ?? 0) && r.place <= (m.upto[t] ?? 0)).map(r => r.word);
    if (held.join('\n') !== m.rows.filter(([table]) => table === t).map(([, id, hash]) => `${id} ${hash}`).join('\n')) faults.push(`${m.date}: ${t} is not what the manifest names`);
  }
  return { tables: Object.keys(counts).length, rows: Object.values(found).reduce((a, b) => a + b, 0), evenings: manifests.length, faults };
}
