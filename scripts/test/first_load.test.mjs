// APP-011: the measure itself. The app's own size is checked in its browser test and by gate:bundle.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { firstLoad } from '../first_load.mjs';

const built = (t, files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'first-load-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.mkdirSync(path.join(dir, 'assets'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
};
const PAGE = '<script type="module" crossorigin src="/assets/a.js"></script><link rel="modulepreload" href="/assets/b.js"><link rel="stylesheet" href="/assets/a.css">';
const run = (dir, env = {}) => spawnSync(process.execPath, ['scripts/first_load.mjs', dir], { encoding: 'utf8', env: { ...process.env, ...env } });

test('counts what the page names and what that imports at once, each file once, and not what a tap brings', t => {
  const dir = built(t, { 'index.html': PAGE, 'assets/a.js': 'import{x}from"./c.js";import"./b.js";const y=()=>import("./later.js")', 'assets/b.js': 'import"./c.js"', 'assets/c.js': 'export const x=1', 'assets/later.js': 'big', 'assets/a.css': 'a{}' });
  assert.deepEqual(firstLoad(dir).files.sort(), ['/assets/a.js', '/assets/b.js', '/assets/c.js']);
  assert.equal(run(dir).status, 0);
});
test('the heaviest screen counts with what it imports, and can be what breaks the limit', t => {
  const big = randomBytes(2000).toString('base64');
  const dir = built(t, { 'index.html': '<script type="module" src="/assets/a.js"></script>', 'assets/a.js': 'const x=()=>import("./small.js"),y=()=>import(`./screen.js`)', 'assets/small.js': '1', 'assets/screen.js': 'import{a}from"./a.js";import"./part.js"', 'assets/part.js': `"${big}"` });
  const { files, bytes, most } = firstLoad(dir);
  assert.deepEqual([files, most.name], [['/assets/a.js'], '/assets/screen.js']);
  assert.ok(most.bytes > bytes + 1500);
  assert.equal(run(dir, { GATE_JS_GZIP_MAX_KB: '1' }).status, 1);
  assert.equal(run(dir, { GATE_JS_GZIP_MAX_KB: '10' }).status, 0);
});
test('over the limit fails, and so does a page without a script', t => {
  const big = randomBytes(2000).toString('base64');
  const dir = built(t, { 'index.html': PAGE, 'assets/a.js': `"${big}"`, 'assets/b.js': '' });
  assert.equal(run(dir, { GATE_JS_GZIP_MAX_KB: '1' }).status, 1);
  assert.equal(run(dir, { GATE_JS_GZIP_MAX_KB: '10' }).status, 0);
  assert.equal(run(built(t, { 'index.html': '<p>' })).status, 1);
});
