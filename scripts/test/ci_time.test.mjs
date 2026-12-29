import test from 'node:test';
import assert from 'node:assert/strict';
import { longestAttempt, wallSeconds, halves } from '../gate_ci_time.mjs';

const job = (from, to, conclusion = 'success', status = 'completed') => ({ status, conclusion, started_at: `2026-12-29T10:${from}Z`, completed_at: status === 'completed' ? `2026-12-29T10:${to}Z` : null });
test('measures from the first start to the last end, not the sum', () => assert.equal(wallSeconds([job('00:00', '02:00'), job('00:10', '04:59')]), 299));
test('skipped and unfinished jobs do not count', () => assert.equal(wallSeconds([job('00:00', '01:00'), job('09:00', '09:00', 'skipped'), job('02:00', '', null, 'in_progress')]), 60));
test('nothing finished is an error, never a pass', () => assert.throws(() => wallSeconds([])));
test('a re-run an hour later is measured by itself', () => {
  const again = { ...job('00:00', '01:00'), run_attempt: 2, started_at: '2026-12-29T11:00:00Z', completed_at: '2026-12-29T11:01:30Z' };
  assert.equal(longestAttempt([{ ...job('00:00', '02:00'), run_attempt: 1 }, again]), 120);
  assert.throws(() => longestAttempt([]));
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
