// Runs the browser tests: the app is built once, and then three processes share the tests, each with a Worker and a browser of its own. Three is what the four
// cores of a GitHub machine have room for: the same tests took 240 s with two, 185 s with three and 204 s with four. `HALF=1/4` is a part of all of them, as in
// browser-kit.mjs, and the three take that part from one pile: each the next test that nobody has, so that none waits while another still has the long ones.
// The pile is a folder. What is due stands there, a test can be taken only once (the file system sees to that), and one that has passed is put down as done.
// This file needs nothing but Node: scripts/test/browser_pile.test.mjs tries the pile with processes of its own.
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILES = ['test/app.browser.mjs', 'test/new-screens.browser.mjs'];
const BESIDE = 3;

/** True for the one process that asks first. */
const first = (pile, what, text = '') => {
  try { writeFileSync(path.join(pile, what), text, { flag: 'wx' }); return true; } catch (error) { if (error.code === 'EEXIST') return false; throw error; }
};
/** For a test file: gives what to call in place of Node's `test`. One test of Node's stands for this process and holds those it takes. `each` runs before every one. */
export function fromPile(pile, file, nodeTest, each = async () => undefined) {
  const due = [], known = new Map();
  return (name, does) => {
    // Known by its name and not by its place, so that two processes that see them in another order still mean the same one. Two of one name are told apart.
    const nth = (known.get(name) ?? 0) + 1, key = `${file} ${createHash('sha256').update(name).digest('hex')} ${nth}`;
    known.set(name, nth);
    first(pile, `${key} due`, name);
    due.push([key, name, does]);
    if (due.length === 1) nodeTest(`${file}, what this process took`, async t => {
      for (const [own, called, run] of due) if (first(pile, `${own} taken`)) await t.test(called, async one => { await each(); await run(one); if (!first(pile, `${own} done`)) throw new Error('it ran twice'); });
    });
  };
}
/** What was due, and the names of those that have not passed. A file that brought no test at all is named too: nobody can say what it would have tried. */
function counted(pile, files) {
  const there = new Set(readdirSync(pile)), due = [...there].filter(f => f.endsWith(' due'));
  const left = due.filter(f => !there.has(f.replace(/due$/, 'done'))).map(f => `${f.split(' ')[0]}: ${readFileSync(path.join(pile, f), 'utf8')}`);
  const empty = files.map(f => path.basename(f)).filter(f => !due.some(d => d.startsWith(`${f} `))).map(f => `${f}: it brought no test`);
  return { due: due.length, left: [...left, ...empty].sort() };
}

/** Runs these files in so many processes. True only when every process ended well and every test passed. What each said comes whole, one after the other. */
export async function together(files, { beside, cwd, env = process.env, say = text => process.stdout.write(text) }) {
  const pile = mkdtempSync(path.join(os.tmpdir(), 'pile-'));
  try {
    const ended = await Promise.all(Array.from({ length: beside }, () => new Promise(done => {
      const began = Date.now(), tests = spawn(process.execPath, ['--test', '--test-concurrency=1', ...files], { cwd, env: { ...env, PILE: pile }, stdio: ['ignore', 'pipe', 'inherit'] }), said = [];
      tests.stdout.on('data', d => said.push(d));
      tests.on('close', code => { say(Buffer.concat(said)); done({ well: code === 0, seconds: Math.round((Date.now() - began) / 1000) }); });
    })));
    const { due, left } = counted(pile, files);
    say(`${due} tests, ${left.length} of them not passed; the processes took ${ended.map(e => e.seconds).join(', ')} s\n`);
    for (const f of left) say(`not passed: ${f}\n`);
    return left.length === 0 && ended.every(e => e.well);
  } finally { rmSync(pile, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cwd = path.join(import.meta.dirname, '..');
  execFileSync('pnpm', ['run', 'build'], { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
  process.exitCode = await together(FILES, { beside: BESIDE, cwd, env: { ...process.env, BUILT: 'true' } }) ? 0 : 1;
}
