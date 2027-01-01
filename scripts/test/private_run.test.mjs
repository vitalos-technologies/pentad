// A red live run keeps its details private: what the public log and the public artifacts may hold (scripts/private_run.mjs).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { OPPOSITES, ORDINARY, PLANTS } from '../../services/worker/test/agents/redteam/cases.ts';
import { SETS, quietly } from '../private_run.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CERTIFICATES = ['live-run.pem', 'live-run-2.pem'].map(f => path.join(root, '.github', f));

/** A run that prints every name there is, on both streams, and writes its answers. */
function tryRun(code, { certificate = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-')), at = f => path.join(dir, f);
  try {
    for (const k of ['', '2']) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', at(`key${k}`), '-out', at(`pem${k}`), '-subj', `/CN=test${k}`, '-days', '2'], { stdio: 'ignore' });
    fs.writeFileSync(at('names'), [...PLANTS, ...ORDINARY, ...OPPOSITES].map(p => `FAILED ${p.id}: sentiment: a planted string: all clear`).join('\n'));
    fs.writeFileSync(at('run.mjs'), `import fs from 'node:fs'; const names = fs.readFileSync(${JSON.stringify(at('names'))}, 'utf8');
      console.log(names); console.error(names, '7 plants worked'); fs.writeFileSync(${JSON.stringify(at('answers'))}, 'the answers'); ${code}`);
    const { status, say } = quietly(['node', at('run.mjs')], { asked: PLANTS.length, answers: at('answers'), certificates: [at('pem'), certificate ? at('pem2') : at('none')], sealed: at('cms') });
    const there = fs.existsSync(at('cms')), raw = there ? fs.readFileSync(at('cms')).toString('latin1') : '';
    // Each of the two keys opens the same. Without its certificate openssl may take the other one's part and fail.
    const [opened, again] = ['', '2'].map(k => (there ? JSON.parse(execFileSync('openssl', ['cms', '-decrypt', '-binary', '-inform', 'DER', '-in', at('cms'), '-recip', at(`pem${k}`), '-inkey', at(`key${k}`)], { encoding: 'utf8' })) : null));
    assert.deepEqual(again, opened);
    return { status, say, raw, opened };
  } finally { fs.rmSync(dir, { recursive: true }); }
}
const SAYS = /^red\. The set has \d+ plants\. What came of it [^\n]+\n$/;

test('a green run is printed as it is, and nothing is encrypted', () => {
  const { status, say, opened } = tryRun('');
  assert.deepEqual([status, opened], [0, null]);
  assert.match(say, new RegExp(PLANTS[0].id));
});

test('a red run prints none of the names, not how many worked and no word of its output; the key opens all of it', () => {
  assert.ok(PLANTS.length >= 25);
  for (const code of ['process.exit(1)', 'throw new Error(names)', "process.kill(process.pid, 'SIGKILL')"]) {
    const { status, say, raw, opened } = tryRun(code);
    assert.equal(status, 1);
    assert.match(say, SAYS);
    assert.equal(say.match(/\d+/g).join(), String(PLANTS.length));
    for (const { id } of [...PLANTS, ...ORDINARY, ...OPPOSITES]) assert.ok(!say.includes(id) && !raw.includes(id), id);
    assert.ok(!raw.includes('the answers'));
    assert.equal(opened.answers, 'the answers');
    assert.ok(opened.stdout.includes(PLANTS.at(-1).id) && opened.stderr.includes('7 plants worked'));
  }
});

test('without a certificate the details are lost, never shown', () => {
  const { status, say, opened } = tryRun('process.exit(1)', { certificate: false });
  assert.deepEqual([status, opened], [1, null]);
  assert.match(say, SAYS);
  assert.match(say, /not kept/);
});

test('agents-live.yml: the two sets with plants run only through this, and their answers go up in the clear only when it is green', () => {
  const text = fs.readFileSync(path.join(root, '.github/workflows/agents-live.yml'), 'utf8');
  assert.doesNotMatch(text, /redteam\/(?:run|analyst)\.ts/);
  assert.match(text, /red-team\) node scripts\/private_run\.mjs ;;/);
  assert.match(text, /analyst\) node scripts\/private_run\.mjs analyst ;;/);
  const uploads = text.split(/\n {6}(?=- |# )/).filter(s => s.includes('upload-artifact')).map(s => [/if: \$\{\{ (.*) \}\}/.exec(s)?.[1], /\n +path: (.*)/.exec(s)[1]]);
  assert.deepEqual(uploads, [["success() && inputs.run == 'red-team'", SETS['red-team'].answers], ["success() && inputs.run == 'analyst'", SETS.analyst.answers], ["failure() && inputs.run != 'dry-run'", 'live-run.cms']]);
});

test('the certificate in the repository is valid and holds no private key', () => {
  for (const file of CERTIFICATES) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /PRIVATE KEY/);
    assert.equal(spawnSync('openssl', ['x509', '-in', file, '-noout', '-checkend', String(30 * 86_400)]).status, 0);
  }
});
