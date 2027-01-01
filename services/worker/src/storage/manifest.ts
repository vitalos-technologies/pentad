// The journal's manifests (JRN-003). Each names every row that came since the one before it, with a hash, and carries the hash
// of the one before it. So a row that was changed, removed or slipped in later shows, and so does a manifest that was changed.
//
// Rows are told apart by SQLite's own row number and not by time. No journal row is ever removed, so numbers only go up: what
// comes after the last manifest, a fill in the night or the rows of a run that died, is in the next one, and nothing is in two.
//
// This file has no imports that need the Worker: scripts/verify_journal.mjs runs it in Node.
import { london } from '../run/schedule.ts';
import journal from '../../../../config/journal-tables.json' with { type: 'json' };

type Value = string | number | null;
export type Query = <T>(sql: string, ...values: Value[]) => Promise<T[]>;
export type ReadFile = (key: string) => Promise<string | null>;
/** The manifests' files. `list` gives every key under FOLDER. */
export interface Files { read: ReadFile; list: () => Promise<string[]> }
export const FOLDER = 'journal/';

/** `after` and `upto` are row numbers, by table. */
export interface Manifest { version: 1; date: string; previous: string | null; after: Record<string, number>; upto: Record<string, number>; rows: [table: string, id: string, hash: string][] }
export interface Stored { date: string; count: number; hash: string; previous: string | null; key: string }
/** `table` and `date` say where. `id` can name a holding, so it is never for a public log (ADR-013). */
interface Fault { date: string; table: string | null; what: string; id: string | null }

const DAY = 86_400_000;
const PAGE = 500;

export const sha256 = async (text: string): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');

/** A column without a value is left out, so a column that is added later changes no hash (DBS-006). */
export const rowHash = (table: string, row: Readonly<Record<string, unknown>>): Promise<string> =>
  sha256(JSON.stringify([table, Object.entries(row).filter(([, v]) => v !== null).sort(([a], [b]) => (a < b ? -1 : 1))]));

const readStored = (query: Query): Promise<Stored[]> =>
  query<Stored>(`SELECT london_date AS date, row_count AS count, manifest_hash AS hash, prev_hash AS previous, r2_key AS key FROM ${journal.manifests} ORDER BY london_date`);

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

const GUARDED = `(SELECT COUNT(*) FROM sqlite_master g WHERE g.type = 'trigger' AND g.tbl_name = t.name AND g.name IN (t.name || '_no_update', t.name || '_no_delete', t.name || '_no_replace')) = 3`;
const announced = (query: Query, guarded: string): Promise<{ name: string }[]> =>
  query<{ name: string }>(`SELECT t.name FROM sqlite_master t WHERE t.type = 'table' AND t.name IN (SELECT value FROM json_each(?)) AND ${guarded} ORDER BY t.name`, JSON.stringify(journal.announced));

/**
 * The journal's tables here: this version's own, and of those a later version brings (`announced` in config/journal-tables.json) the ones that are
 * there with the journal's guards. After a way back to this version the evening's seal names them, and their rows are looked at and sealed on like
 * all others. A name that nobody has announced stays a fault, and so does an announced one that is missing or has lost a guard.
 */
async function tablesHere(query: Query): Promise<string[]> {
  const later = await announced(query, GUARDED);
  return [...new Set([...journal.tables, ...later.map(t => t.name)])];
}

/** What is wrong between a manifest and the rows it names. */
async function faultsIn(query: Query, tables: readonly string[], m: Manifest): Promise<Fault[]> {
  const faults: Fault[] = [];
  const named = new Map<string, Map<string, string>>();
  for (const [table, id, hash] of m.rows) { const own = named.get(table) ?? new Map<string, string>(); own.set(id, hash); named.set(table, own); }
  for (const table of new Set([...Object.keys(m.upto), ...named.keys()])) {
    const fault = (what: string, id: string): void => { faults.push({ date: m.date, table, what, id }); };
    if (!tables.includes(table)) { faults.push({ date: m.date, table: null, what: 'names a table that is no part of the journal', id: null }); continue; }
    const there = await hashes(query, table, m.after[table] ?? 0, m.upto[table] ?? 0), own = named.get(table) ?? new Map<string, string>();
    for (const [id, hash] of own) if (!there.has(id)) fault('a row is gone', id); else if (there.get(id) !== hash) fault('a row was changed', id);
    const before = faults.length;
    for (const id of there.keys()) if (!own.has(id)) fault('a row was slipped in', id);
    // The newest row decides what a switch or an order is, so the order counts as much as the rows.
    const order = [...there.keys()];
    if (faults.length === before && order.length === own.size && [...own.keys()].some((id, k) => id !== order[k])) faults.push({ date: m.date, table, what: 'the rows stand in another order', id: null });
  }
  return faults;
}

/** The manifest's file, or what is wrong with it. */
export async function open(file: ReadFile, s: Stored): Promise<Manifest | string> {
  const text = await file(s.key);
  if (text === null) return 'the manifest is gone';
  if (await sha256(text) !== s.hash) return 'the manifest was changed';
  const m = JSON.parse(text) as Manifest;
  return m.date === s.date && m.previous === s.previous && m.rows.length === s.count ? m : 'the manifest is not the one on record';
}

const keyOf = (date: string, hash: string): string => `${FOLDER}${date}-${hash.slice(0, 16)}.json`;
const whole = (date: string, what: string): Fault => ({ date, table: null, what, id: null });
/** For what belongs to no evening. It stays the same from night to night, so the Owner is told of it once (../ops/watchdog.ts). */
const NO_DAY = 'no day';
const dayIn = (key: string): string => /\d{4}-\d{2}-\d{2}/.exec(key)?.[0] ?? NO_DAY;
/** The one file here that is no manifest: every night the Worker tries to change it, to see that the lock holds (../ops/lock.ts). */
export const LOCK_TEST = `${FOLDER}lock-test.txt`;
/** The files that no record names. */
const unnamed = async (files: Files, stored: readonly Stored[]): Promise<string[]> => { const known = new Set(stored.map(s => s.key)); return (await files.list()).filter(k => !known.has(k) && k !== LOCK_TEST).sort(); };

/** What the file says of itself, when it is a manifest under its own name. */
async function described(files: Files, key: string): Promise<Stored | null> {
  const text = await files.read(key);
  if (text === null) return null;
  try {
    const { date, previous, rows } = JSON.parse(text) as Manifest, hash = await sha256(text);
    return key === keyOf(date, hash) ? { date, previous, count: rows.length, hash, key } : null;
  } catch { return null; }
}

/** `putBack`: the days whose manifest was in R2 without a record, and is on record again. */
export type Sealed = { state: 'sealed'; rows: number; putBack?: string[] } | { state: 'already today'; putBack?: string[] } | { state: 'broken'; faults: Fault[] };

/**
 * One a London day. A second run on the same day leaves its rows for the next one. The last manifest and its rows are looked at
 * first: on what does not fit, nothing is built. The file goes first, under its own hash, so a step that is cut off and runs
 * again can never write over a manifest that is on record.
 *
 * A file that no record names is either from a run that died before it wrote the record, or its record was taken out of the
 * database. When it follows the last one and every row in it still fits, it goes on record now, whichever it was. Otherwise it is broken.
 */
export async function sealJournal({ query, files, put, add }: { query: Query; files: Files; put: (key: string, text: string) => Promise<void>; add: (row: Record<string, Value>) => Promise<void> }, date: string, now: string): Promise<Sealed> {
  const stored = await readStored(query), tables = await tablesHere(query), record = (s: Stored): Promise<void> => add({ london_date: s.date, row_count: s.count, manifest_hash: s.hash, prev_hash: s.previous, r2_key: s.key, created_at: now });
  const broken = (day: string, what: string): Sealed => ({ state: 'broken', faults: [whole(day, what)] });
  let last = stored.at(-1), before: Manifest | null = null;
  if (last && last.date > london(Date.parse(now)).date) return broken(last.date, LATER);
  if (last) {
    const m = await open(files.read, last);
    if (typeof m === 'string') return broken(last.date, m);
    const faults = await faultsIn(query, tables, m);
    if (faults.length) return { state: 'broken', faults };
    before = m;
  }
  const putBack: string[] = [];
  for (const key of await unnamed(files, stored)) {
    const s = await described(files, key), m = s && await open(files.read, s);
    if (!s || !m || typeof m === 'string' || s.previous !== (last?.hash ?? null) || s.date <= (last?.date ?? '') || s.date > london(Date.parse(now)).date || !followsOn(tables, m, before) || (await faultsIn(query, tables, m)).length) return broken(dayIn(key), UNNAMED);
    await record(s);
    last = s; before = m; putBack.push(s.date);
  }
  const healed = putBack.length ? { putBack } : {};
  if (last && last.date >= date) return { state: 'already today', ...healed };
  // All at one moment. Rows that come while this one is made are for the next.
  const [upto] = await query<Record<string, number>>(`SELECT ${tables.map(t => `(SELECT COALESCE(MAX(rowid), 0) FROM ${t}) AS ${t}`).join(', ')}`);
  const manifest: Manifest = { version: 1, date, previous: last?.hash ?? null, after: Object.fromEntries(tables.map(t => [t, before?.upto[t] ?? 0])), upto: upto!, rows: [] };
  for (const t of tables) for (const [id, hash] of await hashes(query, t, manifest.after[t]!, upto![t]!)) manifest.rows.push([t, id, hash]);
  const text = JSON.stringify(manifest), hash = await sha256(text), key = keyOf(date, hash);
  // Never written twice: the bucket may hold these files under a lock.
  const there = await files.read(key);
  if (there !== null && there !== text) return broken(date, 'another file stands where the manifest belongs');
  if (there === null) await put(key, text);
  await record({ date, count: manifest.rows.length, hash, previous: manifest.previous, key });
  return { state: 'sealed', rows: manifest.rows.length, ...healed };
}

const LATER = 'the manifest is dated later than today';
/** What a step that was cut off leaves behind as well, until the next seal puts it right. */
export const UNNAMED = 'a manifest is in R2 and not on record', UNSEALED = 'a run ended, and no manifest was made after it';
/** Where one manifest ends the next begins, or a row could be in none or in two. */
const followsOn = (tables: readonly string[], m: Manifest, before: Manifest | null): boolean => tables.every(t => (m.after[t] ?? 0) === (before?.upto[t] ?? 0));

export interface Verified { manifests: number; /** Those looked at. */ rows: number; /** The newest manifest's day and the start of its hash: the evening's message to the Owner names the same. */ newest: { date: string; start: string } | null; /** The same for the last ten, newest first. */ seals: { date: string; start: string }[]; /** Rows that wait for the next manifest. */ waiting: number; faults: Fault[] }

/**
 * Works the whole chain out again, from the first manifest on, and every row with it. With `newest`, only that many of the last
 * manifests are opened and their rows looked at; the records' chain and the list of files are always looked at whole. A year is
 * about 365 files and some thousands of queries, more than one invocation of a Worker may make.
 */
export async function verifyJournal(query: Query, files: Files, now: string, newest = Infinity): Promise<Verified> {
  const stored = await readStored(query), tables = await tablesHere(query), faults: Fault[] = [], today = london(Date.parse(now)).date;
  let previous: string | null = null, upto: Record<string, number> | null = {}, rows = 0;
  // One that lost a guard before any seal named it would else be left out without a word.
  for (const { name } of await announced(query, `NOT ${GUARDED}`)) faults.push({ date: NO_DAY, table: name, what: 'it is announced for the journal and has lost a guard', id: null });
  const first = Math.max(0, stored.length - newest);
  for (const [k, s] of stored.entries()) {
    if (s.previous !== previous) faults.push(whole(s.date, 'the chain breaks: it does not follow the manifest before it'));
    previous = s.hash;
    if (s.date > today) faults.push(whole(s.date, LATER));
    if (k < first - 1) continue;
    const m = await open(files.read, s);
    if (typeof m === 'string') { faults.push(whole(s.date, m)); upto = null; continue; }
    if (k < first) { upto = m.upto; continue; } // only where the next one begins
    // After one that cannot be read it cannot be told where this one should begin.
    for (const t of tables) if (upto && (m.after[t] ?? 0) !== (upto[t] ?? 0)) faults.push({ date: s.date, table: t, what: 'it does not begin where the one before it ends', id: null });
    upto = m.upto; rows += m.rows.length;
    faults.push(...await faultsIn(query, tables, m));
  }
  for (const key of await unnamed(files, stored)) {
    faults.push(whole(dayIn(key), UNNAMED));
    // Its rows are looked at all the same: without a record they would count as waiting, and a change in them would not show.
    const s = await described(files, key), m = s && await open(files.read, s);
    if (m && typeof m !== 'string') faults.push(...await faultsIn(query, tables, m));
  }
  // Every evening ends with a manifest. A run that ended more than a day ago and is in none was never sealed.
  const [late] = await query<{ at: string | null }>("SELECT MIN(created_at) AS at FROM run_events WHERE rowid > ? AND status IN ('complete', 'degraded', 'failed') AND created_at < ?", upto?.run_events ?? 0, new Date(Date.parse(now) - DAY).toISOString());
  if (late?.at) faults.push(whole(late.at.slice(0, 10), UNSEALED));
  const seals = stored.slice(-10).reverse().map(s => ({ date: s.date, start: s.hash.slice(0, 12) }));
  let waiting = 0;
  for (const t of tables) waiting += (await query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE rowid > ?`, upto?.[t] ?? 0))[0]!.n;
  return { manifests: stored.length, rows, newest: seals[0] ?? null, seals, waiting, faults };
}

export const onD1 = (db: D1Database): Query => async <T>(sql: string, ...values: Value[]) => (await db.prepare(sql).bind(...values).all<T>()).results;
export const onR2 = (bucket: R2Bucket): Files => ({
  read: async key => (await bucket.get(key))?.text() ?? null,
  list: async () => {
    const keys: string[] = [];
    for (let cursor: string | undefined; ;) {
      const page: R2Objects = await bucket.list({ prefix: FOLDER, ...(cursor && { cursor }) });
      keys.push(...page.objects.map(o => o.key));
      if (!page.truncated) return keys;
      cursor = page.cursor;
    }
  },
});
