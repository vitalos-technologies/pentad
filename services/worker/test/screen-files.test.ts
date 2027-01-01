// DAT-061, DAT-062: what a screen shows of a provider between two evenings, in one file for each question.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { askOnce, clearScreenFiles, screenFile } from '../src/storage/screen-files.ts';

interface File { at: number; value: string | null }
const RAW = bindings.RAW, KEY = 'news/a.json', NOW = Date.parse('2026-12-29T12:00:00Z'), is = (f: File): boolean => f.value !== null;
const keys = async (): Promise<string[]> => (await RAW.list({ prefix: 'news/' })).objects.map(o => o.key);
beforeEach(async () => { await clearScreenFiles(RAW, Date.now() + 9e9); });
/** A provider that takes a moment, and how often it was asked. */
const provider = (value: string | null = 'new', ms = 100): { asked: number; ask: () => Promise<File> } => { const p = { asked: 0, ask: async (): Promise<File> => { p.asked++; await scheduler.wait(ms); return { at: NOW, value }; } }; return p; };

test('DAT-063: two who open the screen at once make one question, and the first time the second waits for its answer', async () => {
  const p = provider(), open = (): Promise<File | null> => askOnce<File>(RAW, KEY, NOW, null, is, p.ask);
  expect(await Promise.all([open(), open(), open()])).toEqual(Array.from({ length: 3 }, () => ({ at: NOW, value: 'new' })));
  expect([p.asked, await screenFile<File>(RAW, KEY)]).toEqual([1, { at: NOW, value: 'new' }]);
});
test('whoever comes while somebody asks is told at once what was known before', async () => {
  const p = provider('new', 1000), old = { at: NOW - 9e5, value: 'old' };
  await RAW.put(KEY, JSON.stringify(old));
  const first = askOnce<File>(RAW, KEY, NOW, old, is, p.ask);
  await scheduler.wait(200);
  const began = Date.now(), second = await askOnce<File>(RAW, KEY, NOW + 200, old, is, p.ask);
  expect([second, Date.now() - began < 700, (await first)!.value, p.asked]).toEqual([old, true, 'new', 1]);
});
test('one who was broken off while asking keeps nobody waiting for longer than half a minute', async () => {
  const gone = (): Promise<File> => Promise.reject(new Error('broken off')), p = provider();
  await expect(askOnce<File>(RAW, KEY, NOW, null, is, gone)).rejects.toThrow('broken off');
  expect([(await askOnce<File>(RAW, KEY, NOW + 30_000, null, is, p.ask))!.value, p.asked]).toEqual(['new', 1]);
});
test('a bucket that doesn\'t answer, and a file that can\'t be read, keep nobody from asking', async () => {
  const broken = new Proxy(RAW, { get: () => () => Promise.reject(new Error('no bucket')) }), p = provider();
  expect([await screenFile(broken, KEY), (await askOnce<File>(broken, KEY, NOW, null, is, p.ask))!.value]).toEqual([null, 'new']);
  await RAW.put(KEY, '{');
  expect(await screenFile(RAW, KEY)).toBeNull();
});
test('DAT-063: what no screen asked anew for a day goes, and nothing beside it', async () => {
  await RAW.put('lines/1D/AAA.json', '1'); await RAW.put(KEY, '1'); await RAW.put('newsroom.json', '1'); await RAW.put('raw/kept.json', '1');
  await clearScreenFiles(RAW, Date.now() + 23 * 3_600_000);
  expect(await keys()).toEqual([KEY]);
  await clearScreenFiles(RAW, Date.now() + 25 * 3_600_000);
  expect([await keys(), (await RAW.list({ prefix: 'lines/' })).objects.length, await RAW.head('newsroom.json') !== null, await RAW.head('raw/kept.json') !== null]).toEqual([[], 0, true, true]);
});
