import test from 'node:test';
import assert from 'node:assert/strict';
import { NIGHT } from '../cloudflare/live.mjs';
import { longestAttempt, measured, ownJobs, wallSeconds, halves } from '../gate_ci_time.mjs';

const job = (from, to, conclusion = 'success', status = 'completed') => ({ status, conclusion, started_at: `2026-12-29T10:${from}Z`, completed_at: status === 'completed' ? `2026-12-29T10:${to}Z` : null });
test('measures from the first start to the last end, not the sum', () => assert.equal(wallSeconds([job('00:00', '02:00'), job('00:10', '04:59')]), 299));
test('skipped and unfinished jobs do not count', () => assert.equal(wallSeconds([job('00:00', '01:00'), job('09:00', '09:00', 'skipped'), job('02:00', '', null, 'in_progress')]), 60));
test('nothing finished is an error, never a pass', () => assert.throws(() => wallSeconds([])));
test('a re-run an hour later is measured by itself', () => {
  const again = { ...job('00:00', '01:00'), run_attempt: 2, started_at: '2026-12-29T11:00:00Z', completed_at: '2026-12-29T11:01:30Z' };
  assert.equal(longestAttempt([{ ...job('00:00', '02:00'), run_attempt: 1 }, again]), 120);
  assert.throws(() => longestAttempt([]));
});
test('a re-run of the failed jobs alone does not count the others again (run 52537500787)', () => {
  // As GitHub listed it: the second attempt has the first one's green jobs as well, with their old times.
  const j = (run_attempt, name, from, to, conclusion = 'success') => ({ run_attempt, name, status: 'completed', conclusion, started_at: `2026-12-29T14:${from}Z`, completed_at: `2026-12-29T14:${to}Z` });
  const kept = n => [j(n, 'pack, rules, schema, copy, secrets', '06:52', '07:19'), j(n, 'which checks', '07:09', '07:20'), j(n, 'lint, types, dependency audit', '07:41', '08:35'), j(n, 'app unit tests', '07:42', '09:06'), j(n, 'Worker tests, half 1 of 2', '07:26', '08:03')];
  const first = [...kept(1), j(1, 'Worker tests, half 2 of 2', '07:26', '08:54', 'failure')], second = [...kept(2), j(2, 'Worker tests, half 2 of 2', '13:40', '14:32'), j(2, 'design match and browser tests', '13:44', '07:20', 'skipped')];
  assert.equal(longestAttempt(second), 460); // what went wrong
  const own = [...ownJobs(first, '2026-12-29T14:06:46Z'), ...ownJobs(second, '2026-12-29T14:13:30Z')];
  assert.deepEqual([own.length, longestAttempt(ownJobs(second, '2026-12-29T14:13:30Z')), longestAttempt(own)], [8, 52, 134]);
  // A first attempt that was too slow still counts after its last job alone ran again.
  assert.equal(longestAttempt([j(1, 'Worker tests', '00:00', '05:30'), j(2, 'gate-result', '10:00', '10:07')]), 330);
});
test('the checks and the deploy are told apart, by the last attempt', () => {
  const at = s => new Date(Date.UTC(2026, 11, 29) + s * 1000).toISOString();
  const j = (name, from, to, more = {}) => ({ name, run_attempt: 2, status: 'completed', conclusion: 'success', started_at: at(from), completed_at: at(to), ...more });
  const step = (name, from, to, conclusion = 'success') => ({ name, conclusion, started_at: at(from), completed_at: at(to) });
  const checks = [j('which checks', 0, 6), j('Worker tests', 8, 50), j('gate-result', 60, 70)];
  assert.deepEqual(halves([...checks, j('deploy', 70, 70, { conclusion: 'skipped' })]), { checks: 70, deploy: null, steps: [] });
  const deploy = j('deploy', 95, 215, { steps: [step('Set up job', 95, 97), step('Preview', 115, 160), step('Production, once preview is proved', 160, 214)] });
  const all = [j('Worker tests', -900, -600, { run_attempt: 1 }), ...checks, j("the app's files, built where no key is", 72, 92), deploy];
  assert.deepEqual(halves(all), { checks: 70, deploy: 143, steps: [['Preview', 45], ['Production', 54]] });
  deploy.steps[2] = step('Production, once preview is proved', 160, 160, 'skipped');
  assert.deepEqual(halves(all).steps, [['Preview', 45]]);
});
test('the run that is measured is never the night\'s, whoever started it', () => {
  const merge = { id: 1, event: 'push', display_title: 'Merge' }, byHand = { id: 2, event: 'workflow_dispatch', display_title: 'ci' };
  for (const night of [{ id: 3, event: 'schedule', display_title: 'ci' }, { id: 4, event: 'workflow_dispatch', display_title: NIGHT }]) assert.deepEqual([measured([night, merge]), measured([night, byHand, merge]), measured([night])], [merge, byHand, undefined]);
});
