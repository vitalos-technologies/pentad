import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { gapOf, NO_KEY, NO_LIST, NOT_IN_FULL, rankOf, sortGaps, unheardGap } from '@pentad/shared/run-gaps';

test('what waits for the Owner stands by itself, and of the others the worst comes first and the rest keep their order', () => {
  const unheard = unheardGap('Today, 18:43'), noPrice = 'There is no price for NOVA.';
  expect(sortGaps([gapOf('prices 1'), gapOf('news'), noPrice, gapOf('research'), NO_KEY, gapOf('manager'), gapOf('loss_check'), gapOf('positions'), unheard, gapOf('run'), NO_LIST, NOT_IN_FULL])).toEqual({
    asks: [NO_KEY, unheard],
    others: [gapOf('run'), NO_LIST, gapOf('positions'), NOT_IN_FULL, gapOf('loss_check'), gapOf('manager'), gapOf('research'), gapOf('prices 1'), gapOf('news'), noPrice],
  });
});
test('a step that no one thought of still says something, and stands with the rest', () => { expect([gapOf('a new step'), rankOf(gapOf('a new step'))]).toEqual(['A step of the run did not finish.', 5]); });
test('the Worker writes no sentence of its own for what was missing, so each has its rank', () => {
  const source = readFileSync(path.join(import.meta.dirname, '../../../services/worker/src/routes/run.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/ .*$/gm, '');
  const gaps = source.slice(source.indexOf('const bad ='), source.indexOf('return answer({'));
  expect([...gaps.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map(m => m[1] ?? m[2]!).filter(t => t.trimEnd().endsWith('.'))).toEqual(['There is ${j.note}.']);
});
