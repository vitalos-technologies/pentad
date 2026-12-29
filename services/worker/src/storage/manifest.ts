// The journal's manifests (JRN-003). Each names every row that came since the one before it, with a hash, and carries the hash
// of the one before it. So a row that was changed, removed or slipped in later shows, and so does a manifest that was changed.
//
// Rows are told apart by SQLite's own row number and not by time. No journal row is ever removed, so numbers only go up: what
// comes after the last manifest, a fill in the night or the rows of a run that died, is in the next one, and nothing is in two.
//
// This file has no imports that need the Worker: scripts/verify_journal.mjs runs it in Node.
import journal from '../../../../config/journal-tables.json' with { type: 'json' };

type Value = string | number | null;
export type Query = <T>(sql: string, ...values: Value[]) => Promise<T[]>;
export type ReadFile = (key: string) => Promise<string | null>;

/** `after` and `upto` are row numbers, by table. */
export interface Manifest { version: 1; date: string; previous: string | null; after: Record<string, number>; upto: Record<string, number>; rows: [table: string, id: string, hash: string][] }
interface Stored { date: string; count: number; hash: string; previous: string | null; key: string }
/** `table` and `date` say where. `id` can name a holding, so it is never for a public log (ADR-013). */
export interface Fault { date: string; table: string | null; what: string; id: string | null }

const TABLES = journal.tables;
const PAGE = 500;

export const sha256 = async (text: string): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');

/** A column without a value is left out, so a column that is added later changes no hash (DBS-006). */
export const rowHash = (table: string, row: Readonly<Record<string, unknown>>): Promise<string> =>
  sha256(JSON.stringify([table, Object.entries(row).filter(([, v]) => v !== null).sort(([a], [b]) => (a < b ? -1 : 1))]));

const readStored = (query: Query, only: string): Promise<Stored[]> =>
  query<Stored>(`SELECT london_date AS date, row_count AS count, manifest_hash AS hash, prev_hash AS previous, r2_key AS key FROM ${journal.manifests} ORDER BY london_date ${only}`);

/** The rows of a table with a number above `after` and up to `upto`: id to hash. */
async function hashes(query: Query, table: string, after: number, upto: number): Promise<Map<string, string>> {
  const all = new Map<string, string>();
  for (let from = after; from < upto;) {
    const rows = await query<{ row_place: number; id: string }>(`SELECT rowid AS row_place, * FROM ${table} WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ${PAGE}`, from, upto);
    if (!rows.length) break;
    for (const { row_place, ...row } of rows) { all.set(row.id, await rowHash(table, row)); from = row_place; }
  }
  return all;
}

/** What is wrong between a manifest and the rows it names. */
async function faultsIn(query: Query, m: Manifest): Promise<Fault[]> {
  const faults: Fault[] = [];
  const named = new Map<string, Map<string, string>>();
  for (const [table, id, hash] of m.rows) { const own = named.get(table) ?? new Map<string, string>(); own.set(id, hash); named.set(table, own); }
  for (const table of new Set([...Object.keys(m.upto), ...named.keys()])) {
    const fault = (what: string, id: string): void => { faults.push({ date: m.date, table, what, id }); };
    if (!TABLES.includes(table)) { faults.push({ date: m.date, table: null, what: 'names a table that is no part of the journal', id: null }); continue; }
    const there = await hashes(query, table, m.after[table] ?? 0, m.upto[table] ?? 0), own = named.get(table) ?? new Map<string, string>();
    for (const [id, hash] of own) if (!there.has(id)) fault('a row is gone', id); else if (there.get(id) !== hash) fault('a row was changed', id);
    for (const id of there.keys()) if (!own.has(id)) fault('a row was slipped in', id);
  }
  return faults;
}

/** The manifest's file, or what is wrong with it. */
async function open(file: ReadFile, s: Stored): Promise<Manifest | string> {
  const text = await file(s.key);
  if (text === null) return 'the manifest is gone';
  if (await sha256(text) !== s.hash) return 'the manifest was changed';
  const m = JSON.parse(text) as Manifest;
  return m.date === s.date && m.previous === s.previous && m.rows.length === s.count ? m : 'the manifest is not the one on record';
}

export type Sealed = { state: 'sealed'; rows: number } | { state: 'already today' } | { state: 'broken'; faults: Fault[] };

/**
 * One a London day. A second run on the same day leaves its rows for the next one. The last manifest and its rows are looked at
 * first: on what does not fit, nothing is built. The file goes first, under its own hash, so a step that is cut off and runs
 * again can never write over a manifest that is on record.
 */
export async function sealJournal({ query, file, put, add }: { query: Query; file: ReadFile; put: (key: string, text: string) => Promise<void>; add: (row: Record<string, Value>) => Promise<void> }, date: string, now: string): Promise<Sealed> {
  const [last] = await readStored(query, 'DESC LIMIT 1');
  if (last && last.date >= date) return { state: 'already today' };
  let before: Manifest | null = null;
  if (last) {
    const m = await open(file, last);
    if (typeof m === 'string') return { state: 'broken', faults: [{ date: last.date, table: null, what: m, id: null }] };
    const faults = await faultsIn(query, m);
    if (faults.length) return { state: 'broken', faults };
    before = m;
  }
  // All at one moment. Rows that come while this one is made are for the next.
  const [upto] = await query<Record<string, number>>(`SELECT ${TABLES.map(t => `(SELECT COALESCE(MAX(rowid), 0) FROM ${t}) AS ${t}`).join(', ')}`);
  const manifest: Manifest = { version: 1, date, previous: last?.hash ?? null, after: Object.fromEntries(TABLES.map(t => [t, before?.upto[t] ?? 0])), upto: upto!, rows: [] };
  for (const t of TABLES) for (const [id, hash] of await hashes(query, t, manifest.after[t]!, upto![t]!)) manifest.rows.push([t, id, hash]);
  const text = JSON.stringify(manifest), hash = await sha256(text), key = `journal/${date}-${hash.slice(0, 16)}.json`;
  await put(key, text);
  await add({ london_date: date, row_count: manifest.rows.length, manifest_hash: hash, prev_hash: manifest.previous, r2_key: key, created_at: now });
  return { state: 'sealed', rows: manifest.rows.length };
}

export interface Verified { manifests: number; rows: number; /** Rows that wait for the next manifest. */ waiting: number; faults: Fault[] }

/** Works the whole chain out again, from the first manifest on, and every row with it. */
export async function verifyJournal(query: Query, file: ReadFile): Promise<Verified> {
  const stored = await readStored(query, ''), faults: Fault[] = [];
  let previous: string | null = null, upto: Record<string, number> | null = {}, rows = 0;
  for (const s of stored) {
    if (s.previous !== previous) faults.push({ date: s.date, table: null, what: 'the chain breaks: it does not follow the manifest before it', id: null });
    previous = s.hash;
    const m = await open(file, s);
    if (typeof m === 'string') { faults.push({ date: s.date, table: null, what: m, id: null }); upto = null; continue; }
    // Where one manifest ends the next begins, or a row could be in none or in two. After an unreadable one it cannot be told.
    for (const t of TABLES) if (upto && (m.after[t] ?? 0) !== (upto[t] ?? 0)) faults.push({ date: s.date, table: t, what: 'it does not begin where the one before it ends', id: null });
    upto = m.upto; rows += m.rows.length;
    faults.push(...await faultsIn(query, m));
  }
  let waiting = 0;
  for (const t of TABLES) waiting += (await query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE rowid > ?`, upto?.[t] ?? 0))[0]!.n;
  return { manifests: stored.length, rows, waiting, faults };
}

export const onD1 = (db: D1Database): Query => async <T>(sql: string, ...values: Value[]) => (await db.prepare(sql).bind(...values).all<T>()).results;
export const onR2 = (bucket: R2Bucket): ReadFile => async key => (await bucket.get(key))?.text() ?? null;
