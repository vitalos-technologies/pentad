import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { jobsFor } from '../lanes.mjs';
import { MEASURES, PIECES, changesBetween, labelsOf, main, pieceOf, startOf, verdict } from '../trial_change.mjs';

/** A small repository with the four files the check reads: the base is its first commit, and `change` makes the second. */
async function tried(started, change, labels = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-test-')), git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, stdio: 'pipe' });
  const put = (p, text) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), text); };
  const product = (prompt, limit) => `export const settingsOf = async v => ({ config: '${limit}', rules: 1, prompt: '${prompt}', research_model: v.AI_MODEL_RESEARCH, manager_model: v.AI_MODEL_MANAGER });\n`;
  const models = (research = 'small') => `{\n  // a comment\n  "env": { "production": { "vars": { "AI_MODEL_RESEARCH": "${research}", "AI_MODEL_MANAGER": "large" } } }\n}`;
  const frozen = { 'docs/55-evaluation-protocol.md': 'at least 60', 'gates/phase-9.yaml': '# a remark\n{ "thresholds": { "min_final_grades": 60 } }', 'config/go-live.json': '{ "_about": "a remark", "min_final_grades": 60 }', 'config/providers.json': '{ "_about": "a remark", "switched_off": ["finnhub"], "sec": { "per_day": 60 } }', ...Object.fromEntries(MEASURES.map(f => [f, 'export const enough = n => n >= 60;'])) };
  const start = day => { put('config/trial.json', JSON.stringify({ started: day })); };
  let asked = 0;
  try {
    git('init', '-q'); put('package.json', '{"type":"module"}');
    put('services/worker/src/run/trial-settings.ts', product('v1', 'a')); put('services/worker/wrangler.jsonc', models()); for (const [p, text] of Object.entries(frozen)) put(p, text);
    if (started !== undefined) start(started);
    git('add', '-A'); git('commit', '-qm', 'base');
    change({ prompt: () => put('services/worker/src/run/trial-settings.ts', product('v2', 'a')), limit: () => put('services/worker/src/run/trial-settings.ts', product('v1', 'b')), model: () => put('services/worker/wrangler.jsonc', models('other')), start, frozen: (p, from = '60', to = '10') => put(p, frozen[p].replace(from, to)), gone: p => fs.rmSync(path.join(dir, p)), other: () => put('docs/x.md', 'x') });
    git('add', '-A'); git('commit', '-qm', 'change');
    const said = await main({}, { cwd: dir, install: () => {}, labels: async () => { asked++; return labels; } }).catch(e => `RED ${e.message}`);
    assert.equal(git('worktree', 'list').toString().trim().split('\n').length, 1); // nothing is left behind
    return [said, asked];
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('before the trial everything passes, the pull request that sets the start too', async () => {
  for (const started of [undefined, null]) for (const change of [c => c.prompt(), c => c.limit(), c => c.start('2027-02-01')]) assert.deepEqual(await tried(started, change), ['the paper trial has not begun, so nothing has to be labelled', 0]);
});

test('from the start on a prompt, a limit, a model or the start itself needs the label, and nothing else does', async () => {
  const day = '2027-02-01';
  for (const [change, what] of [[c => c.prompt(), 'the prompts'], [c => c.limit(), 'a rule or limit in config/trading.json'], [c => c.model(), 'the research model'], [c => c.start(null), 'the start in config/trial.json'], [c => c.start('2027-03-01'), 'the start in config/trial.json']]) {
    const [red] = await tried(day, change, ['bug']);
    assert.ok(red.startsWith(`RED the paper trial has begun, and this changes ${what}.`), red);
    assert.deepEqual(await tried(day, change, ['bug', 'trial-change']), [`labelled trial-change: ${what}`, 1]);
  }
  assert.deepEqual(await tried(day, c => c.other()), ['nothing the paper trial measures is changed', 0]);
  const [both] = await tried(day, c => { c.start(null); c.model(); }); // taking the start out hides nothing
  assert.match(both, /^RED .*the research model, the start in config\/trial\.json\./);
});

test('what ADR-009 freezes needs the label too: each place by itself, changed or taken away; a remark in a settings file does not', async () => {
  const day = '2027-02-01', places = { 'docs/55-evaluation-protocol.md': 'the evaluation protocol', 'gates/phase-9.yaml': 'the go-live conditions in gates/phase-9.yaml', 'config/go-live.json': 'the go-live conditions in config/go-live.json', 'config/providers.json': 'which data sources are asked, or how often (config/providers.json)', ...Object.fromEntries(MEASURES.map(f => [f, `how the trial is measured (${f})`])) };
  for (const [p, what] of Object.entries(places)) {
    for (const change of [c => c.frozen(p), c => c.gone(p)]) assert.ok((await tried(day, change))[0].startsWith(`RED the paper trial has begun, and this changes ${what}.`), p);
    assert.deepEqual(await tried(day, c => c.frozen(p), ['trial-change']), [`labelled trial-change: ${what}`, 1]);
    assert.equal((await tried(null, c => c.frozen(p)))[1], 0);
  }
  for (const p of ['gates/phase-9.yaml', 'config/go-live.json', 'config/providers.json']) assert.deepEqual(await tried(day, c => c.frozen(p, 'a remark', 'another')), ['nothing the paper trial measures is changed', 0], p);
  assert.match((await tried(day, c => c.frozen('config/providers.json', '"finnhub"', '')))[0], /^RED .*which data sources are asked/);
});

test('each of these files is there, and a change of it starts the job that looks', () => {
  for (const p of ['docs/55-evaluation-protocol.md', 'gates/phase-9.yaml', 'config/go-live.json', 'config/providers.json', 'config/trading.json', 'config/trial.json', ...MEASURES, ...Object.keys(PIECES), 'services/worker/src/run/trial-settings.ts', 'services/worker/src/agents/setups.ts', 'services/worker/wrangler.jsonc']) {
    assert.ok(fs.existsSync(new URL(`../../${p}`, import.meta.url)), p);
    assert.ok(jobsFor([p], false).includes('lint'), p);
  }
});

test('whatever a measuring file takes from another is looked at too, or is a tool that decides no figure', () => {
  const code = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  /** What a text brings in to use, type names left out: [file, name]. Settings files have their own place in the check. */
  const takes = (f, text = code(f)) => [...code(f).matchAll(/^import (?!type\b)([\s\S]*?) from '([^']+)'/gm)].flatMap(([, what, from]) => {
    if (from.endsWith('.json')) return [];
    const file = from.startsWith('@pentad/core/') ? `packages/core/src/${from.slice(13)}.ts` : from.startsWith('.') ? path.posix.join(path.posix.dirname(f), from) : from;
    return what.replace(/[{}]/g, '').split(',').map(n => n.trim()).filter(n => n && !n.startsWith('type ')).map(n => n.split(' as ').at(-1)).filter(n => new RegExp(`\\b${n}\\b`).test(text.replace(/^import [\s\S]*? from '[^']+'.*$/gm, ''))).map(n => [file, n]);
  });
  // Numbers from and to text, and what finds the account or writes the result down. A new one has to be put here or on the lists of the check.
  const TOOLS = ['parseDecimal', 'formatDecimal', 'ONE', 'CENT', 'utcMillis', 'instant', 'theAccount', 'recordJob', 'appendOnce', 'noteSlow', 'notify'];
  const used = [...MEASURES.flatMap(f => takes(f)), ...Object.entries(PIECES).flatMap(([f, names]) => names.flatMap(n => takes(f, pieceOf(code(f), n))))];
  assert.ok(used.length > 30);
  assert.deepEqual([...new Set(used.filter(([f, n]) => !MEASURES.includes(f) && !PIECES[f]?.includes(n) && !TOOLS.includes(n)).map(([f, n]) => `${f}: ${n}`))], []);
  for (const [f, names] of Object.entries(PIECES)) for (const n of names) assert.ok(pieceOf(code(f), n), `${n} is not in ${f}`);
});

test('of a piece its own code counts and what it uses beside it, and no remark or neighbour', () => {
  const text = "// head\nconst DAY = 1;\nconst other = 2;\n/** says */\nexport const wanted = (x: number): number => x * DAY;\nexport async function next(): Promise<void> {}\n", piece = pieceOf(text, 'wanted');
  assert.equal(piece, 'const DAY = 1;\nexport const wanted = (x: number): number => x * DAY;');
  for (const same of [text.replace('says', 'says more'), text.replace('other = 2', 'other = 3'), text.replace('{}', '{ return; }')]) assert.equal(pieceOf(same, 'wanted'), piece);
  for (const more of [text.replace('DAY = 1', 'DAY = 2'), text.replace('x * DAY', 'x + DAY')]) assert.notEqual(pieceOf(more, 'wanted'), piece);
  assert.equal(pieceOf(text, 'gone'), null);
});

test('the trial begins on a day with a US close: no weekend, and no holiday of the exchange', () => {
  for (const day of ['2027-01-16', '2027-01-17', '2027-01-18', '2027-03-26']) assert.throws(() => startOf(JSON.stringify({ started: day })), /a day on which New York is closed/, day); // Saturday, Sunday, Martin Luther King Day, Good Friday
  for (const day of ['2027-01-15', '2027-01-19', '2027-11-26']) assert.equal(startOf(JSON.stringify({ started: day })), day); // the day after Thanksgiving is short, and has a close
});

test('a slip in the file is red and does not switch the check off', async () => {
  for (const bad of ['{}', '{"started":""}', '{"started":"soon"}', '{"started":"2027-13-40"}', '{"started":"2027-02-30"}', '{"started":false}', 'x']) assert.throws(() => startOf(bad), undefined, bad);
  assert.match((await tried('2027-02-01', c => c.start('soon')))[0], /^RED .*neither null nor a day/);
  assert.match((await tried('soon', c => c.other()))[0], /^RED .*neither null nor a day/);
});

test('a part only one side knows has changed too, and the labels are asked for afresh', async () => {
  assert.deepEqual(changesBetween({ a: 1 }, { a: 1, b: 2 }), ['b']);
  assert.deepEqual(changesBetween({ sources: 'alpaca, sec' }, { sources: 'alpaca, finnhub, sec' }), ['which data sources are asked']);
  assert.equal(verdict([], []), null);
  const file = path.join(os.tmpdir(), `event-${process.pid}.json`), env = { GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' };
  fs.writeFileSync(file, JSON.stringify({ pull_request: { number: 7, labels: [{ name: 'trial-change' }] } }));
  try {
    assert.deepEqual(await labelsOf(env, async url => { assert.match(url, /repos\/o\/r\/issues\/7\/labels/); return Response.json([{ name: 'bug' }]); }), ['bug']);
    await assert.rejects(labelsOf(env, async () => new Response('', { status: 403 })), /GitHub answered 403/);
  } finally { fs.rmSync(file); }
});

test('the real repository: its file can be read, and the check runs for every pull request that can change what counts', () => {
  assert.doesNotThrow(() => startOf(fs.readFileSync(new URL('../../config/trial.json', import.meta.url), 'utf8')));
  const flow = fs.readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(flow.slice(flow.indexOf('\n  lint:\n'), flow.indexOf('\n  worker:\n')), /fetch-depth: 2[\s\S]*if: github\.event_name == 'pull_request'\n +run: node scripts\/trial_change\.mjs/);
});
