// Runs the browser tests: the app is built once, and then two processes share the tests, each with a Worker and a browser of its own. One process
// leaves more than half of the machine idle. `HALF=1/3` is a part of all of them, as in browser-kit.mjs, and the two processes split that part again.
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILES = ['test/app.browser.mjs', 'test/new-screens.browser.mjs'];
const BESIDE = 2;
/** The parts one part is cut into. Of every test counted so, each is in exactly one (scripts/test/workflows.test.mjs). */
export const split = (part = '1/1') => { const [k, n] = part.split('/').map(Number); return Array.from({ length: BESIDE }, (_, b) => `${k + b * n}/${n * BESIDE}`); };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cwd = path.join(import.meta.dirname, '..');
  execFileSync('pnpm', ['run', 'build'], { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
  const ended = await Promise.all(split(process.env.HALF || undefined).map(HALF => new Promise(done => {
    const tests = spawn(process.execPath, ['--test', '--test-concurrency=1', ...FILES], { cwd, env: { ...process.env, HALF, BUILT: 'true' }, stdio: ['ignore', 'pipe', 'inherit'] }), said = [];
    tests.stdout.on('data', d => said.push(d));
    // Whole and one after the other, so that no line of one stands in the middle of the other's.
    tests.on('close', code => { process.stdout.write(Buffer.concat(said)); done(code === 0); });
  })));
  process.exitCode = ended.every(Boolean) ? 0 : 1;
}
