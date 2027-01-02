// One accuracy for every screen (APP-243, SCR-011): what Scorecard says of a check, Performance breakdown says too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rightPct } from '../src/right-pct.ts';
import { hitRate } from '../src/grading.ts';

test('how often it was right: whole percent, half up, the same as the hit rate of the grades', () => {
  assert.deepEqual([[24, 42], [1, 8], [0, 3], [3, 3], [0, 0]].map(([right, final]) => rightPct(right!, final!)), [57, 13, 0, 100, null]);
  const all = (n: number, state: 'right' | 'wrong') => Array.from({ length: n }, () => ({ state, final: true }));
  for (let final = 1; final <= 60; final++) for (let right = 0; right <= final; right++) assert.equal(`${rightPct(right, final)}%`, hitRate([...all(right, 'right'), ...all(final - right, 'wrong')], 1).text);
});
