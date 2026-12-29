// ADR-013: anyone can read this repository and open a pull request against it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../.github/workflows');
const flows = fs.readdirSync(dir).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
const code = text => text.split('\n').filter(l => !l.trim().startsWith('#')).join('\n');

for (const [f, text] of flows) test(`${f}: pinned, read-only, on GitHub's runners, never pull_request_target`, () => {
  assert.doesNotMatch(code(text), /pull_request_target|self-hosted|secrets: inherit/);
  for (const [, ref] of code(text).matchAll(/uses:\s*(\S+)/g)) assert.match(ref, /^(\.\/|[\w.-]+\/[\w./-]+@[0-9a-f]{40}$)/, ref);
  const blocks = [...code(text).matchAll(/^( *)permissions:(.*)\n((?:\1 +\S.*\n)*)/gm)];
  assert.ok(blocks.some(([, indent]) => indent === ''), 'no permissions at the top');
  for (const [, , inline, scopes] of blocks) {
    assert.equal(inline.trim(), '');
    for (const scope of scopes.trim().split('\n')) assert.match(scope.trim(), /^[\w-]+: read$/);
  }
});
const flow = name => code(flows.find(([f]) => f === name)[1]);
test('a deploy waits for every check and never runs for a fork', () => {
  const deploy = flow('ci.yml').slice(flow('ci.yml').indexOf('\n  deploy:'));
  assert.match(deploy, /needs: \[pack, lint, worker, web, time\]/);
  assert.match(deploy, /if: github\.ref == 'refs\/heads\/main' \|\| /);
  assert.match(deploy, /head\.repo\.full_name == github\.repository/);
});
test('Access is checked before the migrations, and they run before the code', () => {
  const at = ['prepare_deploy.mjs', 'migrations apply', 'wrangler deploy', 'gate:access', 'gate:health'].map(s => flow('deploy.yml').indexOf(s));
  assert.ok(at.every((n, k) => n > 0 && (k === 0 || n > at[k - 1])));
});
test('provisioning is only ever started by hand', () => assert.match(flow('provision.yml'), /^on:\n {2}workflow_dispatch:\n(?: {4}.*\n)+permissions/m));
