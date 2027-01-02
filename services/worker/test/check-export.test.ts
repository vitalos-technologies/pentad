// OPS-010: the weekly look at the newest export, and how its result shows. Rows are invented.
import { introspectWorkflowInstance } from 'cloudflare:test';
import { env as bindings } from 'cloudflare:workers';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { Health } from '@pentad/shared/schemas';
import journal from '../../../config/journal-tables.json';
import { checkExport } from '../src/run/check-export.ts';
import { writeExport } from '../src/run/export.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { onD1, onR2, sealJournal } from '../src/storage/manifest.ts';
import { ask, makeEnv, noExports, noSeals, serveKeys } from './helpers.ts';

const DB = bindings.DB, RAW = bindings.RAW, KEY = 'exports/daily/2027-02-07.ndjson.gz';
let n = 0;
const text = async (key: string): Promise<string> => new Response((await RAW.get(key))!.body.pipeThrough(new DecompressionStream('gzip'))).text();
const put = async (t: string): Promise<void> => { await RAW.put(KEY, await new Response(new Response(t).body!.pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); };
/** The file with one line, or its whole text, made different. */
const change = async (from: string | RegExp, to: string): Promise<void> => { const before = await text(KEY), after = before.replace(from, to); expect(after).not.toBe(before); await put(after); };

const clean = async (): Promise<void> => {
  for (const k of (await RAW.list()).objects) await RAW.delete(k.key);
  await noSeals(DB); await noExports(DB);
  await DB.prepare('DELETE FROM notifications').run();
};
afterAll(clean);
beforeEach(async () => {
  n++; serveKeys();
  await clean();
  const seal = (date: string): Promise<unknown> => sealJournal({ query: onD1(DB), files: onR2(RAW), put: async (k, t) => { await RAW.put(k, t); }, add: async row => { await DB.prepare(`INSERT INTO journal_manifests (${Object.keys(row).join(', ')}) VALUES (?, ?, ?, ?, ?, ?)`).bind(...Object.values(row)).run(); } }, date, `${date}T21:50:00.000Z`);
  const job = (id: string, note: string): Promise<unknown> => DB.prepare("INSERT INTO job_runs (id, run_id, step, started_at, finished_at, ok, items, dropped, cost_micro_usd, note, created_at) VALUES (?1, ?1, 'x', 'x', 'x', 1, 0, 0, 0, ?2, 'x')").bind(`ce${n}-${id}`, `${note} ${n}`).run();
  await job('a', 'first'); await seal('2027-02-05');
  await job('b', 'second'); await job('c', 'third'); await seal('2027-02-06');
  await job('d', 'after the last seal');
  await writeExport({ db: DB, bucket: RAW }, '2027-02-07', '2027-02-07T03:20:00.000Z');
});

test('a whole export with its last evenings as they were sealed is good', async () => {
  const got = await checkExport(RAW, KEY);
  expect(got).toMatchObject({ evenings: 2, faults: [] });
  expect([got.tables > 40, got.rows > 4]).toEqual([true, true]);
});
test('a row that was changed, is gone, or stands in another place shows, by its evening and table only', async () => {
  const good = await text(KEY), row = (id: string): string => good.split('\n').find(l => l.includes(`"ce${n}-${id}"`) && l.startsWith('['))!;
  await change(`"second ${n}"`, `"secret ${n}"`);
  expect((await checkExport(RAW, KEY)).faults).toEqual(['2027-02-06: job_runs is not what the manifest names']);
  await put(good); await change(`${row('b')}\n${row('c')}`, `${row('c')}\n${row('b')}`);
  expect((await checkExport(RAW, KEY)).faults).toEqual(['2027-02-06: job_runs is not what the manifest names']);
  await put(good); await change(`${row('a')}\n`, '');
  expect((await checkExport(RAW, KEY)).faults).toEqual([expect.stringMatching(/^job_runs says \d+ rows and holds \d+$/), '2027-02-05: job_runs is not what the manifest names']);
  await put(good); await change(`"after the last seal ${n}"`, '"changed"'); // in no manifest yet
  expect((await checkExport(RAW, KEY)).faults).toEqual([]);
});
test('after a way back the newest evening names a table of the version after: announced it is looked at like the others, and else it is a fault', async () => {
  const announced = journal.announced as string[], was = [...announced], drop = async (): Promise<void> => { await DB.prepare('DROP TABLE IF EXISTS later_things').run(); };
  await drop();
  try {
    announced.splice(0, Infinity, 'later_things');
    await DB.batch(['CREATE TABLE later_things (id TEXT PRIMARY KEY, what TEXT)',
      ...['BEFORE UPDATE ON later_things', 'BEFORE DELETE ON later_things', 'BEFORE INSERT ON later_things WHEN EXISTS (SELECT 1 FROM later_things WHERE id = NEW.id)'].map((when, k) => `CREATE TRIGGER later_things_no_${['update', 'delete', 'replace'][k]!} ${when} BEGIN SELECT RAISE(ABORT, 'journal is immutable: later_things'); END`),
      "INSERT INTO later_things VALUES ('l1', 'of a later version')"].map(sql => DB.prepare(sql)));
    await sealJournal({ query: onD1(DB), files: onR2(RAW), put: async (k, t) => { await RAW.put(k, t); }, add: async row => { await DB.prepare(`INSERT INTO journal_manifests (${Object.keys(row).join(', ')}) VALUES (?, ?, ?, ?, ?, ?)`).bind(...Object.values(row)).run(); } }, '2027-02-07', '2027-02-07T21:40:00.000Z');
    await writeExport({ db: DB, bucket: RAW }, '2027-02-07', '2027-02-08T03:20:00.000Z');
    expect(await checkExport(RAW, KEY)).toMatchObject({ evenings: 3, faults: [] });
    const good = await text(KEY);
    await change('"of a later version"', '"changed"');
    expect((await checkExport(RAW, KEY)).faults).toEqual(['2027-02-07: later_things is not what the manifest names']);
    await put(good); announced.splice(0, Infinity);
    expect((await checkExport(RAW, KEY)).faults).toEqual(['2027-02-07: later_things is not what the manifest names']);
  } finally { announced.splice(0, Infinity, ...was); await drop(); }
});
test('a file that is cut off, a manifest that is gone and one that was changed show', async () => {
  const good = await text(KEY);
  await put(good.slice(0, good.lastIndexOf('{"counts"')));
  expect((await checkExport(RAW, KEY)).faults).toEqual(['the file is cut off']);
  await put(good);
  const [first, second] = (await RAW.list({ prefix: 'journal/' })).objects.map(o => o.key);
  await RAW.delete(first!); await RAW.put(second!, `${await (await RAW.get(second!))!.text()} `);
  expect((await checkExport(RAW, KEY)).faults).toEqual(['2027-02-05: the manifest is gone', '2027-02-06: the manifest was changed']);
});

const night = async (date: string): Promise<unknown> => {
  await using instance = await introspectWorkflowInstance(bindings.EXPORT_DATABASE, `ce${n}-${date}`);
  await bindings.EXPORT_DATABASE.create({ id: `ce${n}-${date}`, params: { londonDate: date } });
  await instance.waitForStatus('complete');
  return await DB.prepare("SELECT ok, note FROM job_runs WHERE id = ? AND step = 'export check'").bind(`export-check-${date}`).first();
};
test('it is made on Sundays, inside the night\u2019s own Workflow, and /api/health says how the last one went; a fault is told to the Owner', async () => {
  const env = makeEnv(), health = async (): Promise<Health> => Health.parse(await (await ask('/api/health', { env })).json());
  await ensureAccount(env);
  expect(await night('2027-02-14')).toEqual({ ok: 1, note: expect.stringMatching(/^exports\/daily\/2027-02-14\.ndjson\.gz: \d+ tables; the last 2 evenings fit their manifests$/) as string });
  expect((await health()).export_check).toMatchObject({ ok: true });
  expect(await night('2027-02-15')).toBeNull(); // a Monday
  for (const k of (await RAW.list({ prefix: 'journal/' })).objects) await RAW.delete(k.key);
  expect(await night('2027-02-21')).toEqual({ ok: 0, note: 'exports/daily/2027-02-21.ndjson.gz: 2027-02-05: the manifest is gone; 2027-02-06: the manifest is gone' });
  const ill = await health();
  expect([ill.export_check?.ok, ill.problems]).toEqual([false, []]); // no deploy waits for it
  expect((await DB.prepare("SELECT title, category FROM notifications WHERE kind = 'export_broken'").all()).results).toEqual([{ title: 'The backup has a fault', category: 'research' }]);
  // Every night until it holds, and then weekly again.
  expect(await night('2027-02-22')).toMatchObject({ ok: 0 });
  await noSeals(DB);
  expect(await night('2027-02-23')).toMatchObject({ ok: 1 });
  expect(await night('2027-02-24')).toBeNull();
});
