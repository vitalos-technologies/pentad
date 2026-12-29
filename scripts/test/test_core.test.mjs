import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../test_core.mjs');
const run = files => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-'));
  try {
    for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // or the inner run reports to this one and not by its exit code
    return spawnSync(process.execPath, [script, dir], { encoding: 'utf8', env }).status;
  } finally { fs.rmSync(dir, { recursive: true }); }
};
const PASS = "import test from 'node:test'; import { a } from '../../src/a.ts'; test('t', () => { a(); });";
const FAIL = "import test from 'node:test'; test('t', () => { throw new Error('no'); });";
test('no tests found is a failure', () => assert.equal(run({ 'src/a.ts': 'export const a = () => 1;\n' }), 1));
test('a test in a folder below is run', () => {
  assert.equal(run({ 'src/a.ts': 'export const a = () => 1;\n', 'test/deep/a.test.ts': PASS }), 0);
  assert.equal(run({ 'src/a.ts': 'export const a = () => 1;\n', 'test/deep/a.test.ts': PASS, 'src/deep/b.test.ts': FAIL }), 1);
});
test('one time zone that fails is enough, whichever it is, and so is too little coverage', () => {
  const only = tz => `import test from 'node:test'; import { a } from '../src/a.ts'; test('t', () => { a(); if (process.env.TZ === '${tz}') throw new Error('no'); });`;
  const good = 'export const a = () => 1;\n';
  for (const tz of ['Europe/London', 'America/Los_Angeles', 'Pacific/Auckland']) assert.equal(run({ 'src/a.ts': good, 'test/a.test.ts': only(tz) }), 1, tz);
  assert.equal(run({ 'src/a.ts': good, 'test/a.test.ts': only('nowhere') }), 0);
  assert.equal(run({ 'src/a.ts': `${good}export const b = (x: number) => {\n${'  x += 1;\n'.repeat(40)}  return x;\n};\n`, 'test/a.test.ts': only('nowhere') }), 1);
});
