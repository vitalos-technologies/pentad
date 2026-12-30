// OPS-003, OPS-004, SEC-013: a line in the log says where and which run, and never what an error or a provider said.
import { beforeEach, expect, test, vi, type MockInstance } from 'vitest';
import worker from '../src/index.ts';
import { logError, logFault, logWarning } from '../src/log.ts';
import { dailyRun, type Steps } from '../src/run/daily.ts';
import { makeEnv } from './helpers.ts';

let errors: MockInstance, warnings: MockInstance;
beforeEach(() => { errors = vi.spyOn(console, 'error').mockImplementation(() => undefined); warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
const lines = (spy = errors): unknown[] => spy.mock.calls.map(c => { expect(c).toHaveLength(1); return JSON.parse(c[0] as string) as unknown; });

test('an error gives its name, with the run and the step, and never its message', () => {
  logError('run', new RangeError('the key sk-secret of owner@example.invalid'), { run: 'daily-acc-2026-12-28', step: 'research 3' });
  logError('run', 'a plain text that was thrown');
  logFault('fills', 'a fill without a quantity', { order: 'ord_1' });
  logWarning('slow_query', { ms: 240, sql: 'SELECT 1' });
  expect(lines()).toEqual([
    { at: 'run', run: 'daily-acc-2026-12-28', step: 'research 3', error: 'RangeError' }, { at: 'run', error: 'unknown' }, { at: 'fills', order: 'ord_1', note: 'a fill without a quantity' },
  ]);
  expect(lines(warnings)).toEqual([{ at: 'slow_query', ms: 240, sql: 'SELECT 1' }]);
});

test('only the named fields get into a line, and nothing that looks like a key, a token or an address does', () => {
  const answer = { status: 200, body: { positions: ['a whole answer'] }, headers: { authorization: 'Bearer abc' } };
  logError('request', new Error('x'), { path: '/api/today', ...answer });
  expect(lines()).toEqual([{ at: 'request', path: '/api/today', error: 'Error' }]);
  errors.mockClear();
  for (const bad of ['a'.repeat(33), `/x?token=${'Ab1_'.repeat(12)}`, 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjEyMyJ9.eyJhIjoxfQ.sig', 'write to owner@example.invalid', 'Bearer abc', 'bearer abc']) logFault('x', bad);
  expect(new Set(lines().map(l => (l as { note: string }).note))).toEqual(new Set(['(left out)']));
  errors.mockClear();
  // Our own ids are fine, and a long text is cut.
  for (const id of [crypto.randomUUID(), 'daily-01JGABCDEFGHJKMNPQRSTVWXYZ-2026-12-28', '/api/assets/BTC%2FUSD/bars']) logFault('x', id);
  logFault('x', 'word '.repeat(100));
  expect(lines().map(l => (l as { note: string }).note.length)).toEqual([36, 43, 26, 160]);
});

test('a field that is no text after all never throws, because that would hide the first error', () => {
  for (const [value, says] of [[null, 'null'], [true, 'true'], [{}, '[object Object]']] as const) { errors.mockClear(); logError('x', new RangeError('y'), { run: value as unknown as string }); expect(lines()).toEqual([{ at: 'x', run: says, error: 'RangeError' }]); }
});

test('a name an error gave itself is looked at as well', () => {
  const e = new Error('x'); e.name = `Key${'Z9'.repeat(20)}`;
  logError('x', e);
  expect(lines()).toEqual([{ at: 'x', error: '(left out)' }]);
});

test('a cron that fails is written down and still counts as failed, without the first error or its message', async () => {
  const DB = { prepare: () => { throw new TypeError('owner@example.invalid holds NOVA'); } } as unknown as D1Database;
  const failed = await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.parse('2026-12-28T21:15:00Z'), noRetry: () => undefined }, makeEnv({ DB })).then(() => null, (e: unknown) => (e instanceof Error ? e : null));
  expect(lines()).toEqual([{ at: 'cron', cron: '*/5 * * * *', error: 'TypeError' }]);
  expect([failed?.message, failed?.cause]).toEqual(['the cron */5 * * * * failed: TypeError', undefined]);
});

test('a step of the evening run that fails says which run and which step', async () => {
  const steps: Steps = { do: (name, work) => (name === 'calendar' ? Promise.reject(new SyntaxError('half an answer: {"bars":')) : work()), sleep: async () => undefined };
  const { runId } = await dailyRun({ env: makeEnv({ DATA_SOURCE: 'live' }), steps, londonDate: '2026-12-28', options: { clock: { now: () => Date.parse('2026-12-28T21:15:00Z'), sleep: async () => undefined } } });
  expect(runId).toMatch(/^daily-.+-2026-12-28$/);
  expect(lines()).toContainEqual({ at: 'run', run: runId, step: 'calendar', error: 'SyntaxError' });
  expect(JSON.stringify(lines())).not.toContain('half an answer');
});
