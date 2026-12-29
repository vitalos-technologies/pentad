import test from 'node:test';
import assert from 'node:assert/strict';
import { journalProblem } from '../gate_journal.mjs';

test('the journal passes only on a look from the last day that found manifests and no fault', () => {
  const now = Date.parse('2027-01-05T12:00:00Z'), good = { at: '2027-01-05T03:20:00.000Z', manifests: 3, rows: 900, faults: 0 };
  const why = over => journalProblem({ journal: over && { ...good, ...over } }, now);
  assert.equal(why({}), null);
  assert.equal(why({ at: '2027-01-04T10:00:00.000Z' }), null);
  for (const [over, says] of [[null, /not been looked at/], [{ faults: 1 }, /1 fault \(/], [{ faults: 2, manifests: 0 }, /2 faults/], [{ manifests: 0, rows: 0 }, /no manifest yet/], [{ at: '2027-01-04T09:59:00.000Z' }, /more than a day ago/], [{ at: 'x' }, /more than a day ago/]]) assert.match(why(over), says);
  for (const body of [null, {}]) assert.match(journalProblem(body, now), /not been looked at/);
});
