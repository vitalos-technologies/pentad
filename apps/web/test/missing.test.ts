import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { ASKS, WORST } from '../src/missing.ts';

/** The texts in the Worker's own file, without its comments: what it really writes. */
const source = readFileSync(path.join(import.meta.dirname, '../../../services/worker/src/routes/run.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/ .*$/gm, '');
const written = [...source.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map(m => m[1] ?? m[2]!).filter(t => t.trimEnd().endsWith('.'));
const looksFor = (pattern: RegExp): RegExp[] => pattern.source.split('|').map(w => new RegExp(w, pattern.flags));

// Every word the screen looks for, and the sentence of the Worker it is there for. A sentence that asks something of the Owner is no answer to a word of the others.
test.each([...looksFor(ASKS).map(w => [w, true] as const), ...WORST.flatMap(looksFor).map(w => [w, false] as const)])('the Worker has one sentence with %s', (words, asks) => {
  const found = written.filter(t => words.test(t) && ASKS.test(t) === asks);
  expect(found, `Daily run no longer keeps this in sight: no sentence, or more than one, of services/worker/src/routes/run.ts has "${words.source}". Change apps/web/src/missing.ts with it.`).toHaveLength(1);
});
