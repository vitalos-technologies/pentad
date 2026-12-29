import assert from 'node:assert/strict';
import test from 'node:test';
import { byHandProblem, weeklyProblem } from '../gate_restore.mjs';

const NOW = Date.parse('2027-01-11T09:00:00Z'), at = days => new Date(NOW - days * 86_400_000).toISOString();

test('the weekly check: good, and not older than eight days', () => {
  assert.equal(weeklyProblem({ at: at(8), ok: true }, NOW), null);
  assert.match(weeklyProblem({ at: at(8.1), ok: true }, NOW), /older than eight days/);
  assert.match(weeklyProblem({ at: 'nonsense', ok: true }, NOW), /older/);
  for (const ok of [false, undefined, 'true']) assert.match(weeklyProblem({ at: at(0), ok }, NOW), /failed/);
  assert.match(weeklyProblem(null, NOW), /has not checked an export yet/);
  assert.match(weeklyProblem(undefined, NOW), /does not tell/);
});

test('the restore by hand: a dated line with a commit that exists, and a plan or a "not yet" is none', async () => {
  const says = line => byHandProblem(`# x\n${line}\n`, sha => sha === 'abc1234', '2027-01-11');
  assert.equal(await says('evidence: phase-8-restore-by-hand 2027-01-10 abc1234 the counts agreed'), null);
  for (const line of ['', 'evidence: phase-8-drills 2027-01-10 abc1234', 'evidence: phase-8-restore-by-hand 2027-01-12 abc1234', 'evidence: phase-8-restore-by-hand 2027-01-10 fffffff', 'evidence: phase-8-restore-by-hand 2027-01-10 abc1234 not yet run', 'evidence: phase-8-restore-by-hand yes']) assert.match(await says(line), /^the restore by hand, part A/, line);
});
