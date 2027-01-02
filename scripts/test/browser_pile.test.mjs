// The browser tests' pile (apps/web/test/browser.mjs), tried with processes and test files of its own: every test runs once, and none gets lost without a red.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { together } from '../../apps/web/test/browser.mjs';

const PILE = pathToFileURL(path.join(import.meta.dirname, '../../apps/web/test/browser.mjs')).href;
/** Without this the processes would think that they belong to the test that starts them. */
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'NODE_TEST_CONTEXT'));
/** Two files of eight tests each. Every test writes down that it ran; `bad` is what test 3 of the first file does besides. */
async function ran(bad = '', beside = 3, order = 'all') {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'toy-')), log = path.join(cwd, 'log'), said = [];
  for (const f of ['a', 'b']) fs.writeFileSync(path.join(cwd, `${f}.mjs`), `import nodeTest, { after } from 'node:test'; import fs from 'node:fs'; import { fromPile } from ${JSON.stringify(PILE)};
    const note = what => fs.appendFileSync(${JSON.stringify(log)}, what + ' ' + process.pid + '\\n'), test = fromPile(process.env.PILE, '${f}.mjs', nodeTest, async () => note('each'));
    after(() => note('${f} closed'));
    const all = [0, 1, 2, 3, 4, 5, 6, 7]; for (const n of ${order}) test('${f}' + n, async () => { note('${f}' + n); await new Promise(d => setTimeout(d, n === 0 ? 400 : 30)); ${f === 'a' ? `if (n === 3) { ${bad} }` : ''} });`);
  try {
    const ok = await together(['a.mjs', 'b.mjs'], { beside, cwd, env, say: text => said.push(String(text)) });
    const lines = fs.readFileSync(log, 'utf8').trim().split('\n').map(l => l.split(' '));
    return { ok, text: said.join(''), tests: lines.map(([what]) => what).filter(w => /^[ab]\d$/.test(w)).sort(), by: new Map(lines.filter(([w]) => /^[ab]\d$/.test(w))), lines };
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}
const ALL = ['a', 'b'].flatMap(f => Array.from({ length: 8 }, (_, n) => `${f}${n}`));

test('every test runs once, whoever takes it, each with what comes before it, and a file closes after its last', async () => {
  for (const beside of [1, 3]) {
    const { ok, tests, text, lines } = await ran('', beside);
    assert.deepEqual([ok, tests], [true, ALL]);
    assert.equal(lines.filter(([w]) => w === 'each').length, 16);
    assert.match(text, /\n16 tests, 0 of them not passed; the processes took /);
    for (const pid of new Set(lines.map(l => l.at(-1)))) { const own = lines.filter(l => l.at(-1) === pid); assert.ok(own.slice(0, -1).every(l => l[1] !== 'closed'), 'closed before its last test'); }
  }
});
test('nobody waits while another has the long one: the others take the rest', async () => {
  const { by } = await ran();
  assert.ok(new Set(by.values()).size > 2);
  assert.ok([...by].filter(([, pid]) => pid === by.get('a0')).length < 5);
});
test('one that fails is red and named, and the others still run', async () => {
  const { ok, tests, text } = await ran("throw new Error('no')");
  assert.deepEqual([ok, tests], [false, ALL]);
  assert.match(text, /not ok \d+ - a3/); assert.match(text, /\n16 tests, 1 of them not passed;.*\nnot passed: a\.mjs: a3\n$/);
});
test('a process that dies with a test in its hands is red and the test is named, also when it ends as if all were well', async () => {
  for (const dies of ["process.kill(process.pid, 'SIGKILL')", 'process.exit(1)', 'process.exit(0)']) {
    const { ok, tests, text } = await ran(dies);
    assert.equal(ok, false, dies); assert.match(text, /\nnot passed: a\.mjs: a3\n/, dies);
    assert.deepEqual(tests, ALL, dies); // the rest is taken by those that live
  }
  assert.equal((await ran('process.exit(0)', 1)).ok, false); // and with nobody left
});
test('a test is known by its name: processes that see them in another order still run each once, and two of one name are two', async () => {
  const { ok, tests } = await ran('', 3, 'process.pid % 2 ? all : all.toReversed()');
  assert.deepEqual([ok, tests], [true, ALL]);
  const twice = await ran('', 3, '[...all, 7]');
  assert.deepEqual([twice.ok, twice.tests], [true, [...ALL, 'a7', 'b7'].sort()]);
});
test('a file that brings no test is no green, also beside one that does', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'none-')), said = [];
  fs.writeFileSync(path.join(cwd, 'none.mjs'), '');
  fs.writeFileSync(path.join(cwd, 'gone.mjs'), 'process.exit(0);');
  fs.writeFileSync(path.join(cwd, 'some.mjs'), `import nodeTest from 'node:test'; import { fromPile } from ${JSON.stringify(PILE)}; fromPile(process.env.PILE, 'some.mjs', nodeTest)('one', () => undefined);`);
  const go = files => together(files, { beside: 2, cwd, env, say: text => said.push(String(text)) });
  try {
    assert.equal(await go(['some.mjs']), true);
    for (const less of ['none.mjs', 'gone.mjs']) { assert.equal(await go(['some.mjs', less]), false, less); assert.equal(said.at(-1), `not passed: ${less}: it brought no test\n`); }
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
});
