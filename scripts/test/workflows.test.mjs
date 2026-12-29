// ADR-013: anyone can read this repository and open a pull request against it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOBS } from '../lanes.mjs';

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
const job = (file, name) => { const t = flow(file), i = t.indexOf(`\n  ${name}:\n`); return t.slice(i, (t.slice(i + 1).search(/\n {2}\S/) + 1 || t.length) + i); };
test('a deploy waits for the result, runs on main only, and preview goes first', () => {
  const deploy = job('ci.yml', 'deploy'), build = job('ci.yml', 'build');
  assert.match(build, /needs: \[lanes, gate-result\]/);
  assert.match(deploy, /needs: \[lanes, gate-result, build\]\n\s+if: \$\{\{ !cancelled\(\) && needs\.build\.result == 'success' \}\}/);
  assert.doesNotMatch(build, /secrets\.|environment:/);
  assert.doesNotMatch(deploy, /run build/);
  assert.match(build, /if: \$\{\{ !cancelled\(\) && needs\.gate-result\.result == 'success' && github\.ref == 'refs\/heads\/main' && \(github\.event_name == 'workflow_dispatch' \|\| github\.event_name == 'push' && needs\.lanes\.outputs\.deploy == 'true'\) \}\}/);
  assert.match(deploy, /if: inputs\.deploy != 'preview'\n\s+run: scripts\/cloudflare\/deploy\.sh production/);
  assert.ok(deploy.indexOf('deploy.sh preview') < deploy.indexOf('deploy.sh production'));
});
test('the result waits for every job and always runs', () => {
  assert.match(job('ci.yml', 'gate-result'), new RegExp(`needs: \\[lanes, ${JOBS.join(', ')}\\]\\n\\s+if: always\\(\\)\\n`));
  for (const j of JOBS.slice(1)) assert.match(job('ci.yml', j), new RegExp(`if: contains\\(fromJSON\\(needs\\.lanes\\.outputs\\.jobs \\|\\| '\\[\\]'\\), '${j}'\\)`));
});
test('every job that reads a key is in the environment only the default branch may use', () => {
  for (const [f, text] of flows) for (const [, name] of code(text).slice(code(text).indexOf('\njobs:')).matchAll(/\n {2}([\w-]+):\n/g)) {
    const body = job(f, name);
    if (/secrets\.(?!CLAUDE_CODE_OAUTH_TOKEN)/.test(body)) assert.match(body, /\n {4}environment: pentad\n/, `${f} ${name}`);
  }
});
test('Access is checked before the migrations, and they run before the code', () => {
  const text = fs.readFileSync(path.join(dir, '../../scripts/cloudflare/deploy.sh'), 'utf8').replace(/^#.*$/gm, '');
  const at = ['prepare_deploy.mjs', 'migrations apply', 'wrangler deploy ', 'gate_access', 'gate_health'].map(s => text.indexOf(s));
  assert.ok(at.every((n, k) => n > 0 && (k === 0 || n > at[k - 1])));
});
test('provisioning is only ever started by hand', () => assert.match(flow('provision.yml'), /^on:\n {2}workflow_dispatch:\n(?: {4}.*\n)+permissions/m));
