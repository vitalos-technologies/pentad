// The nightly try of the lock on journal/ (../src/ops/lock.ts): it "holds" only on R2's own refusal of both, and nothing else.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { Health } from '@pentad/shared/schemas';
import type { Env } from '../src/env.ts';
import { checkLock, stands, watchdog } from '../src/ops/watchdog.ts';
import { onSchedule } from '../src/run/workflow.ts';
import { LOCK_TEST, onD1, onR2, sealJournal, verifyJournal } from '../src/storage/manifest.ts';
import { all } from './broker/bench.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const db = bindings.DB, RAW = bindings.RAW;
const locked = (): never => { throw Object.assign(new Error('put: The object is locked by the bucket policy. (10069)')); };
type Way = 'locked' | 'coded' | 'down' | 'open';
const refuse = (how: Way): void => { if (how === 'locked') locked(); if (how === 'coded') throw Object.assign(new Error('no'), { code: 10069 }); if (how === 'down') throw new Error('We encountered an internal error. Please try again. (10001)'); };
/** The bucket as Cloudflare would have it: making a file goes, and then each of the two as told. */
const bucket = (over: Way, gone: Way): R2Bucket => new Proxy(RAW, { get(target, name) {
  if (name === 'put') return async (...a: Parameters<R2Bucket['put']>) => { if (a[2] === undefined) refuse(over); return target.put(...a); };
  if (name === 'delete') return async (key: string) => { refuse(gone); return target.delete(key); };
  const member: unknown = Reflect.get(target, name); return typeof member === 'function' ? member.bind(target) : member;
} });
const at = (d: number): string => `2031-02-${String(d).padStart(2, '0')}T03:20:00.000Z`;
const night = (d: number, over: Way, gone: Way, more: Partial<Env> = {}): Promise<boolean | null> => checkLock(makeEnv({ RAW: bucket(over, gone), ...more }), at(d));
const told = async (): Promise<string[]> => (await all<{ title: string }>('SELECT title FROM notifications ORDER BY rowid')).map(r => r.title);
const file = async (): Promise<string | null> => (await RAW.get(LOCK_TEST))?.text() ?? null;
beforeEach(async () => {
  await db.batch([...['signals', 'notifications', 'accounts'].map(t => db.prepare(`DELETE FROM ${t}`)), db.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES ('acc', 'owner@example.invalid', '2026-01-01T00:00:00.000Z')")]);
  await RAW.delete(LOCK_TEST);
});
const BROKEN = "The lock on Pentad's records does not hold", UNCLEAR = "The lock on Pentad's records could not be checked";

test('it holds when R2 refuses both with its own code, as a number or in words, and says nothing', async () => {
  expect(await night(1, 'locked', 'locked')).toBe(true);
  const text = await file();
  expect(await night(2, 'coded', 'locked')).toBe(true);
  expect([await file(), await told()]).toEqual([text, []]);
});

test('either one that goes through means that it does not hold: told at once, every night, and the file is put back', async () => {
  let d = 1;
  for (const [over, gone] of [['open', 'locked'], ['locked', 'open'], ['open', 'open'], ['open', 'down']] as const) {
    await db.prepare('DELETE FROM notifications').run();
    expect(await night(d++, over, gone), `${over} ${gone}`).toBe(false);
    expect([await told(), await file()]).toEqual([[BROKEN], 'This file is here to be tried: nobody may change or delete it.\n']);
  }
  await night(d, 'open', 'open');
  expect(await told()).toEqual([BROKEN, BROKEN]);
});

test('any other failure is not known, never "holds", and is told from the third night on', async () => {
  for (const [d, over, gone] of [[1, 'down', 'locked'], [2, 'locked', 'down']] as const) expect(await night(d, over, gone)).toBeNull();
  expect(await told()).toEqual([]);
  expect(await night(3, 'down', 'down')).toBeNull();
  expect(await told()).toEqual([UNCLEAR]);
  expect(await night(4, 'locked', 'locked')).toBe(true);
  expect(await night(5, 'down', 'down')).toBeNull(); // counted from one again
  expect(await told()).toEqual([UNCLEAR]);
  const none = { get: async () => { throw new Error('down'); } } as unknown as R2Bucket;
  expect(await checkLock(makeEnv({ RAW: none }), at(6))).toBeNull();
});

test('a file that an earlier night made and that is gone or changed means that it does not hold', async () => {
  await night(1, 'locked', 'locked');
  await RAW.delete(LOCK_TEST);
  expect(await night(2, 'locked', 'locked')).toBe(false);
  expect(await night(3, 'locked', 'locked')).toBe(true); // made again
  await RAW.put(LOCK_TEST, 'something else');
  expect(await night(4, 'locked', 'locked')).toBe(false);
  expect(await told()).toEqual([BROKEN, BROKEN]);
});

test('on a machine of our own there is no lock: nobody is told', async () => {
  expect(await night(1, 'open', 'open', { APP_ENV: 'local' })).toBe(false);
  expect(await told()).toEqual([]);
});

test('the night tries it on sample data too, writes down what it saw, and the journal then counts as not good', async () => {
  const day = Date.parse('2031-03-01T03:20:00.000Z');
  expect(await onSchedule('20 3 * * *', day, makeEnv({ RAW: bucket('open', 'locked') }))).toBe('off');
  expect(await all("SELECT ok, note FROM job_runs WHERE id = 'journal-lock-2031-03-01'")).toEqual([{ ok: 0, note: 'overwriting: went through, deleting: locked' }]);
  await watchdog(makeEnv({ DATA_SOURCE: 'live' }), '2031-03-01T03:25:00.000Z');
  expect((await stands(db)).signals.journal?.state).toBe('bad');
});

test('the journal overlooks this one name and no other', async () => {
  await RAW.put(LOCK_TEST, 'x');
  const files = onR2(RAW), look = async (): Promise<string[]> => (await verifyJournal(onD1(db), files, '2031-03-02T00:00:00.000Z')).faults.map(f => f.what);
  expect(await look()).not.toContain('a manifest is in R2 and not on record');
  for (const name of [`${LOCK_TEST}.json`, 'journal/lock-test.txt2', 'journal/LOCK-TEST.txt', 'journal/x/lock-test.txt']) {
    await RAW.put(name, 'x');
    expect(await look(), name).toContain('a manifest is in R2 and not on record');
    expect((await sealJournal({ query: onD1(db), files, put: async () => undefined, add: async () => undefined }, '2031-03-01', '2031-03-01T22:00:00.000Z')).state, name).toBe('broken');
    await RAW.delete(name);
  }
});

test('health shows what the last night gave, with the number of an answer nobody knows and never its words', async () => {
  serveKeys();
  const says = async (d: number, error: unknown): Promise<unknown> => {
    const raw = new Proxy(bucket('open', 'open'), { get(target, name) { return name === 'delete' || name === 'put' ? async (...a: Parameters<R2Bucket['put']>) => { if (name === 'delete' || a[2] === undefined) throw error; return target.put(...a); } : Reflect.get(target, name) as unknown; } });
    await checkLock(makeEnv({ RAW: raw }), at(d));
    return Health.parse(await (await ask('/api/health')).json()).lock;
  };
  expect(Health.parse(await (await ask('/api/health')).json()).lock).toBeNull();
  const both = (what: string): string => `overwriting: ${what}, deleting: ${what}`;
  expect(await says(21, Object.assign(new Error('put: secret words'), { code: 10001 }))).toEqual({ at: at(21), state: 'unknown', why: both('no clear answer (10001)') });
  expect(await says(22, new Error('put: secret words (10043)'))).toMatchObject({ why: both('no clear answer (10043)') });
  expect(await says(23, new Error('secret words'))).toMatchObject({ why: both('no clear answer') });
  expect(await says(24, new Error('put: locked (10069)'))).toEqual({ at: at(24), state: 'ok', why: both('locked') });
});
