// Runs the browser tests: the app is built once, and then three processes share the tests, each with a Worker and a browser of its own. Three is what the four
// cores of a GitHub machine have room for: the same tests took 240 s with two, 185 s with three and 204 s with four. `HALF=1/4` is a part of all of them, as in
// browser-kit.mjs, and the three take that part from one pile: each the next test that nobody has, so that none waits while another still has the long ones.
// The pile is a folder. What is due stands there, a test can be taken only once (the file system sees to that), and one that has passed is put down as done.
// This file needs nothing but Node: scripts/test/browser_pile.test.mjs tries the pile with processes of its own.
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILES = ['test/app.browser.mjs', 'test/new-screens.browser.mjs'];
const BESIDE = 3;

/** True for the one process that asks first. */
const first = (pile, what) => {
  try { writeFileSync(path.join(pile, what), String(process.pid), { flag: 'wx' }); return true; } catch (error) { if (error.code === 'EEXIST') return false; throw error; }
};
/** For a test file: gives what to call in place of Node's `test`. One test of Node's stands for this process and holds those it takes. `each` runs before every one. */
export function fromPile(pile, file, nodeTest, each = async () => undefined) {
  const due = [];
  return (name, does) => {
    first(pile, `${file} ${due.length} due`);
    due.push([name, does]);
    if (due.length === 1) nodeTest(`${file}, what this process took`, async t => {
      for (const [n, [own, run]] of due.entries()) if (first(pile, `${file} ${n} taken`)) await t.test(own, async one => { await each(); await run(one); if (!first(pile, `${file} ${n} done`)) throw new Error('it ran twice'); });
    });
  };
}
/** The tests that were due and have not passed. */
export const missing = pile => { const there = new Set(readdirSync(pile)); return [...there].filter(f => f.endsWith(' due')).map(f => f.slice(0, -4)).filter(f => !there.has(`${f} done`)).sort(); };

/** Runs these files in so many processes. True only when every process ended well and every test passed. What each said comes whole, one after the other. */
export async function together(files, { beside, cwd, env = process.env, say = text => process.stdout.write(text) }) {
  const pile = mkdtempSync(path.join(os.tmpdir(), 'pile-'));
  try {
    const ended = await Promise.all(Array.from({ length: beside }, () => new Promise(done => {
      const began = Date.now(), tests = spawn(process.execPath, ['--test', '--test-concurrency=1', ...files], { cwd, env: { ...env, PILE: pile }, stdio: ['ignore', 'pipe', 'inherit'] }), said = [];
      tests.stdout.on('data', d => said.push(d));
      tests.on('close', code => { say(Buffer.concat(said)); done({ well: code === 0, seconds: Math.round((Date.now() - began) / 1000) }); });
    })));
    const due = readdirSync(pile).filter(f => f.endsWith(' due')).length, left = missing(pile);
    say(`${due} tests, ${left.length} of them not passed; the processes took ${ended.map(e => e.seconds).join(', ')} s\n`);
    for (const f of left) say(`not passed: ${f}\n`);
    return due > 0 && left.length === 0 && ended.every(e => e.well);
  } finally { rmSync(pile, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cwd = path.join(import.meta.dirname, '..');
  execFileSync('pnpm', ['run', 'build'], { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
  process.exitCode = await together(FILES, { beside: BESIDE, cwd, env: { ...process.env, BUILT: 'true' } }) ? 0 : 1;
}
