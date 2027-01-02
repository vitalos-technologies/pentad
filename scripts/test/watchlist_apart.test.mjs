// What is starred beyond the first five of the watchlist is for the screens (APP-107, ENG-010). No code that researches, decides, checks or trades
// reaches it, by any way round.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../services/worker/src');
const importsOf = file => [...fs.readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*(['"`])(\.[^'"`]+\.ts)\1/g)].map(m => path.join(path.dirname(file), m[2])).filter(f => fs.existsSync(f));

test('ENG-010: nothing that the evening runs reads the names that are only followed', () => {
  const from = ['run', 'pipeline', 'agents', 'broker'].flatMap(d => fs.readdirSync(path.join(src, d), { recursive: true }).filter(f => f.endsWith('.ts')).map(f => path.join(src, d, f)));
  const seen = new Map(from.map(f => [f, null])), queue = [...from];
  // The nightly check that every screen's money agrees works out the screens' own figures, after the evening has ended.
  seen.set(path.join(src, 'ops/money-agrees.ts'), null);
  while (queue.length) { const f = queue.shift(); for (const to of importsOf(f)) if (!seen.has(to)) { seen.set(to, f); queue.push(to); } }
  const list = path.join(src, 'storage/watchlist.ts'), way = [];
  for (let f = seen.has(list) ? list : null; f; f = seen.get(f)) way.unshift(path.relative(src, f));
  assert.deepEqual(way, []);
  assert.ok(seen.size > 60, 'the check follows the imports');
  const readers = fs.readdirSync(src, { recursive: true }).filter(f => f.endsWith('.ts') && /followed_names/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  assert.deepEqual(readers.sort(), ['routes/now.ts', 'storage/watchlist.ts']);
});
