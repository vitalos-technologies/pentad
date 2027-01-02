// The gate's two live checks of Phase 3: which run counts, and what makes it count no longer.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENTRIES, changedSince, problemWith, reached } from '../gate_live_run.mjs';
import { COMMAND, SETS } from '../private_run.mjs';

const run = over => ({ id: 1, display_title: 'agents live: red-team', event: 'workflow_dispatch', head_branch: 'main', status: 'completed', conclusion: 'success', head_sha: 'a', created_at: '2026-12-29T14:00:00Z', ...over });
const verdict = (runs, over = {}) => problemWith(runs, 'red-team', { isAncestor: () => true, changed: () => [], ...over });
const later = '2026-12-29T15:00:00Z';

test('the newest run of this kind on main counts, whatever became of it', () => {
  assert.equal(verdict([run()]), null);
  for (const over of [{ display_title: 'agents live: dry-run' }, { display_title: 'agents live' }, { event: 'push' }, { head_branch: 'other' }]) assert.match(verdict([run(over)]), /^waiting: there is no live run yet/);
  assert.match(verdict([]), /^waiting/);
  // None of these is hidden by the green one before it, a red run that was started again included.
  for (const status of ['in_progress', 'queued', 'waiting', 'requested']) assert.equal(verdict([run(), run({ id: 2, status, conclusion: null, created_at: later })]), 'waiting: the live run 2 is not finished');
  for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped', 'neutral', 'action_required', null]) assert.match(verdict([run(), run({ id: 2, conclusion, created_at: later })]), new RegExp(`^the newest live run, 2, ended as ${conclusion}\\. Start`));
  assert.equal(verdict([run({ conclusion: 'failure' }), run({ id: 2, created_at: later })]), null);
});

test('a run on another line of history, or before a change, does not count', () => {
  assert.match(verdict([run()], { isAncestor: () => false }), /not part of this one/);
  assert.match(verdict([run()], { changed: () => ['config/ai-prices.json'] }), /changed since the live run 1: config\/ai-prices\.json\. Start/);
});

test('what decides an answer: all that a run reaches, the settings, the models, the SDK and the thresholds, and nothing beside them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  const write = (file, text) => { fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  const W = 'services/worker', AT = `${W}/test/agents`, WRANGLER = `${W}/wrangler.jsonc`, GATE = 'gates/phase-3.yaml', FLOW = '.github/workflows/agents-live.yml';
  const wrangler = (model, cron) => `{ "vars": { "AI_MODEL_RESEARCH": "${model}" }, "cron": "${cron}" }`, gate = (limit, name) => `{ "thresholds": { "x": ${limit} }, "name": "${name}" }`;
  const pkg = (sdk, other) => `{ "@anthropic-ai/sdk": "${sdk}", "zod": "4", "other": "${other}" }`;
  const lock = (sdk, other) => `      '@anthropic-ai/sdk':\n        specifier: 1\n        version: ${sdk}\n\n  '@anthropic-ai/sdk@${sdk}':\n    resolution: {integrity: a}\n\n  other@${other}:\n    resolution: {integrity: b}\n`;
  try {
    git('init', '-q');
    write(WRANGLER, wrangler('m1', 'a')); write(GATE, gate(9, 'a')); write('config/trading.json', '1'); write(FLOW, 'a'); write(`${W}/package.json`, pkg('1', '1')); write('pnpm-lock.yaml', lock('1', '1'));
    write('packages/core/package.json', '{ "exports": { "./*": "./src/*.ts" } }');
    write(`${AT}/redteam/run.ts`, "import { a } from '../../../src/agents/a.ts';\nimport './cases.ts';"); write(`${AT}/redteam/cases.ts`, '1'); write(`${AT}/redteam/analyst.ts`, '1'); write(`${AT}/dry-run.ts`, "import {\n  a,\n} from '../../src/agents/a.ts';");
    write(`${W}/src/agents/a.ts`, "import { z } from 'zod';\nimport { one } from '@pentad/core/one';\nimport { p } from '../providers/p.ts';\nimport type { T } from '../types.ts';");
    write(`${W}/src/providers/p.ts`, "export { q } from '../storage/q.ts';"); write(`${W}/src/storage/q.ts`, '1'); write(`${W}/src/types.ts`, '1');
    write('packages/core/src/one.ts', "const two = await import('./two.ts');"); write('packages/core/src/two.ts', '1'); write('packages/core/src/three.ts', '1');
    git('add', '-A'); git('commit', '-qm', 'one');
    const sha = git('rev-parse', 'HEAD'), change = (file, text) => { write(file, text); git('add', '-A'); git('commit', '-qm', 'x'); }, since = which => changedSince(sha, which, dir);
    for (const file of [`${W}/src/index.ts`, `${W}/src/types.ts`, `${AT}/redteam/recorded.json`, `${AT}/redteam/a.test.ts`, 'packages/core/src/three.ts', 'docs/x.md']) change(file, 'x');
    change(WRANGLER, wrangler('m1', 'b')); change(GATE, gate(9, 'b')); change(`${W}/package.json`, pkg('1', '2')); change('pnpm-lock.yaml', lock('1', '2'));
    for (const which of Object.keys(ENTRIES)) assert.deepEqual(since(which), [], which);
    change(`${AT}/redteam/cases.ts`, 'x');
    assert.deepEqual([since('red-team'), since('dry-run')], [[`${AT}/redteam/cases.ts`], []]);
    // Each of these alone is found: through two imports outside agents/, through one that is written as a call, and beside the code.
    const found = [];
    for (const [file, text, says] of [
      [`${W}/src/storage/q.ts`, 'x'], ['packages/core/src/two.ts', 'x'], [`${W}/src/agents/new.ts`, 'x'], [FLOW, 'x'], ['config/trading.json', 'x'],
      [`${W}/package.json`, pkg('2', '2'), `the SDK or zod in ${W}/package.json`], ['pnpm-lock.yaml', lock('2', '2'), 'the SDK or zod in pnpm-lock.yaml'], [WRANGLER, wrangler('m2', 'b'), `the models in ${WRANGLER}`], [GATE, gate(10, 'b'), `the thresholds in ${GATE}`],
    ]) { change(file, text); found.push(says ?? file); assert.deepEqual(since('dry-run').sort(), [...found].sort(), file); }
    write(`${W}/src/providers/p.ts`, "import '../gone.ts';"); // not committed, and leading nowhere
    assert.throws(() => since('dry-run'), /gone\.ts/);
    assert.throws(() => changedSince('0'.repeat(40), 'red-team', dir), /cannot compare|gone/);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the real files: what each run reaches, and every part is found', () => {
  const root = path.join(import.meta.dirname, '../..'), seen = Object.fromEntries(Object.entries(ENTRIES).map(([which, entry]) => [which, reached(entry)]));
  for (const [which, files] of Object.entries(seen)) for (const f of ['src/providers/check.ts', 'src/agents/validate.ts', 'test/agents/live.ts']) assert.ok(files.includes(`services/worker/${f}`), `${which}: ${f}`);
  for (const f of ['journal', 'members', 'asof', 'news', 'write', 'company', 'ids']) assert.ok(seen['dry-run'].includes(`services/worker/src/storage/${f}.ts`), f);
  assert.ok(seen['red-team'].includes('services/worker/test/agents/redteam/cases.ts') && seen['dry-run'].includes('packages/core/src/rules.ts'));
  assert.deepEqual(Object.values(seen).flat().filter(f => /\.test\.|recorded|node_modules/.test(f)), []);
  assert.deepEqual(changedSince('HEAD', 'dry-run').filter(f => / in /.test(f)), []);
  const flow = fs.readFileSync(path.join(root, '.github/workflows/agents-live.yml'), 'utf8');
  assert.match(flow, /^run-name: "agents live: \$\{\{ inputs\.run \}\}"$/m);
  assert.match(flow, new RegExp(`options: \\[${Object.keys(ENTRIES).join(', ')}\\]`));
  // The two sets with plants through the wrapper that keeps a red run's details private, which starts those very files.
  assert.deepEqual([...flow.matchAll(/^ +([\w-]+)\) (node .*) ;;$/gm)].map(m => [m[1], m[2]]), [['red-team', 'node scripts/private_run.mjs'], ['dry-run', `node ${ENTRIES['dry-run']} live`], ['analyst', 'node scripts/private_run.mjs analyst']]);
  assert.deepEqual([COMMAND, SETS['red-team'].command, SETS.analyst.command], ['red-team', 'red-team', 'analyst'].map(which => ['node', ENTRIES[which], 'live']));
});

test('no file of ours that Node loads for a run is missing from its list', () => {
  const root = path.join(import.meta.dirname, '../..');
  const spy = `import { registerHooks } from 'node:module'; registerHooks({ load(url, context, next) { if (url.startsWith('file:')) console.error('LOADED ' + url); return next(url, context); } });`;
  for (const which of Object.keys(ENTRIES)) {
    const { stderr } = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(spy)}`, path.join(root, ENTRIES[which]), 'neither'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    const loaded = [...stderr.matchAll(/^LOADED (\S+)$/gm)].map(([, url]) => path.relative(root, fileURLToPath(url))).filter(f => !f.includes('node_modules'));
    assert.ok(loaded.length > 15, `${which}: ${loaded.length} files seen`);
    assert.deepEqual(loaded.filter(f => !reached(ENTRIES[which]).includes(f)), [], which);
  }
});

test('a name that is no live run is refused everywhere, and never reads as "nothing changed"', () => {
  for (const which of ['redteam', 'Red-Team', 'toString', '', undefined, null]) {
    assert.throws(() => changedSince('HEAD', which), /there is no live run called/, String(which));
    assert.throws(() => problemWith([], which, { isAncestor: () => true, changed: () => [] }), /there is no live run called/, String(which));
  }
  // The gate's own commands and the workflow's choices are exactly the two that are known.
  const read = file => fs.readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8'), known = Object.keys(ENTRIES).sort();
  assert.deepEqual([...read('package.json').matchAll(/gate_live_run\.mjs ([^"]*)"/g)].map(m => m[1]).sort(), known);
  assert.deepEqual(/options: \[([^\]]*)\]/.exec(read('.github/workflows/agents-live.yml'))[1].split(',').map(x => x.trim()).sort(), known);
});
