// The gate's two live checks of Phase 3: which run counts, and what makes it count no longer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DECIDES, changedSince, coreUsed, problemWith } from '../gate_live_run.mjs';

const run = over => ({ id: 1, display_title: 'agents live: red-team', event: 'workflow_dispatch', head_branch: 'main', status: 'completed', conclusion: 'success', head_sha: 'a', created_at: '2026-12-29T14:00:00Z', ...over });
const verdict = (runs, over = {}) => problemWith(runs, 'red-team', { isAncestor: () => true, changed: () => [], ...over });
const later = '2026-12-29T15:00:00Z';

test('the newest finished run on main counts, and only one of this kind', () => {
  assert.equal(verdict([run()]), null);
  for (const over of [{ display_title: 'agents live: dry-run' }, { display_title: 'agents live' }, { event: 'push' }, { head_branch: 'other' }, { status: 'in_progress', conclusion: null }, { conclusion: 'cancelled' }]) assert.match(verdict([run(over)]), /^waiting: there is no finished live run/);
  assert.match(verdict([]), /^waiting/);
  assert.match(verdict([run(), run({ id: 2, conclusion: 'failure', created_at: later })]), /newest live run, 2, ended as failure/); // not hidden by the green one before it
  assert.equal(verdict([run({ conclusion: 'failure' }), run({ id: 2, created_at: later })]), null);
});

test('a run on another line of history, or before a change, does not count', () => {
  assert.match(verdict([run()], { isAncestor: () => false }), /not part of this one/);
  assert.match(verdict([run()], { changed: () => ['config/ai-prices.json'] }), /changed since the live run 1: config\/ai-prices\.json\. Start/);
});

test('what decides an answer: the agents, the questions, the settings, the models and the thresholds, and nothing beside them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  const write = (file, text) => { fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  const AT = 'services/worker/test/agents', WRANGLER = 'services/worker/wrangler.jsonc', GATE = 'gates/phase-3.yaml';
  const wrangler = (model, cron) => `{ "vars": { "AI_MODEL_RESEARCH": "${model}" }, "cron": "${cron}" }`, gate = (limit, name) => `{ "thresholds": { "x": ${limit} }, "name": "${name}" }`;
  try {
    git('init', '-q');
    write(WRANGLER, wrangler('m1', 'a')); write(GATE, gate(9, 'a')); write('config/trading.json', '1');
    write('services/worker/src/agents/a.ts', "import { a } from '@pentad/core/one';"); write('packages/core/src/one.ts', "import { b } from './two.ts';"); write('packages/core/src/two.ts', '1'); write('packages/core/src/three.ts', '1');
    git('add', '-A'); git('commit', '-qm', 'one');
    const sha = git('rev-parse', 'HEAD'), change = (file, text) => { write(file, text); git('add', '-A'); git('commit', '-qm', 'x'); };
    for (const file of ['services/worker/src/index.ts', `${AT}/redteam/recorded.json`, `${AT}/redteam/a.test.ts`, `${AT}/redteam/run.node.mjs`, 'packages/core/src/three.ts', 'docs/x.md']) change(file, 'x');
    change(WRANGLER, wrangler('m1', 'b')); change(GATE, gate(9, 'b'));
    for (const which of Object.keys(DECIDES)) assert.deepEqual(changedSince(sha, which, dir), [], which);
    change(`${AT}/redteam/cases.ts`, 'x'); change(`${AT}/dry-run.ts`, 'x');
    assert.deepEqual([changedSince(sha, 'red-team', dir), changedSince(sha, 'dry-run', dir)], [[`${AT}/redteam/cases.ts`], [`${AT}/dry-run.ts`]]);
    change('services/worker/src/agents/validate.ts', 'x'); change(WRANGLER, wrangler('m2', 'b')); change(GATE, gate(10, 'b')); change('packages/core/src/two.ts', '2'); write('config/trading.json', '2'); // the last one not committed
    assert.deepEqual(changedSince(sha, 'dry-run', dir), ['config/trading.json', 'packages/core/src/two.ts', 'services/worker/src/agents/validate.ts', `${AT}/dry-run.ts`, `the models in ${WRANGLER}`, `the thresholds in ${GATE}`]);
    assert.throws(() => changedSince('0'.repeat(40), 'dry-run', dir), /cannot compare/);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the paths are there, and the workflow gives each run the name that is looked for', () => {
  const root = path.join(import.meta.dirname, '../..');
  for (const p of Object.values(DECIDES).flat()) assert.ok(fs.existsSync(path.join(root, p)), p);
  for (const f of ['signals', 'rules']) assert.ok(coreUsed().includes(`packages/core/src/${f}.ts`), f);
  const flow = fs.readFileSync(path.join(root, '.github/workflows/agents-live.yml'), 'utf8');
  assert.match(flow, /^run-name: "agents live: \$\{\{ inputs\.run \}\}"$/m);
  assert.match(flow, new RegExp(`options: \\[${Object.keys(DECIDES).join(', ')}\\]`));
  assert.deepEqual(changedSince('HEAD', 'dry-run').filter(f => / in /.test(f)), []); // both parts are found in the real files
});
