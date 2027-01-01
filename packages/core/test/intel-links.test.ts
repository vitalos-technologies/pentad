// The written links between names of the pool, from which only inferred things may be said (docs/36-intelligence.md section 3).
import test from 'node:test';
import assert from 'node:assert/strict';
import entities from '../../../config/entities.json' with { type: 'json' };
import file from '../../../config/intel-links.json' with { type: 'json' };

test('every link joins two names of the pool, as supplier or competitor', () => {
  const known = new Set(entities.names.map(n => n.symbol));
  for (const { a, how, b } of file.links) {
    assert.ok(known.has(a) && known.has(b) && a !== b, `${a} ${b}`);
    assert.ok(how === 'supplier' || how === 'competitor', how);
  }
});

test('no pair is there twice, in either order, and no name has more than four', () => {
  const pairs = file.links.map(({ a, b }) => [a, b].sort().join(' '));
  assert.deepEqual(pairs.filter((p, i) => pairs.indexOf(p) !== i), []);
  const count = new Map<string, number>();
  for (const s of file.links.flatMap(l => [l.a, l.b])) count.set(s, (count.get(s) ?? 0) + 1);
  assert.deepEqual([...count].filter(([, n]) => n > 4), []);
});
