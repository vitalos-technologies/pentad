import assert from 'node:assert/strict';
import test from 'node:test';
import { finishedRuns, notGreen } from '../gate_phases_green.mjs';
import { inARow, rowProblem } from '../gate_unattended.mjs';

const winter = ['2027-01-10', '2027-01-09', '2027-01-08', '2027-01-07', '2027-01-06', '2027-01-05'].map(date => ({ date, began: `${date}T21:15:20.000Z`, ended: `${date}T21:48:00.000Z`, status: 'complete' }));
const NEXT_DAY = Date.parse('2027-01-11T09:00:00Z');
const but = (k, over) => winter.map((e, i) => (i === k ? { ...e, ...over } : e));

test('five evenings in a row pass, four do not, and what broke the row is named', () => {
  assert.equal(rowProblem(winter.slice(0, 5), NEXT_DAY, '5'), null);
  assert.equal(rowProblem(winter.slice(0, 4), NEXT_DAY, '5'), '4 of 5 evenings in a row: 2027-01-06 has no run');
  for (const status of ['degraded', 'failed', 'running']) assert.equal(rowProblem(but(4, { status }), NEXT_DAY, '5'), `4 of 5 evenings in a row: 2027-01-06 ended ${status}`);
  assert.match(rowProblem(winter.filter((_, k) => k !== 2), NEXT_DAY, '5'), /^2 of 5 .*2027-01-08 has no run$/);
  assert.equal(rowProblem([], NEXT_DAY, '5'), '0 of 5 evenings in a row: 2027-01-10 has no run');
});

test('one that was started by hand breaks the row', () => {
  for (const began of ['2027-01-08T21:14:59.000Z', '2027-01-08T21:26:00.000Z', '2027-01-09T21:15:00.000Z', 'nonsense']) {
    if (began === 'nonsense') assert.throws(() => inARow(but(2, { began }), NEXT_DAY)); else assert.deepEqual(inARow(but(2, { began }), NEXT_DAY), { n: 2, why: '2027-01-08 was not started by the clock' }, began);
  }
  assert.equal(inARow(but(2, { began: '2027-01-08T21:25:59.000Z' }), NEXT_DAY).n, 6);
});

test('one that hung and ended late, or the next morning, breaks the row', () => {
  for (const ended of ['2027-01-08T22:16:00.000Z', '2027-01-09T08:30:00.000Z', '2027-01-09T21:40:00.000Z', null, undefined]) assert.deepEqual(inARow(but(2, { ended }), NEXT_DAY), { n: 2, why: '2027-01-08 did not end by 22:15 UK' }, ended);
  assert.equal(inARow(but(2, { ended: '2027-01-08T22:15:00.000Z' }), NEXT_DAY).n, 6);
});

test("tonight's run counts once it has ended, waits until 22:15 UK, and is missed after that", () => {
  const before = winter.slice(1), at = time => Date.parse(`2027-01-10T${time}Z`);
  assert.equal(inARow(before, at('21:10:00')).n, 5);
  assert.equal(inARow([{ ...winter[0], status: 'running' }, ...before], at('22:14:00')).n, 5);
  assert.equal(inARow(winter, at('21:40:00')).n, 6);
  assert.deepEqual(inARow([{ ...winter[0], status: 'failed' }, ...before], at('21:40:00')), { n: 0, why: '2027-01-10 ended failed' });
  assert.deepEqual(inARow(before, at('22:15:00')), { n: 0, why: '2027-01-10 has no run' });
});

test('the clock is London\'s, over the night it changes', () => {
  // 28 March 2027: 21:15 UK is 21:15 UTC on the 27th and 20:15 UTC on the 28th.
  const over = [['2027-03-29', '20:15'], ['2027-03-28', '20:15'], ['2027-03-27', '21:15']].map(([date, t]) => ({ date, began: `${date}T${t}:05.000Z`, ended: `${date}T${t.replace(':15', ':59')}:05.000Z`, status: 'complete' }));
  assert.equal(inARow(over, Date.parse('2027-03-30T08:00:00Z')).n, 3);
});

test('without the number of the gate nothing passes', () => { for (const wanted of [undefined, '', '0', 'five']) assert.match(rowProblem(winter, NEXT_DAY, wanted), /not set/); });

const ran = (phase, conclusion, over = {}) => ({ display_title: `gate, phase ${phase}`, event: 'workflow_dispatch', head_branch: 'main', status: 'completed', conclusion, created_at: '2027-02-01T00:00:00Z', ...over });

test('a phase is green by its newest finished gate on main, and by no other run', () => {
  assert.deepEqual(notGreen(['5', '6'], [ran(6, 'success'), ran(5, 'success'), ran(5, 'failure')]), []);
  assert.deepEqual(notGreen(['5'], [ran(5, 'failure'), ran(5, 'success')]), ['phase 5: its last gate ended in failure']);
  assert.deepEqual(notGreen(['5'], [ran(5, 'cancelled')]), ['phase 5: its last gate ended in cancelled']);
  for (const other of [ran(50, 'success'), ran(5, 'success', { head_branch: 'x' }), ran(5, 'success', { event: 'push' }), ran(5, null, { status: 'in_progress' }), ran(5, 'success', { display_title: 'gate' })]) assert.deepEqual(notGreen(['5'], [other]), ['phase 5: its gate has not been run on main']);
});

test('every page is read, and the newest comes first', async () => {
  const asked = [], old = Array.from({ length: 100 }, () => ran(1, 'failure')), newest = ran(5, 'success', { created_at: '2027-03-01T00:00:00Z' });
  const all = await finishedRuns(async what => { asked.push(/page=(\d+)$/.exec(what)[1]); return { workflow_runs: asked.length === 1 ? old : [newest] }; });
  assert.deepEqual([asked, all.length, all[0]], [['1', '2'], 101, newest]);
});
