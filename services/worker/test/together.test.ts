import { expect, test, vi } from 'vitest';
import { onSchedule } from '../src/run/workflow.ts';
import { together } from '../src/together.ts';
import { makeEnv } from './helpers.ts';

test('one that fails keeps no other from its work, and every failure comes out', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined), done: string[] = [];
  const work = async (name: string, error?: Error): Promise<void> => { await Promise.resolve(); if (error) throw error; done.push(name); };
  await together(work('a'), work('b'));
  await expect(together(work('c', new RangeError('first')), work('d'), work('e', new TypeError('secret words')))).rejects.toThrow('first');
  expect(done).toEqual(['a', 'b', 'd']);
  expect(said.mock.calls).toEqual([[JSON.stringify({ at: 'together', error: 'TypeError' })]]);
  said.mockRestore();
});

test('at night the export, the look at last evening and the look at the journal each start, whichever of them fails', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const env = makeEnv({ DATA_SOURCE: 'live' }), asked: string[] = [], real = env.DB.prepare.bind(env.DB);
  const night = (fails: RegExp, broken = false): Promise<string> => {
    asked.length = 0;
    const DB = Object.assign(Object.create(env.DB) as D1Database, { prepare: (sql: string) => { asked.push(sql); if (fails.test(sql)) throw new Error(`refused: ${fails.source}`); return real(sql); } });
    const EXPORT_DATABASE = { create: async () => { asked.push('export'); if (broken) throw new Error('no export'); return {}; }, get: async () => { throw new Error('no export'); } } as unknown as Workflow;
    return onSchedule('20 3 * * *', Date.parse('2026-12-30T03:20:00Z'), { ...env, DB, EXPORT_DATABASE });
  };
  const LAST = /universe_members/, JOURNAL = /FROM accounts/;
  for (const [fails, broken, says] of [[/never/, false, null], [LAST, false, 'universe_members'], [JOURNAL, false, 'FROM accounts'], [/never/, true, 'no export']] as const) {
    if (says) await expect(night(fails, broken), says).rejects.toThrow(says); else await night(fails, broken);
    for (const start of [/^export$/, LAST, JOURNAL]) expect(asked.some(sql => start.test(sql)), `${says}: ${start.source}`).toBe(true);
  }
  said.mockRestore();
});
