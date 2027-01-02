import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { amountsIn, envFor, evidenceIn, evidenceProblem, plainRun, thresholdProblems } from '../../gates/rules.mjs';
import { designProblems } from '../design_verdict.mjs';
import { badTicks, render } from '../gen_completion.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runsOf = phase => JSON.parse(fs.readFileSync(path.join(root, `gates/phase-${phase}.yaml`), 'utf8').replace(/^#.*$/gm, '')).checks.flatMap(c => c.run ?? []);
test('each key goes to the checks that use it, and to no other command of any gate', () => {
  const all = { CLOUDFLARE_API_TOKEN: 'fake', CLOUDFLARE_ACCOUNT_ID: 'fake', ANTHROPIC_API_KEY: 'fake', GATE_LIMIT: '5' }, given = { CLOUDFLARE_API_TOKEN: [], CLOUDFLARE_ACCOUNT_ID: [], ANTHROPIC_API_KEY: [] };
  for (const phase of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]) for (const run of runsOf(phase)) {
    const env = envFor(run, all);
    assert.equal(env.GATE_LIMIT, '5');
    for (const key of Object.keys(given)) if (key in env) given[key].push(`${phase} ${run.replace('pnpm run gate:', '')}`);
  }
  assert.deepEqual(given.ANTHROPIC_API_KEY, []);
  assert.deepEqual(given.CLOUDFLARE_API_TOKEN, ['0 health', '0 access', '1 universe', '1 history', '1 collect', '2 technicals', '2 replay-balance', '2 discover', '4 journal-verify', '4 dry-runs', '8 drill-restore', '8 journal-verify', '8 unattended-runs', '9 trial-baseline', '9 benchmark-basket', '9 weekly-report', '10 go-live-conditions', '11 money-agrees', '13 intel-live']);
  assert.deepEqual(given.CLOUDFLARE_ACCOUNT_ID, given.CLOUDFLARE_API_TOKEN);
  for (const run of ['make test', 'pnpm run gate:health && env', 'env # pnpm run gate:health', 'pnpm run gate:dry-run', 'pnpm run gate:redteam-live']) assert.deepEqual(envFor(run, all), { GATE_LIMIT: '5' }, run);
});
test('the runner itself hands a command only what it may have', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  try {
    const show = 'echo "[$CLOUDFLARE_API_TOKEN$CLOUDFLARE_ACCOUNT_ID$ANTHROPIC_API_KEY$GATE_LIMIT]"';
    fs.writeFileSync(path.join(dir, 'phase-0.yaml'), JSON.stringify({ phase: 0, name: 'x', thresholds: { limit: 5 }, checks: [{ name: 'a', run: show, reads: ['limit'] }, { name: 'b', run: `${show} # pnpm run gate:health` }, { name: 'c', run: `${show} # pnpm run gate:dry-run` }] }));
    const { stdout, status } = spawnSync(process.execPath, [path.join(root, 'gates/gate.mjs'), '0'], { encoding: 'utf8', env: { ...process.env, GATES_DIR: dir, CLOUDFLARE_API_TOKEN: 'fake', CLOUDFLARE_ACCOUNT_ID: 'fake', ANTHROPIC_API_KEY: 'fake' } });
    assert.equal(status, 0);
    assert.deepEqual(stdout.match(/^\[.*\]$/gm), ['[5]', '[5]', '[5]']);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

const today = '2026-12-29', sha = '50e1700', link = 'https://example.com/report';
const problem = line => evidenceIn(line, today)[0]?.problem;
test('evidence is a key, a day and a link or commit', () => {
  for (const l of [`evidence: k 2026-12-29 ${sha}`, `- evidence: k 2026-12-01 ${link} read in full`]) assert.equal(problem(l), undefined, l);
  for (const l of ['evidence: k', 'evidence: k done', `evidence: k ${sha}`, 'evidence: k 2026-12-29', 'evidence: k 2026-12-29 seen it', 'evidence: k 2026-12-29 http://example.com', `evidence: k 29 Dec 2026 ${link}`]) assert.match(problem(l), /not of the form/, l);
  for (const l of [`evidence: k 2026-12-30 ${sha}`, `evidence: k 2026-02-30 ${sha}`]) assert.match(problem(l), /not a day up to today/, l);
  for (const w of ['waiting for the phone', 'TODO', 'not done yet', 'pending', 'it failed', 'two checks fail', 'still broken']) assert.match(problem(`evidence: k 2026-12-29 ${link} ${w}`), /that is not evidence/, w);
});

const go = `https://github.com/acme/app/issues/7#issuecomment-99`;
const REPORT = `evidence: phase-4-report 2026-12-28 ${sha}\n`, at = '2026-12-29T09:00:00Z';
const reply = over => ({ issue_url: 'https://api.github.com/repos/acme/app/issues/7', author_association: 'MEMBER', user: { type: 'User', login: 'owner' }, performed_via_github_app: null, created_at: at, updated_at: at, body: 'Go.', ...over });
const theIssue = over => ({ title: 'Needs you: Phase 4 report, go or no-go', labels: [{ name: 'needs-you' }], author_association: 'MEMBER', user: { type: 'User', login: 'owner' }, ...over });
const verdict = (proof, { check = {}, said = {}, about = {}, owners, before = REPORT } = {}) => evidenceProblem({ evidence: 'k', ...check }, `${before}evidence: k 2026-12-29 ${proof}`, {
  today, commitExists: s => s === sha, commitTime: () => '2026-12-28T20:00:00+01:00', repo: () => 'acme/app', comment: async () => reply(said), issue: async () => theIssue(about), owners,
});
test('a commit that is not here is not evidence, nor is a line for another key', async () => {
  assert.equal(await verdict(sha), null);
  assert.match(await verdict('abcdef1'), /not a commit here/);
  assert.match(await evidenceProblem({ evidence: 'other' }, `evidence: k 2026-12-29 ${sha}`, { today }), /needs a line/);
});
test("an Owner stop passes only on the Owner's own go, on that phase's issue, after the report", async () => {
  const check = { owner_reply: 4 };
  for (const said of [{}, { body: 'go' }, { body: 'YES' }, { body: '\r\n  Yes!  \r\n' }]) assert.equal(await verdict(go, { check, said }), null, said.body);
  assert.equal(await verdict(go, { check, owners: 'owner second' }), null);
  for (const [proof, options, says] of [
    [link, {}, /Owner's own reply/], [sha, {}, /Owner's own reply/], [go.replace('acme/app', 'acme/other'), {}, /Owner's own reply/], [go.replace('#issuecomment-99', ''), {}, /Owner's own reply/],
    [go, { said: { issue_url: 'https://api.github.com/repos/acme/app/issues/17' } }, /another issue/],
    [go, { said: { author_association: 'NONE' } }, /not written by the Owner/], [go, { owners: 'someone' }, /not one of our needs-you issues/],
    [go, { said: { user: { type: 'User', login: 'other' } }, owners: 'owner' }, /not written by the Owner/],
    [go, { said: { user: { type: 'Bot', login: 'b' } } }, /not written by the Owner/],
    [go, { said: { performed_via_github_app: { slug: 'claude' } } }, /written through an app.*Please type a new comment on github\.com/], [go, { said: { performed_via_github_app: undefined } }, /written through an app/],
    [go, { said: { body: 'Go\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_' } }, /by a session.*Please type/],
    [go, { said: { body: 'Go\n<!-- pentad-agent -->' } }, /by a session/],
    [go, { said: { updated_at: '2026-12-29T09:05:00Z' } }, /changed after it was written.*Please type/],
    ...['No go.', 'Google it', 'Yes, I put the Finnhub key in', 'yes but not yet', 'Go?', '> go\n\nno', 'no\ngo', 'go go', '', 'go\nbut not until Monday', 'Yes.\r\n\r\nThank you.', 'go\n<!-- not yet -->', 'go\ngo'].map(body => [go, { said: { body } }, /holds more than/]),
    [go, { said: { created_at: '2026-12-28T18:59:59Z', updated_at: '2026-12-28T18:59:59Z' } }, /older than the report/],
    [go, { said: { created_at: 'x', updated_at: 'x' } }, /older than the report/],
    [go, { about: { labels: [{ name: 'needs-approval' }] } }, /needs-you issues/], [go, { about: { labels: [] } }, /needs-you issues/], [go, { about: { author_association: 'NONE' } }, /needs-you issues/],
    [go, { about: { title: 'Needs you: the Finnhub key' } }, /does not name Phase 4/], [go, { about: { title: 'Needs you: Phase 40' } }, /does not name Phase 4/],
    [go, { about: { title: 'Needs you: may Phase 4 use a second news key?' } }, /not say it is about the report/], [go, { about: { title: 'Needs you: Phase 4 reporter' } }, /not say it is about the report/],
    [go, { about: { pull_request: {} } }, /pull request/],
    [go, { before: '' }, /report he answers comes first/], [go, { before: `evidence: phase-4-report 2026-12-28 ${link}\n` }, /report he answers comes first/],
    [go, { before: 'evidence: phase-4-report 2026-12-28 abcdef1\n' }, /report he answers comes first/], [go, { before: REPORT.replace('phase-4', 'phase-10') }, /report he answers comes first/],
    [go, { before: `${REPORT}evidence: phase-4-report waiting\n` }, /report he answers comes first/],
  ]) assert.match(await verdict(proof, { check, ...options }) ?? 'it passed', says, JSON.stringify(options));
});
test('the two Owner stops ask for his reply, on an issue whose title names the phase', () => {
  const file = n => JSON.parse(fs.readFileSync(path.join(root, `gates/phase-${n}.yaml`), 'utf8').replace(/^#.*$/gm, ''));
  for (const [asks, phase] of [[5, 4], [10, 10]]) {
    assert.equal(file(asks).checks.find(c => c.evidence === `phase-${phase}-go`).owner_reply, phase);
    assert.ok(file(phase).checks.some(c => c.evidence === `phase-${phase}-report`));
    assert.match(file(phase).owner_stop, new RegExp(`'Needs you: Phase ${phase} [^']*\\breport\\b`));
  }
});

test('a threshold that nothing reads is a problem', () => {
  const spec = (reads, run = 'pnpm run a') => ({ thresholds: { limit: 5 }, checks: [{ name: 'a', run, reads }] });
  const scripts = { a: 'node a.mjs', later: 'node scripts/not_built.mjs later 9' }, code = 'Number(process.env.GATE_LIMIT || 5)';
  assert.deepEqual(thresholdProblems(spec(['limit']), scripts, code), []);
  assert.deepEqual(thresholdProblems(spec(['limit'], 'pnpm run later'), scripts, ''), []);
  assert.match(thresholdProblems(spec(undefined), scripts, code)[0], /belongs to no check/);
  assert.match(thresholdProblems(spec(['limit']), scripts, '// GATE_LIMIT')[0], /no code reads/);
  assert.match(thresholdProblems(spec(['limit']), scripts, 'process.env.GATE_LIMIT_2')[0], /no code reads/);
  assert.match(thresholdProblems(spec(['limit', 'typo']), scripts, code)[0], /not a threshold/);
  assert.match(thresholdProblems({ thresholds: { limit: 5 }, checks: [{ name: 'a', evidence: 'k', reads: ['limit'] }] }, scripts, code)[0], /runs nothing/);
});
test('the gate itself fails on a threshold nothing reads, and on loose evidence', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  const run = spec => { fs.writeFileSync(path.join(dir, 'phase-0.yaml'), JSON.stringify({ phase: 0, name: 'x', ...spec })); return spawnSync(process.execPath, [path.join(root, 'gates/gate.mjs'), '0'], { encoding: 'utf8', env: { ...process.env, GATES_DIR: dir } }).status; };
  try {
    assert.equal(run({ checks: [{ name: 'a', run: 'true' }] }), 0);
    assert.equal(run({ thresholds: { limit: 5 }, checks: [{ name: 'a', run: 'true' }] }), 1);
    assert.equal(run({ checks: [{ name: 'a', evidence: 'no-such-evidence' }] }), 1);
    // Nothing to check, or a command that hides a failure.
    for (const spec of [{}, { checks: [] }, { checks: {} }, { phase: 1, checks: [{ name: 'a', run: 'true' }] }, ...[
      { run: 'true' }, { name: ' ', run: 'true' }, { name: 'a' }, { name: 'a', run: '' }, { name: 'a', run: ' ' }, { name: 'a', run: '# make test' }, { name: 'a', run: '  # x\n# y' }, { name: 'a', evidence: ' ' }, { name: 'a', run: 5 },
      { name: 'a', run: 'true', evidence: 'k' }, { name: 'a', run: 'true', owner_reply: 4 }, { name: 'a', run: 'false | cat' }, { name: 'a', run: 'false; true' },
    ].map(c => ({ checks: [c] }))]) assert.equal(run(spec), 1, JSON.stringify(spec));
  } finally { fs.rmSync(dir, { recursive: true }); }
});
test('Phase 0 checks coverage and time zones, dependencies and the scripts', () => {
  const { checks } = JSON.parse(fs.readFileSync(path.join(root, 'gates/phase-0.yaml'), 'utf8').replace(/^#.*$/gm, ''));
  for (const run of ['make test-core', 'make audit', 'make test-scripts', 'make test-web']) assert.ok(checks.some(c => c.run === run), run);
});

test('the design pass mark: one miss on a screen at most, and the share over all', () => {
  const good = Array.from({ length: 19 }, (_, k) => ({ id: `s${k}`, ok: 23, total: 23 }));
  assert.deepEqual(designProblems([...good, { id: 'last', ok: 11, total: 12 }], 95, 20), []);
  for (const [row, says] of [[{ id: 'broken', ok: 54, total: 56 }, /^broken: 54 of 56/], [{ id: 'blank', ok: 0, total: 4 }, /^blank: 0 of 4/], [{ id: 'none', ok: 0, total: 0 }, /^none/]]) {
    const problems = designProblems([...good, row], 95, 20); // each is above 95% over all
    assert.equal(problems.length, 1);
    assert.match(problems[0], says);
  }
  // A word may be missing once. A figure never.
  assert.deepEqual(designProblems([...good, { id: 'word', ok: 22, total: 23, gone: ['Confirm paper order'] }], 95, 20), []);
  assert.deepEqual(designProblems([...good, { id: 'price', ok: 22, total: 23, gone: ['$414.00'] }], 95, 20), ['price: "$414.00" is not there, and a figure may never be missing']);
  // A screen that did not finish loading says so once, always fails, and hides nothing of the others.
  const late = { id: 'late', ok: 0, total: 33, unfinished: 30 }, says = 'late: the screen did not finish loading within 30 seconds';
  assert.deepEqual(designProblems([...good, late], 95, 20), [says]);
  assert.deepEqual(designProblems([late], 95), [says]);
  assert.equal(designProblems([...good.slice(1), late, { id: 'blank', ok: 0, total: 4 }], 95, 20).length, 2);
  assert.match(designProblems(good.map(r => ({ ...r, ok: 11, total: 12 })), 95)[0], /over all screens, below 95%/);
  assert.match(designProblems(good, 95, 20)[0], /19 screen\(s\) checked/);
  assert.equal(designProblems([], 95).length, 2);
});

test('a tick needs the run or the commit it passed in', () => {
  const line = end => `- [x] ENG-001 Something (\`docs/x.md\`)${end}`;
  assert.deepEqual(badTicks([line(' | run 52460742880'), line(' | 50e1700'), '- [ ] ENG-002 Open (`docs/x.md`)'].join('\n')), []);
  for (const end of ['', ' | ticked', ' | done', ' | run', ' | run 12', ' | waiting']) assert.equal(badTicks(line(end)).length, 1, end);
  assert.equal(badTicks('- [X] ENG-001 Something').length, 1);
});
test('a new requirement changes its own line of COMPLETION.md and no other, so two changes that each add one do not clash', () => {
  const of = (id, phase) => ({ id, phase, text: `What ${id} says`, file: 'docs/x.md' }), old = [of('ENG-001', 0), of('ENG-003', 0), of('APP-001', 11)];
  const was = render(old).split('\n'), now = render([...old, of('ENG-002', 0)]).split('\n');
  assert.deepEqual(now.filter(l => !was.includes(l)), ['- [ ] ENG-002 What ENG-002 says (`docs/x.md`)']);
  assert.equal(now.length, was.length + 1);
});

test('our gate files run one make target or one package script, and nothing that could hide a failure', () => {
  for (const ok of ['make test', 'make design-check', 'pnpm run gate:design -- 01', 'pnpm run gate:phases-green -- 5 6 7 8']) assert.ok(plainRun(ok), ok);
  for (const bad of ['make test || true', 'make test; true', 'make test | tee x', '-make test', 'true', 'make', ' make test', 'make test\ntrue', 'make -i test', 'pnpm run a -- $(true)', 'pnpm run a -- --force']) assert.ok(!plainRun(bad), bad);
});

test('every check that reads Cloudflare gets its key, by the name it has in package.json', () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const readers = Object.keys(scripts).filter(name => /\bscripts\/gate_(?:data|health|access|journal|intel_live)\.mjs\b/.test(scripts[name]));
  assert.ok(readers.length > 10);
  for (const name of readers) assert.equal(envFor(`pnpm run ${name}`, { CLOUDFLARE_API_TOKEN: 'x' }).CLOUDFLARE_API_TOKEN, 'x', name);
});

test('OPS-005: the public status has no amount of money in it, whatever it is written in', () => {
  for (const bad of ['worth $9,512.40', 'up £ 12', '€3', 'a value of 9512 USD', '40 dollars']) assert.equal(amountsIn(bad).length, 1, bad);
  assert.deepEqual(amountsIn('progress: 66, 150 names, 10 evenings, 29 Dec 2026, #209, 4% of the lines'), []);
});
