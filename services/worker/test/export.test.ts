// DAT-060, DBS-007: the daily export in the real runtime, and how many are kept. That it can be restored: scripts/test/restore_export.test.mjs.
import { introspectWorkflowInstance } from 'cloudflare:test';
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { writeExport } from '../src/run/export.ts';
import { LEFT_OUT, restorable } from '../src/storage/export.ts';
import { migrate } from './migrate.ts';

const DB = bindings.DB, RAW = bindings.RAW, NOW = '2027-02-01T03:20:00.000Z';
const keys = async (prefix: string): Promise<string[]> => (await RAW.list({ prefix })).objects.map(o => o.key);
const read = async (key: string): Promise<string> => new Response((await RAW.get(key))!.body.pipeThrough(new DecompressionStream('gzip'))).text();
beforeEach(async () => { for (const k of await keys('')) await RAW.delete(k); });

test('the Workflow writes the file and one row with the counts and sizes', async () => {
  await using instance = await introspectWorkflowInstance(bindings.EXPORT_DATABASE, 'export-2027-02-01');
  await bindings.EXPORT_DATABASE.create({ id: 'export-2027-02-01', params: { londonDate: '2027-02-01' } });
  await instance.waitForStatus('complete');
  expect(await instance.getOutput()).toEqual({ outcome: 'done' });
  const key = 'exports/daily/2027-02-01.ndjson.gz', { counts } = restorable(await read(key));
  const row = (await DB.prepare("SELECT ok, items, note FROM job_runs WHERE id = 'export-2027-02-01'").first<{ ok: number; items: number; note: string }>())!;
  expect([row.ok, row.items]).toEqual([1, Object.values(counts).reduce((a, b) => a + b, 0)]);
  // OPS-041: start, export, record, the weekly check, and the count itself.
  expect(await DB.prepare("SELECT items FROM job_runs WHERE step = 'workflow steps' AND run_id = 'export-2027-02-01'").first('items')).toBe(5);
  expect(row.note).toMatch(/^exports\/daily\/2027-02-01\.ndjson\.gz; file [1-9]\d* bytes; database [1-9]\d* bytes$/);
});

test('the sample data, exported and restored into a new D1 database, is the same table by table, guards included', async () => {
  const { SEEDED, RESTORED } = bindings;
  await migrate(SEEDED, bindings.TEST_MIGRATIONS);
  await SEEDED.batch(bindings.TEST_SEED.split(/;\s*\n/).map(q => q.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean).map(q => SEEDED.prepare(q)));
  const { key } = await writeExport({ db: SEEDED, bucket: RAW }, '2027-02-01', NOW);
  const { statements, counts } = restorable(await read(key));
  for (const q of statements) await RESTORED.prepare(q).run();
  const made = async (db: D1Database): Promise<{ type: string; name: string; sql: string }[]> => (await db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name NOT LIKE '!_cf%' ESCAPE '!' ORDER BY type, name").all<{ type: string; name: string; sql: string }>()).results;
  const before = await made(SEEDED);
  expect(await made(RESTORED)).toEqual(before);
  const tables = before.filter(t => t.type === 'table').map(t => t.name), rows = async (db: D1Database, t: string): Promise<unknown[]> => (await db.prepare(`SELECT rowid AS place, * FROM "${t}" ORDER BY rowid`).all()).results;
  for (const t of tables) if (t !== 'job_runs') expect(await rows(RESTORED, t), t).toEqual(await rows(SEEDED, t)); // the export's own row is written after it
  expect(tables.sort()).toEqual([...Object.keys(counts), ...LEFT_OUT].sort());
  expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
  await expect(RESTORED.prepare('DELETE FROM runs').run()).rejects.toThrow('journal is immutable');
});

test('many pages come out whole', async () => {
  await DB.prepare("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3210) INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) SELECT 'S' || x, '2027-01-29', '1', '1', '1', '1', '1', 'sip', 'x' FROM c").run();
  const done = await writeExport({ db: DB, bucket: RAW }, '2027-02-01', NOW);
  const { counts, madeAt } = restorable(await read(done.key));
  expect([counts.bars_daily, madeAt]).toEqual([3210, NOW]);
});

test('the first export of a month is kept as that month\'s; later ones are not', async () => {
  await writeExport({ db: DB, bucket: RAW }, '2027-02-01', NOW);
  const first = (await RAW.head('exports/monthly/2027-02.ndjson.gz'))!.etag;
  await writeExport({ db: DB, bucket: RAW }, '2027-02-02', '2027-02-02T03:20:00.000Z');
  expect(await keys('exports/')).toEqual(['exports/daily/2027-02-01.ndjson.gz', 'exports/daily/2027-02-02.ndjson.gz', 'exports/monthly/2027-02.ndjson.gz']);
  expect((await RAW.head('exports/monthly/2027-02.ndjson.gz'))!.etag).toBe(first);
  expect(await read('exports/monthly/2027-02.ndjson.gz')).toBe(await read('exports/daily/2027-02-01.ndjson.gz'));
});

test('an export with a row that cannot be put back is on record as not good, and takes no other\'s place', async () => {
  await RAW.put('exports/daily/2026-01-01.ndjson.gz', 'old');
  await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES ('zero', 1, 'a' || char(0) || 'b', 'x')").run();
  try {
    await using instance = await introspectWorkflowInstance(bindings.EXPORT_DATABASE, 'export-2027-03-01');
    await bindings.EXPORT_DATABASE.create({ id: 'export-2027-03-01', params: { londonDate: '2027-03-01' } });
    await instance.waitForStatus('complete');
    const row = (await DB.prepare("SELECT ok, note FROM job_runs WHERE id = 'export-2027-03-01'").first<{ ok: number; note: string }>())!;
    expect([row.ok, row.note.split('; ').at(-1)]).toEqual([0, 'cannot be restored: a row that is too long or has a zero byte in watchlist_items']);
    expect(await keys('exports/')).toEqual(['exports/daily/2026-01-01.ndjson.gz', 'exports/daily/2027-03-01.ndjson.gz']); // no monthly one
  } finally { await DB.prepare("DELETE FROM watchlist_items WHERE account_id = 'zero'").run(); }
  // Put right and started by hand on the same day (docs/80-runbook.md): it has a row of its own, so the watchdog sees it.
  await using again = await introspectWorkflowInstance(bindings.EXPORT_DATABASE, 'by-hand');
  await bindings.EXPORT_DATABASE.create({ id: 'by-hand', params: { londonDate: '2027-03-01' } });
  await again.waitForStatus('complete');
  expect(await DB.prepare("SELECT ok, step FROM job_runs WHERE id = 'by-hand'").first()).toEqual({ ok: 1, step: 'export' });
});

test('35 daily and 12 monthly ones are kept, by number and not by age, and nothing else is touched', async () => {
  const old = (n: number): string => new Date(Date.UTC(2026, 9, 1) + n * 86_400_000).toISOString().slice(0, 10); // months before: an export that had stopped
  for (let k = 0; k < 36; k++) await RAW.put(`exports/daily/${old(k)}.ndjson.gz`, 'x');
  for (let k = 0; k < 13; k++) await RAW.put(`exports/monthly/2026-${String(k + 1).padStart(2, '0')}.ndjson.gz`.replace('2026-13', '2027-01'), 'x');
  const others = ['exports/daily/2020-01-01.ndjson.gz.txt', 'exports/daily/notes', 'exports/2020-01-01.ndjson.gz', 'journal/2020-01-01-a.json', 'raw/alpaca/2020/01/01/a.json.gz'];
  for (const k of others) await RAW.put(k, 'x');
  await writeExport({ db: DB, bucket: RAW }, '2027-02-01', NOW);
  const daily = (await keys('exports/daily/')).filter(k => k.endsWith('.gz')), monthly = await keys('exports/monthly/');
  expect([daily.length, daily[0], daily.at(-1)]).toEqual([35, `exports/daily/${old(2)}.ndjson.gz`, 'exports/daily/2027-02-01.ndjson.gz']);
  expect([monthly.length, monthly[0], monthly.at(-1)]).toEqual([12, 'exports/monthly/2026-03.ndjson.gz', 'exports/monthly/2027-02.ndjson.gz']);
  for (const k of others) expect(await RAW.head(k), k).not.toBeNull();
});

test('an export that cannot be restored pushes no older one out, however many there are; the next good one does (DBS-007)', async () => {
  const old = (n: number): string => `exports/daily/${new Date(Date.UTC(2026, 9, 1) + n * 86_400_000).toISOString().slice(0, 10)}.ndjson.gz`;
  for (let k = 0; k < 40; k++) await RAW.put(old(k), 'x');
  for (let k = 1; k <= 12; k++) await RAW.put(`exports/monthly/2026-${String(k).padStart(2, '0')}.ndjson.gz`, 'x');
  await DB.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) VALUES ('zero', 1, 'a' || char(0) || 'b', 'x')").run();
  try {
    expect((await writeExport({ db: DB, bucket: RAW }, '2027-02-01', NOW)).unfit).toEqual(['watchlist_items']);
  } finally { await DB.prepare("DELETE FROM watchlist_items WHERE account_id = 'zero'").run(); }
  expect([(await keys('exports/daily/')).length, (await keys('exports/monthly/')).length, await RAW.head(old(0)) !== null]).toEqual([41, 12, true]);
  await writeExport({ db: DB, bucket: RAW }, '2027-02-02', '2027-02-02T03:20:00.000Z');
  expect([(await keys('exports/daily/')).length, await RAW.head(old(0))]).toEqual([35, null]);
});

test('an export that breaks half way leaves the files as they were, and takes none away', async () => {
  for (let k = 0; k < 40; k++) await RAW.put(`exports/daily/2026-0${1 + Math.floor(k / 20)}-${String(1 + (k % 20)).padStart(2, '0')}.ndjson.gz`, 'x');
  const broken = new Proxy(DB, { get: (db, name) => (name === 'prepare' ? (sql: string) => { if (sql.includes('FROM "fills"')) throw new Error('down'); return db.prepare(sql); } : Reflect.get(db, name) as unknown) });
  await expect(writeExport({ db: broken, bucket: RAW }, '2027-02-01', NOW)).rejects.toThrow('down');
  expect(await keys('exports/')).toHaveLength(40);
});
