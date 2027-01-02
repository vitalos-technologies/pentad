import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JOBS, PROVED, browserParts, changed, choose, deployExpected, jobsFor, lastGreen, movedOn } from '../lanes.mjs';
import { redReasons } from '../gate_result.mjs';

for (const [files, before, after] of [
  [['docs/00-plan.md', 'design/README.md', 'PROGRESS.md', '.pulse/STATUS.md', 'design/mockups/01-today.png'], '', ''],
  [['apps/web/src/app.tsx'], 'lint web', 'lint web browser'],
  ...['app.browser.mjs', 'new-screens.browser.mjs', 'browser-kit.mjs', 'browser.mjs', 'pictures.mjs', 'screens.ts'].map(f => [[`apps/web/test/${f}`], 'lint web browser', 'lint web browser']),
  [['apps/web/test/today.test.tsx'], 'lint web', 'lint web browser'],
  ...['scripts/design_check.mjs', 'scripts/design_verdict.mjs', 'scripts/gate_design.mjs', 'scripts/serve_app.mjs', 'scripts/first_load.mjs', 'scripts/gate_app_tests.mjs', 'gates/repo.mjs', 'gates/phase-6.yaml', 'Makefile'].map(f => [[f], 'lint worker web browser', 'lint worker web browser']),
  [['design/tokens.json'], 'lint web', 'lint web browser'],
  [['design/reference/icons/logo.svg'], 'lint web', 'lint web browser'],
  [['design/mockups/measurements/anchors.json'], 'browser', 'browser'],
  [['design/reference/src/screens.mjs'], 'browser', 'browser'],
  [['design/reference/styles.css'], 'browser', 'browser'],
  [['design/reference/screens/01-today.html'], 'browser', 'browser'],
  [['services/worker/src/index.ts'], 'lint worker', 'lint worker browser'],
  [['config/trading.json'], 'lint worker', 'lint worker browser'],
  [['packages/core/src/risk.ts'], 'lint worker web', 'lint worker web browser'],
  [['packages/shared/demo.ts'], 'lint worker web', 'lint worker web browser'],
  [['pnpm-lock.yaml'], 'lint worker web', 'lint worker web browser'],
  [['.github/workflows/ci.yml'], 'lint worker web', 'lint worker web browser'],
  [['scripts/lanes.mjs'], 'lint worker web', 'lint worker web browser'],
  [['gates/phase-0.yaml'], 'lint worker web', 'lint worker web browser'],
  [['something/new.txt'], 'lint worker web', 'lint worker web browser'],
  [['docsx/a.md'], 'lint worker web', 'lint worker web browser'],
  [['packages/db/migrations/0009_x.sql'], 'lint worker web browser', 'lint worker web browser'],
  [['docs/a.md', 'packages/db/seed.mjs'], 'lint worker web browser', 'lint worker web browser'],
  [['apps/web/a.ts', 'services/worker/a.ts'], 'lint worker web', 'lint worker web browser'],
]) test(`${files.join(' and ')}`, () => {
  assert.equal(jobsFor(files, false).join(' '), `quick ${before}`.trim());
  assert.equal(jobsFor(files, true).join(' '), `quick ${after}`.trim());
});

test('every script the browser job runs is known to need it before the merge', () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), seen = new Set();
  const follow = f => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const [, to] of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/(?:from |import\()'(\.[^']+)'/g)) follow(path.join(path.dirname(f), to));
  };
  for (const f of ['apps/web/test/app.browser.mjs', 'scripts/gate_design.mjs', 'scripts/design_check.mjs']) follow(f);
  assert.ok(seen.size >= 5);
  for (const f of seen) assert.ok(jobsFor([f], false).includes('browser'), f);
});

test('a renamed file counts under its old name and its new one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
  try {
    git('init', '-q'); fs.mkdirSync(path.join(dir, 'gates')); fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'gates/a.md'), 'the same text\n'.repeat(20)); git('add', '-A'); git('commit', '-qm', 'one');
    git('mv', 'gates/a.md', 'docs/a.md'); git('commit', '-qm', 'two');
    assert.deepEqual(changed('HEAD^1', 'HEAD', git), ['docs/a.md', 'gates/a.md']);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

const needs = (wanted, results = {}) => ({ lanes: { result: 'success', outputs: { jobs: JSON.stringify(wanted), browser_parts: JSON.stringify(browserParts(wanted)) } }, ...Object.fromEntries(JOBS.map(j => [j, { result: wanted.includes(j) ? 'success' : 'skipped' }])), ...Object.fromEntries(Object.entries(results).map(([j, result]) => [j, { result, outputs: {} }])) });
test('the result is green when every needed job passed and the rest were not needed', () => {
  assert.deepEqual(redReasons(needs(['quick']), false), []);
  assert.deepEqual(redReasons(needs(JOBS), false), []);
});
test('the result is red for a draft, and for a needed job that failed, was cancelled, was skipped or is missing', () => {
  assert.ok(redReasons(needs(JOBS), true).length);
  for (const r of ['failure', 'cancelled', 'skipped']) assert.deepEqual(redReasons(needs(['quick', 'lint'], { lint: r }), false), [`lint: ${r}`]);
  const gone = needs(['quick', 'lint']); delete gone.lint;
  assert.deepEqual(redReasons(gone, false), ['lint: missing']);
  assert.deepEqual(redReasons(needs(['quick'], { web: 'failure' }), false), ['web: failure']);
});
test('the result is red when the lanes failed or say nothing useful', () => {
  for (const r of ['failure', 'cancelled', 'skipped']) assert.ok(redReasons(needs(['quick'], { lanes: r }), false).length);
  for (const jobs of [undefined, '', '[]', '["lint"]', '["quick","nothing"]', '{}']) assert.ok(redReasons({ ...needs(['quick']), lanes: { result: 'success', outputs: { jobs } } }, false).length, String(jobs));
});
test('the result is red when the browser tests ran in other parts than the run needs, whatever the machines say', () => {
  for (const wanted of [JOBS, JOBS.filter(j => j !== 'worker'), ['quick', 'browser']]) {
    const good = needs(wanted), told = browser_parts => redReasons({ ...good, lanes: { result: 'success', outputs: { jobs: JSON.stringify(wanted), browser_parts } } }, false);
    assert.deepEqual(told(JSON.stringify(browserParts(wanted))), []);
    for (const bad of [undefined, '', '[]', '{', JSON.stringify(browserParts(wanted).slice(1)), JSON.stringify([...browserParts(wanted)].fill('1/4')), JSON.stringify(browserParts(wanted.includes('worker') ? ['quick'] : JOBS))]) assert.equal(told(bad).length, 1, String(bad));
    for (const r of ['failure', 'cancelled', 'skipped']) assert.deepEqual(redReasons(needs(wanted, { browser: r }), false), [`browser: ${r}`]);
  }
  // A run that needs no browser tests is not held up by the list.
  assert.deepEqual(redReasons({ ...needs(['quick']), lanes: { result: 'success', outputs: { jobs: '["quick"]' } } }, false), []);
});
test('the deploy line says off, preview or on and nothing else', () => {
  assert.deepEqual(['off\n', 'preview\n', 'on\n'].map(deployExpected), [[], ['preview'], ['preview', 'production']]);
  for (const bad of ['', 'yes', 'ON', 'on off', 'production', 'constructor']) assert.throws(() => deployExpected(bad));
});
test('by hand every check runs, and only the two places are ever deployed to: the night and anything unknown are nothing', async () => {
  for (const asked of ['preview', 'production']) assert.deepEqual([(await choose('workflow_dispatch', { line: 'on', asked })).deploy, (await choose('workflow_dispatch', { line: 'on', asked })).jobs], [true, JOBS]);
  for (const asked of ['night', '', undefined, 'constructor']) { const { deploy, production, held, jobs } = await choose('workflow_dispatch', { line: 'on', asked }); assert.deepEqual([deploy, production, held, jobs], [false, false, false, JOBS]); }
});
test('what a run by hand was told to deploy reaches this script: without it nobody could deploy by hand, and nothing would be red', () => {
  assert.match(fs.readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'), /\n {10}ASKED: \$\{\{ inputs\.deploy \}\}\n/);
});
test('a deploy asked for by hand obeys the line too, and runs every check', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'by-hand-'));
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../lanes.mjs');
  fs.mkdirSync(path.join(dir, '.github'));
  const ask = word => {
    fs.writeFileSync(path.join(dir, '.github/deploy-expected'), word);
    const out = path.join(dir, 'out'); fs.writeFileSync(out, '');
    const { stdout } = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_NAME: 'workflow_dispatch', ASKED: 'production', GITHUB_OUTPUT: out } });
    return { said: stdout.includes('waiting for the Owner'), out: fs.readFileSync(out, 'utf8') };
  };
  try {
    assert.deepEqual(ask('off'), { said: true, out: `jobs=${JSON.stringify(JOBS)}\nbrowser_parts=${JSON.stringify(browserParts(JOBS))}\ndeploy=false\nproduction=false\novertaken=false\n` });
    assert.deepEqual(ask('preview'), { said: false, out: `jobs=${JSON.stringify(JOBS)}\nbrowser_parts=${JSON.stringify(browserParts(JOBS))}\ndeploy=true\nproduction=false\novertaken=false\n` });
    assert.deepEqual(ask('on'), { said: false, out: `jobs=${JSON.stringify(JOBS)}\nbrowser_parts=${JSON.stringify(browserParts(JOBS))}\ndeploy=true\nproduction=true\novertaken=false\n` });
  } finally { fs.rmSync(dir, { recursive: true }); }
});

const DOCS = 'docs/a.md', APP = 'apps/web/src/app.tsx';
test('on main a run looks back to the last green commit, not to the last push', async () => {
  // The last push touched only documents; the red one before it touched the app.
  const diff = (from, to) => { assert.equal(to, 'HEAD'); return from === 'green' ? [APP, DOCS] : [DOCS]; };
  assert.deepEqual(await choose('push', { green: async () => 'green', diff, line: 'on' }), { jobs: ['quick', 'lint', 'web', 'browser'], deploy: true, production: true, held: false, overtaken: false });
  assert.deepEqual(await choose('push', { green: async () => 'green', diff: () => [DOCS], line: 'on' }), { jobs: ['quick'], deploy: false, production: false, held: false, overtaken: false });
});
test('with the word preview a merge deploys there alone', async () => {
  assert.deepEqual(await choose('push', { green: async () => 'green', diff: () => [APP], line: 'preview' }), { jobs: ['quick', 'lint', 'web', 'browser'], deploy: true, production: false, held: false, overtaken: false });
});
test('with no green commit, or one that is not here, everything runs', async () => {
  const gone = () => { throw new Error('bad object'); };
  for (const green of [async () => undefined, async () => 'gone']) assert.deepEqual((await choose('push', { green, diff: gone, line: 'on' })).jobs, JOBS);
});
test('the commit to look back to is the newest that was proved: green alone is not enough, and a refusal is an error', async () => {
  const env = { GITHUB_REF_NAME: 'main', GITHUB_REPOSITORY: 'acme/app', GITHUB_TOKEN: 'x' }, asked = [];
  const answer = runs => async url => {
    asked.push(new URL(url));
    const id = /runs\/(\d+)\/jobs/.exec(url)?.[1];
    return Response.json(id ? { jobs: [{ name: 'gate-result', conclusion: 'success' }, ...(runs[id] === undefined ? [] : [{ name: PROVED, conclusion: runs[id] }])] } : { workflow_runs: runs.map((_, k) => ({ id: k, head_sha: `sha${k}` })) });
  };
  assert.equal(await lastGreen(env, answer(['success', 'success'])), 'sha0');
  assert.deepEqual(['branch', 'event', 'status'].map(k => asked[0].searchParams.get(k)), ['main', 'push', 'success']);
  // Overtaken, from before there was such a job, cut off: each is passed over.
  assert.equal(await lastGreen(env, answer(['skipped', undefined, 'cancelled', 'success'])), 'sha3');
  assert.equal(await lastGreen(env, answer(['skipped', undefined])), undefined);
  assert.equal(await lastGreen(env, answer([])), undefined);
  await assert.rejects(lastGreen(env, async () => new Response('', { status: 403 })), /403/);
});
test('a run that main has overtaken runs the quick checks alone and deploys nothing; nobody else is ever taken for one', async () => {
  const never = () => { throw new Error('asked'); };
  assert.deepEqual(await choose('push', { green: never, diff: never, line: 'on', overtaken: true }), { jobs: ['quick'], deploy: false, production: false, held: false, overtaken: true });
  for (const event of ['workflow_dispatch', 'schedule', 'merge_group']) assert.deepEqual((await choose(event, { line: 'on', overtaken: true })).jobs, JOBS);
  const env = { GITHUB_REF_NAME: 'main', GITHUB_SHA: 'a'.repeat(40) }, says = text => movedOn(env, (...args) => { assert.deepEqual(args, ['ls-remote', 'origin', 'refs/heads/main']); return text; });
  assert.equal(says(`${'b'.repeat(40)}\trefs/heads/main\n`), true);
  // The same commit, or no answer that can be read: everything runs.
  for (const text of [`${'a'.repeat(40)}\trefs/heads/main\n`, '', 'error']) assert.equal(says(text), false, text);
  assert.equal(movedOn(env, () => { throw new Error('no line'); }), false);
});
test('the merge queue runs every check, without asking what changed', async () => {
  const never = () => { throw new Error('asked'); };
  assert.deepEqual(await choose('merge_group', { green: never, diff: never, line: 'on' }), { jobs: JOBS, deploy: false, production: false, held: false, overtaken: false });
});
test('a pull request, the merge queue and the nightly run never deploy', async () => {
  for (const event of ['pull_request', 'merge_group', 'schedule']) assert.equal((await choose(event, { diff: () => [APP], line: 'on' })).deploy, false);
});
