// ADR-013: anyone can read this repository and open a pull request against it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LOOK, MAKERS } from '../cloudflare/live.mjs';
import { KEYS } from '../cloudflare/copy_keys.mjs';
import { JOBS, PROVED, browserParts } from '../lanes.mjs';
import { FILES } from '../../apps/web/test/browser.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../.github/workflows');
const flows = fs.readdirSync(dir).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
const code = text => text.split('\n').filter(l => !l.trim().startsWith('#')).join('\n');

/** Every `permissions` block of a workflow, with the job it belongs to; the one at the top has none. */
const rights = text => {
  const t = code(text);
  return [...t.matchAll(/^( *)permissions:(.*)\n((?:\1 +\S.*\n)*)/gm)].map(m => ({
    job: m[1] ? [...t.slice(0, m.index).matchAll(/\n {2}([\w-]+):\n/g)].at(-1)[1] : null,
    inline: m[2].trim(), scopes: m[3].trim().split('\n').map(s => s.trim()),
  }));
};
const beyondReading = (f, text) => rights(text).flatMap(r => r.scopes.filter(s => !/^[\w-]+: read$/.test(s)).map(s => `${f}, ${r.job}, ${s}`));

for (const [f, text] of flows) test(`${f}: pinned, on GitHub's runners, never pull_request_target`, () => {
  assert.doesNotMatch(code(text), /pull_request_target|self-hosted|secrets: inherit/);
  for (const [, ref] of code(text).matchAll(/uses:\s*(\S+)/g)) assert.match(ref, /^(\.\/|[\w.-]+\/[\w./-]+@[0-9a-f]{40}$)/, ref);
  assert.ok(rights(text).some(r => r.job === null), 'no permissions at the top');
  for (const r of rights(text)) assert.equal(r.inline, '');
});
// Anybody's branch can name a secret, and this repository may be given some that aren't Pentad's. So a workflow names only these (KICKOFF.md section 1), each by its name.
const SECRETS = ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'ANTHROPIC_API_KEY', 'BLS_API_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_PROVISION_TOKEN', 'COINGECKO_API_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY', 'OWNER_EMAIL', 'SEC_CONTACT_EMAIL'];
/** In an expression or an `if`, every mention counts; elsewhere the word can stand in a sentence, and only `secrets: inherit` hands any on. */
const strange = text => (code(text).match(/\$\{\{[^]*?\}\}|\bif: .*|\bsecrets:\s*inherit/g) ?? []).flatMap(x => [...x.matchAll(/\bsecrets\b(\.\w+)?/gi)].map(m => m[1]?.slice(1) ?? m[0])).filter(n => !SECRETS.includes(n));
test('a workflow names no secret but those KICKOFF.md lists, and never all of them at once', () => {
  for (const [f, text] of flows) assert.deepEqual(strange(text), [], f);
  const kickoff = fs.readFileSync(path.join(dir, '../../KICKOFF.md'), 'utf8');
  for (const s of SECRETS) assert.ok(kickoff.includes(`\`${s}\``), s);
  for (const bad of ['${{ secrets.SOMETHING_ELSE }}', "${{ secrets['ANTHROPIC_API_KEY'] }}", '${{ toJSON(secrets) }}', '${{ SECRETS.x }}', '    secrets: inherit', '    if: secrets.OTHER']) assert.equal(strange(bad).length, 1, bad);
});
test('every version that a deploy or provision made is kept, also when it ended red', () => {
  for (const f of ['ci.yml', 'provision.yml', 'copy-keys.yml']) for (const kind of ['live', 'made']) for (const t of ['preview', 'production']) assert.match(flow(f), new RegExp(`if: always\\(\\) && steps\\.\\w+\\.outputs\\.${kind}-${t}\\n`), `${f} ${kind} ${t}`);
});
test('three jobs of all may write: two only issues, the weekly report (ADR-017) and the word that a look went wrong, and one starts workflows', () => {
  assert.deepEqual(flows.flatMap(([f, text]) => beyondReading(f, text)), ['hourly.yml, next, actions: write', 'live-version.yml, issue, issues: write', 'weekly-care.yml, issue, issues: write']);
  assert.doesNotMatch(job('live-version.yml', 'issue'), /secrets\.|environment:|checkout|uses:/); // no key, and nothing of ours or anybody's runs there
  assert.match(job('live-version.yml', 'issue').split('\n      - if: ').at(-1), /^needs\.look\.outputs\.answers == 'true'/); // closing comes last: a refusal there holds back no other issue (pt09 on #338)
  const care = flows.find(([f]) => f === 'weekly-care.yml')[1];
  for (const more of [care.replace('issues: write', 'issues: write\n      contents: write'), care.replace('issues: read', 'issues: write'), care.replace('contents: read', 'contents: write')]) {
    assert.equal(beyondReading('x', more).length, 2, 'a second right, or a second job with one, is not caught');
  }
});
const flow = name => code(flows.find(([f]) => f === name)[1]);
const job = (file, name) => { const t = flow(file), i = t.indexOf(`\n  ${name}:\n`); return t.slice(i, (t.slice(i + 1).search(/\n {2}\S/) + 1 || t.length) + i); };
test('the hour that starts itself holds no secret, runs on main only, and waits in an environment of its own', () => {
  assert.doesNotMatch(flow('hourly.yml'), /secrets\.|environment: pentad/);
  assert.match(job('hourly.yml', 'begin'), /\n {4}if: github\.ref_name == github\.event\.repository\.default_branch && \(github\.event_name != 'workflow_run' \|\| github\.event\.workflow_run\.event == 'push'\)\n/);
  assert.match(job('hourly.yml', 'hour'), /needs: begin\n {4}if: needs\.begin\.outputs\.go == 'true'\n {4}environment: hourly\n/);
  assert.match(job('hourly.yml', 'next'), /needs: \[begin, hour\]\n {4}runs-on/); // no `if`: without the hour it is skipped
});
test('a deploy waits for the result, runs on main only, and preview goes first', () => {
  const deploy = job('ci.yml', 'deploy'), build = job('ci.yml', 'build');
  assert.match(build, /\n {4}needs: lanes\n {4}if: github\.ref == 'refs\/heads\/main' && needs\.lanes\.outputs\.deploy == 'true'\n/); // beside the checks
  const [, rule] = /needs: \[lanes, gate-result, build\]\n(?: +#.*\n)* {4}if: \$\{\{ (.+) \}\}\n/.exec(deploy);
  const says = (gate, built, cancelled = false) => new Function('needs', 'cancelled', `return ${rule.replace(/needs\.gate-result\./g, "needs['gate-result'].")}`)({ 'gate-result': { result: gate }, build: { result: built } }, () => cancelled);
  for (const gate of ['success', 'failure', 'cancelled', 'skipped']) for (const built of ['success', 'failure', 'cancelled', 'skipped']) assert.equal(says(gate, built), gate === 'success' && built === 'success', `${gate} ${built}`);
  assert.equal(says('success', 'success', true), false);
  assert.doesNotMatch(build, /secrets\.|environment:/);
  assert.doesNotMatch(deploy, /run build/);
  assert.match(deploy, /if: steps\.preview\.outputs\.overtaken != 'true' && \(inputs\.deploy == 'production' \|\| \(!inputs\.deploy && needs\.lanes\.outputs\.production == 'true'\)\)\n\s+run: scripts\/cloudflare\/deploy\.sh production/);
  assert.ok(deploy.indexOf('deploy.sh preview') < deploy.indexOf('deploy.sh production'));
});
test('a commit counts as proved only after its checks and its own deploy, and never when main overtook the run', () => {
  const proved = job('ci.yml', 'proved'), deploy = job('ci.yml', 'deploy');
  assert.ok(proved.includes(`\n    name: '${PROVED}'\n`));
  assert.match(proved, /needs: \[lanes, gate-result, deploy\]\n/);
  const rule = /\n {4}if: \$\{\{ (.+) \}\}\n/.exec(proved)[1].replace(/needs\.gate-result\./g, "needs['gate-result'].");
  const says = (o = {}) => new Function('needs', 'github', 'cancelled', `return ${rule}`)( // the rule itself, as GitHub reads it
    { lanes: { outputs: { deploy: 'true', overtaken: 'false', ...o.lanes } }, 'gate-result': { result: o.result ?? 'success' }, deploy: { result: 'success', outputs: {}, ...o.deploy } }, { event_name: o.event ?? 'push' }, () => Boolean(o.cancelled));
  assert.equal(says(), true);
  assert.equal(says({ lanes: { deploy: 'false' }, deploy: { result: 'skipped' } }), true); // documents alone
  for (const no of [{ result: 'failure' }, { event: 'workflow_dispatch' }, { cancelled: true }, { lanes: { overtaken: 'true', deploy: 'false' } }, { lanes: { overtaken: '' } }, { lanes: { deploy: '' }, deploy: { result: 'skipped' } }, { deploy: { result: 'failure' } }, { deploy: { result: 'skipped' } }, { deploy: { outputs: { overtaken: 'true' } } }]) assert.equal(says(no), false, JSON.stringify(no));
  assert.match(deploy, /overtaken: \$\{\{ steps\.preview\.outputs\.overtaken \|\| steps\.production\.outputs\.overtaken \}\}/);
  for (const id of ['preview', 'production']) assert.match(deploy, new RegExp(`\\n {8}id: ${id}\\n`));
  assert.match(job('ci.yml', 'lanes'), /overtaken: \$\{\{ steps\.choose\.outputs\.overtaken \}\}/);
});
test('the result waits for every job and always runs', () => {
  assert.match(job('ci.yml', 'gate-result'), new RegExp(`needs: \\[lanes, ${JOBS.join(', ')}\\]\\n\\s+if: always\\(\\)\\n`));
  for (const j of JOBS.slice(1)) assert.match(job('ci.yml', j), new RegExp(`if: contains\\(fromJSON\\(needs\\.lanes\\.outputs\\.jobs \\|\\| '\\[\\]'\\), '${j}'\\)`));
});
test('the Worker tests run in every part they are cut into, and one part failing does not stop another', () => {
  const whole = text => { const [, list] = /\n {8}part: \[([\d, ]+)\]\n/.exec(text) ?? [], n = Number(/make test-worker HALF=\$\{\{ matrix\.part \}\}\/(\d+)\n?/.exec(text)?.[1]); return n > 1 && list === Array.from({ length: n }, (_, k) => k + 1).join(', '); };
  const worker = job('ci.yml', 'worker');
  assert.ok(whole(worker)); assert.match(worker, /fail-fast: false/); assert.doesNotMatch(worker, /exclude:|continue-on-error/);
  for (const less of ['[1]', '[2]', '[1, 1]', '[1, 2, 3]']) assert.equal(whole(worker.replace('[1, 2]', less)), false, less);
  assert.equal(whole(worker.replace('}}/2', '}}/3')), false);
});
/** As CI cuts a job. */
const partsOf = name => /\n {8}part: \[([^\]]+)\]\n/.exec(job('ci.yml', name))[1].split(', ');
/** Every set of jobs that a run could have: `quick` and any of the others. */
const RUNS = JOBS.slice(1).reduce((all, j) => all.flatMap(run => [run, [...run, j]]), [['quick']]);
test('the browser tests and the app\'s run in all their parts, the app\'s in every time zone, and one part failing does not stop another', () => {
  const browser = job('ci.yml', 'browser'), web = job('ci.yml', 'web'), root = path.join(dir, '../..');
  for (const parts of [...RUNS.map(browserParts), partsOf('web')]) { assert.deepEqual(parts, Array.from({ length: parts.length }, (_, k) => `${k + 1}/${parts.length}`)); assert.ok(parts.length > 1); }
  assert.match(browser, /\n {8}part: \$\{\{ fromJSON\(needs\.lanes\.outputs\.browser_parts\) \}\}\n/); assert.match(job('ci.yml', 'lanes'), /\n {6}browser_parts: \$\{\{ steps\.choose\.outputs\.browser_parts \}\}\n/);
  assert.match(browser, /\n {6}- run: make test-browser HALF=\$\{\{ matrix\.part \}\}\n/);
  assert.match(web, /\n {6}- run: make test-web-unit HALF=\$\{\{ matrix\.part \}\}\n/);
  const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'apps/web/package.json'), 'utf8'));
  // The first zone that fails is not covered up by the next.
  assert.equal(scripts.test, 'TZ=Europe/London vitest run $SHARD && TZ=America/Los_Angeles vitest run $OTHER && TZ=Pacific/Auckland vitest run $SHARD');
  for (const text of [browser, web]) { assert.match(text, /fail-fast: false/); assert.doesNotMatch(text, /exclude:|continue-on-error/); }
  const told = (...args) => execFileSync('make', ['-n', '-C', root, ...args], { encoding: 'utf8' });
  assert.match(told('test-browser', 'HALF=2/2'), /^HALF=2\/2 pnpm --filter @pentad\/web run test:browser$/m);
  assert.match(told('test-browser'), /^pnpm --filter @pentad\/web run test:browser$/m); // by itself, and in a gate, all of them
  // Between them the two parts run both halves in every zone. A third part would not.
  assert.deepEqual(partsOf('web'), ['1/2', '2/2']);
  for (const [half, other] of [['1/2', '2/2'], ['2/2', '1/2']]) assert.ok(told('test-web-unit', `HALF=${half}`).split('\n').includes(`SHARD=--shard=${half} OTHER=--shard=${other} pnpm --filter @pentad/web run test`), half);
  assert.match(told('test-web-unit'), /^pnpm --filter @pentad\/web run test$/m);
});
test('the design match runs with the quick set, in every run, and its failing is the job\'s', () => {
  const quick = job('ci.yml', 'quick');
  assert.match(quick, /\n {6}- run: make design-check\n/); assert.doesNotMatch(quick, /continue-on-error/);
});
test('what `make` runs in a job that the merge waits for has no condition of its own, and its red is the job\'s', () => {
  const stepsOf = text => text.split(/\n {6}- /).slice(1).filter(step => /\bmake /.test(step));
  const loose = text => stepsOf(text).filter(step => /\n {8}(if|continue-on-error):|^(if|continue-on-error):|\|\|/.test(step));
  for (const j of JOBS) { assert.ok(stepsOf(job('ci.yml', j)).length, j); assert.deepEqual(loose(job('ci.yml', j)), [], j); }
  for (const line of ['run: make design-check', 'run: make test-core']) for (const more of ['\n        if: false', '\n        continue-on-error: true', ' || true']) assert.equal(loose(job('ci.yml', 'quick').replace(line, line + more)).length, 1, line + more);
  assert.equal(loose(job('ci.yml', 'lint').replace('- run: make lint\n', '- if: false\n        run: make lint\n')).length, 1);
});
test('a job is cut by `part` alone, so that its parts are the machines it asks for', () => {
  const byPart = text => !/\n {6}matrix:/.test(text) || /\n {6}matrix:\n {8}part: (?:\[[^\]\n]+\]|\$\{\{ fromJSON\(needs\.lanes\.outputs\.browser_parts\) \}\})\n(?! {7,})/.test(text);
  for (const j of JOBS) assert.ok(byPart(job('ci.yml', j)), j);
  assert.equal(byPart(job('ci.yml', 'web').replace('part: [1/2, 2/2]\n', 'part: [1/2, 2/2]\n        zone: [a, b, c]\n')), false);
  assert.equal(byPart(job('ci.yml', 'web').replace('part: [', 'zone: [a, b]\n        part: [')), false);
});
test('a run asks for ten machines at most, so that two fit beside each other on the twenty there are (OPS-042)', () => {
  const machines = run => run.reduce((n, j) => n + (j === 'browser' ? browserParts(run).length : /\n {6}matrix:\n/.test(job('ci.yml', j)) ? partsOf(j).length : 1), 0);
  assert.equal(RUNS.length, 2 ** (JOBS.length - 1));
  for (const run of RUNS) { assert.ok(machines(run) <= 10, `${machines(run)} machines for ${run}`); assert.ok(browserParts(run).length >= 4, String(run)); }
  assert.deepEqual([machines(JOBS), machines(JOBS.filter(j => j !== 'worker'))], [10, 10]);
});
test('each browser test is in exactly one half, whatever comes later', () => {
  const web = path.join(dir, '../../apps/web'), text = fs.readFileSync(path.join(web, 'test/browser-kit.mjs'), 'utf8');
  // Every file of browser tests is run, one after the other, and takes its tests from there.
  const files = fs.readdirSync(path.join(web, 'test')).filter(f => f.endsWith('.browser.mjs')).sort();
  assert.deepEqual(files, ['app.browser.mjs', 'new-screens.browser.mjs']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(web, 'package.json'), 'utf8')).scripts['test:browser'], 'node test/browser.mjs');
  assert.deepEqual(FILES, files.map(f => `test/${f}`));
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(web, 'test', f), 'utf8'), /node:test|\b(?:it|describe)\(/, f);
  const [, take] = /const test = \(\.\.\.told\) => \{ if \((.+)\) run\(\.\.\.told\); \};/.exec(text);
  // The import and one line, nothing goes round it: the pile of the machine, or Node's own `test` for a file that is run by itself.
  assert.equal(text.match(/\bnodeTest\b/g).length, 3);
  assert.match(text, /\nconst take = process\.env\.PILE \? fromPile\(process\.env\.PILE, path\.basename\(process\.argv\[1\]\), nodeTest, anew\) : nodeTest;\nconst run = \(\.\.\.told\) => \{ begin\(\); take\(\.\.\.told\); \};\n/);
  const taken = (half, halves) => new Function('half', 'halves', `let count = 0; return Array.from({ length: 91 }, () => ${take});`)(half, halves);
  assert.ok(taken(1, 1).every(Boolean));
  const [one, two] = [taken(1, 2), taken(2, 2)];
  assert.ok(one.every((is, k) => is !== two[k]));
  // Within a part the processes of one machine share them: browser_pile.test.mjs.
  for (const run of RUNS) { const all = browserParts(run).map(p => taken(...p.split('/').map(Number))); assert.ok(all[0].every((_, k) => all.filter(part => part[k]).length === 1), String(run)); }
});
test('every plain Node test of the Worker is run, by make and by the package alike', () => {
  const root = path.join(dir, '../..'), worker = path.join(root, 'services/worker');
  const { scripts } = JSON.parse(fs.readFileSync(path.join(worker, 'package.json'), 'utf8'));
  const pattern = /^node --test '([^']+)'$/.exec(scripts['test:node'])[1];
  const there = fs.readdirSync(path.join(worker, 'test'), { recursive: true }).filter(f => f.endsWith('.node.mjs')).map(f => path.join('test', f)).sort();
  assert.ok(there.length >= 2);
  assert.deepEqual(fs.globSync(pattern, { cwd: worker }).sort(), there);
  assert.match(scripts.test, /&& pnpm run test:node$/);
  const told = half => execFileSync('make', ['-n', '-C', root, 'test-worker', ...(half ? [`HALF=${half}`] : [])], { encoding: 'utf8' }).includes('pnpm --filter @pentad/worker run test:node');
  assert.deepEqual([told(''), told('1/2'), told('2/2'), told('1/3'), told('2/3'), told('3/3')], [true, true, false, true, false, false]);
});
test('every job that reads a key is in the environment only the default branch may use', () => {
  for (const [f, text] of flows) for (const [, name] of code(text).slice(code(text).indexOf('\njobs:')).matchAll(/\n {2}([\w-]+):\n/g)) {
    const body = job(f, name);
    if (/secrets\./.test(body)) assert.match(body, /\n {4}environment: pentad\n/, `${f} ${name}`);
  }
});
test('the model key: only where it is copied to the Worker and in the one step that asks the models, by hand and on main', () => {
  assert.deepEqual(flows.filter(([, text]) => code(text).includes('ANTHROPIC')).map(([f]) => f), ['agents-live.yml', 'check-key.yml', 'compare-models.yml', 'copy-keys.yml', 'provision.yml']); // check-key: held to the same in check_key.test.mjs
  const live = flow('agents-live.yml'), keyed = live.split(/\n {6}- /).slice(1).filter(s => /secrets\./.test(s));
  assert.match(live, /^on:\n {2}workflow_dispatch:\n(?: {4}.*\n)+permissions:\n {2}contents: read\nconcurrency:\n {2}group: agents-live\n {2}cancel-in-progress: false\n/m);
  assert.match(live, /\n {4}if: github\.ref_name == github\.event\.repository\.default_branch\n/);
  assert.equal(keyed.length, 1);
  assert.match(keyed[0], /^run: \|\n {10}case "\$RUN" in\n/);
  assert.doesNotMatch(keyed[0], /\b(?:make|pnpm|npm|npx|corepack)\b/); // nothing is installed beside the key
  assert.doesNotMatch(live.slice(0, live.indexOf('steps:')), /secrets\./); // and the job as a whole does not have it
});
test('the comparison of models has the key in one step too, by hand and on main, and its outcome leaves only encrypted', () => {
  const text = flow('compare-models.yml'), steps = text.split(/\n {6}- /).slice(1).filter(s => /secrets\./.test(s));
  assert.match(text, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}spent:\n(?: {8}.+\n)+permissions:\n {2}contents: read\nconcurrency:\n {2}group: agents-live\n {2}cancel-in-progress: false\n/m);
  assert.match(text, /\n {4}if: github\.ref_name == github\.event\.repository\.default_branch\n/);
  assert.equal(steps.length, 1);
  assert.match(steps[0], /^run: node services\/worker\/test\/agents\/compare\/run\.ts live --spent "\$SPENT" --out compared\.json\n/);
  assert.doesNotMatch(text.slice(0, text.indexOf('steps:')), /secrets\./);
  assert.deepEqual([...text.matchAll(/^ +path: (.+)$/gm)].map(m => m[1]), ['compared.cms']);
  for (const [file, then] of [['compared.json', 'run: openssl cms -encrypt '], ['compared.cms', 'uses: actions/upload-artifact@']]) assert.ok(text.includes(`\n      - if: always() && hashFiles('${file}') != ''\n        ${then}`)); // also when it broke off
  assert.match(text, / -recip \.github\/live-run\.pem -recip \.github\/live-run-2\.pem\n/); // both holders of a key, as with a red live run
  assert.doesNotMatch(code(text), /\bcat\b|\btee\b/);
});
test('only a deploy to production, started by hand, can be told to go past the evening, and nobody has to say no', () => {
  const ci = flow('ci.yml'), steps = ci.split(/\n {6}- /).filter(s => s.includes('DURING_EVENING'));
  assert.match(ci, /\n {6}during_evening:\n {8}description: .+\n {8}type: boolean\n {8}default: false\n/);
  assert.deepEqual(steps.map(s => /run: (.+)/.exec(s)[1]), ['scripts/cloudflare/deploy.sh production']);
  assert.match(fs.readFileSync(path.join(dir, '../../scripts/cloudflare/prepare_deploy.mjs'), 'utf8'), /duringEvening: process\.env\.GITHUB_EVENT_NAME === 'workflow_dispatch' && process\.env\.DURING_EVENING === 'true'/);
});
test('a new secret makes a new version too: copy-keys and provision ask about the evening before anything else, with the same tick box', () => {
  for (const [f, sets] of [['copy-keys.yml', 'copy_keys.mjs'], ['provision.yml', 'provision.mjs']]) {
    const text = flow(f), at = s => text.indexOf(`run: node scripts/cloudflare/${s}`);
    assert.match(text, /\n {6}during_evening:\n {8}description: .+\n {8}type: boolean\n {8}default: false\n/, f);
    assert.ok(at('evening.mjs') > 0 && at('evening.mjs') < at('live.mjs before') && at('live.mjs before') < at(sets), f);
    assert.match(text, /- name: Is an evening's run near or going on\?\n {8}run: node scripts\/cloudflare\/evening\.mjs\n {8}env:\n {10}DURING_EVENING: \$\{\{ inputs\.during_evening \}\}\n/, f);
  }
});
test('no answer from Pentad has an issue of its own: no other holds it back, and while it is open every look adds a word', () => {
  const stepOf = word => {
    const step = job(LOOK, 'issue').split(/\n {6}- /).find(s => s.startsWith(`if: needs.look.outputs.${word} == 'true'`));
    return { env: Object.fromEntries([...step.matchAll(/^ {10}(\w+): '(.*)'$/gm)].map(m => [m[1], m[2]])), script: step.slice(step.indexOf('run: |') + 7).replace(/^ {6}#.*$/gm, '').replace(/^ {10}/gm, '') };
  }, { env } = stepOf('silent');
  // The word goes the whole way: out of the script, out of its job, and into the condition of the next.
  assert.match(fs.readFileSync(path.join(dir, '../../scripts/needs_you.mjs'), 'utf8'), /fs\.appendFileSync\(process\.env\.GITHUB_OUTPUT, `owner=\$\{owner\}\\nsilent=\$\{silent\}\\nshut=\$\{shut\}\\nanswers=\$\{Boolean\(ask\) && !failed && !silent\}\\n`\)/);
  for (const word of ['owner', 'silent', 'shut', 'answers']) assert.ok(job(LOOK, 'look').includes(`\n      ${word}: \${{ steps.app.outputs.${word} }}\n`), word);
  assert.ok(job(LOOK, 'issue').includes("\n    if: ${{ always() && (needs.look.outputs.foreign == 'true' || needs.look.outputs.owner == 'true' || needs.look.outputs.silent == 'true' || needs.look.outputs.shut == 'true' || needs.look.outputs.answers == 'true') }}\n"));
  // By hand it can be tried while the app is well: the same step opens it, and the closing one, which comes after it, closes it again.
  const ifs = [...job(LOOK, 'issue').matchAll(/^ {6}- if: (.*)$/gm)].map(m => m[1]);
  assert.deepEqual(ifs.filter(c => c.includes('inputs.')), ["inputs.trial && needs.look.outputs.answers == 'true'", "needs.look.outputs.silent == 'true' || inputs.trial && needs.look.outputs.answers == 'true'"]);
  assert.equal(ifs.at(-1), "needs.look.outputs.answers == 'true'");
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'silent-'));
  try {
    // A `gh` that has these open issues, asks them as the real one does, and notes what it is told to write.
    fs.writeFileSync(path.join(bin, 'gh'), '#!/bin/bash\nif [ "$3" = --jq ]; then jq -r "$4" <<< "$ISSUES"; else echo "${@:2}" | sed "s/ --jq.*//" >> "$CALLS"; fi\n', { mode: 0o755 });
    const told = (open, word = 'silent', trial = '', whole = false) => {
      const { env, script } = stepOf(word), calls = path.join(bin, 'calls'); fs.writeFileSync(calls, '');
      execFileSync('bash', ['-euo', 'pipefail', '-c', script], { env: { ...env, ...(trial ? { TRIAL: trial } : {}), PATH: `${bin}:${process.env.PATH}`, CALLS: calls, ASSIGNEE: 'x', GITHUB_REPOSITORY: 'o/r', ISSUES: JSON.stringify(open) } });
      return fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(l => (whole ? l : l.replace(/ -f (title|labels)[^]*$/, '')));
    };
    const mine = { number: 7, title: env.TITLE }, other = { number: 5, title: 'Needs you: open Pentad and look at Agents' };
    assert.deepEqual([told([]), told([other]), told([other, mine])], [['repos/o/r/issues'], ['repos/o/r/issues'], ['repos/o/r/issues/7/comments -f body=It still does not answer.']]);
    // And when it answers: a word, and closed. No other issue is touched.
    assert.equal(stepOf('answers').env.TITLE, env.TITLE);
    // A trial says so in the issue and in its last word, and never when the app is silent in earnest.
    assert.match(told([], 'silent', 'This is a trial. ', true)[0], / -f body=This is a trial\. Please open Pentad/);
    assert.match(told([mine], 'answers', 'This is a trial. ')[0], / -f body=This is a trial\. Pentad answers again\.$/);
    const mark = job(LOOK, 'issue').split(/\n {6}- /).find(x => x.startsWith("if: inputs.trial && needs.look.outputs.answers == 'true'\n")), file = path.join(bin, 'env');
    execFileSync('bash', ['-c', /run: (.*)/.exec(mark)[1]], { env: { ...process.env, GITHUB_ENV: file } });
    assert.equal(fs.readFileSync(file, 'utf8'), 'TRIAL=This is a trial. \n');
    // A check that cannot get in has one too, one at a time, held back by no other, and it is closed the same way.
    const shut = { number: 9, title: stepOf('shut').env.TITLE };
    assert.deepEqual([told([], 'shut'), told([other, mine], 'shut'), told([shut], 'shut')], [['repos/o/r/issues'], ['repos/o/r/issues'], []]);
    assert.equal(stepOf('answers').env.SHUT, shut.title);
    assert.deepEqual(told([other, shut], 'answers'), ['repos/o/r/issues/9/comments -f body=Pentad answers again.', '-X PATCH repos/o/r/issues/9 -f state=closed']);
    assert.deepEqual([told([], 'answers'), told([other], 'answers'), told([other, mine], 'answers')], [[], [], ['repos/o/r/issues/7/comments -f body=Pentad answers again.', '-X PATCH repos/o/r/issues/7 -f state=closed']]);
  } finally { fs.rmSync(bin, { recursive: true }); }
});
test('Access is checked before the migrations, and they run before the code', () => {
  const text = fs.readFileSync(path.join(dir, '../../scripts/cloudflare/deploy.sh'), 'utf8').replace(/^#.*$/gm, '');
  const at = ['prepare_deploy.mjs', 'migrations apply', 'wrangler deploy ', 'gate_access', 'gate_health'].map(s => text.indexOf(s));
  assert.ok(at.every((n, k) => n > 0 && (k === 0 || n > at[k - 1])));
});
test('whatever makes a new version live puts it on record: a deploy, provision, new keys and a rollback, and nothing else does', () => {
  const keeps = (text, step, t) => new RegExp(`if: always\\(\\) && steps\\.${step}\\.outputs\\.live-${t}\\n +uses: actions/upload-artifact@\\S+ .*\\n +with:\\n +name: \\$\\{\\{ steps\\.${step}\\.outputs\\.live-${t} \\}\\}\\n(?: +.*\\n)*? +retention-days: 90\\n`).test(text);
  const deploy = job('ci.yml', 'deploy');
  assert.ok(keeps(deploy, 'preview', 'preview') && keeps(deploy, 'production', 'production'));
  for (const [f, step] of [['rollback.yml', 'back'], ['provision.yml', 'after'], ['copy-keys.yml', 'after']]) for (const t of ['preview', 'production']) assert.ok(keeps(flow(f), step, t), `${f} ${t}`);
  assert.deepEqual(flows.filter(([, text]) => /outputs\.live-/.test(code(text))).map(([f]) => f).sort(), [...MAKERS].sort());
  // Provision records only what was ours before it began.
  assert.ok(flow('provision.yml').indexOf('live.mjs before') < flow('provision.yml').indexOf('provision.mjs'));
  assert.doesNotMatch(flow('provision.yml'), /continue-on-error/); // a look that failed stops it
  for (const [name, out] of [['FOREIGN', 'foreign'], ['ON_RECORD', 'on_record']]) assert.match(flow('provision.yml'), new RegExp(`\\n +${name}: \\$\\{\\{ steps\\.before\\.outputs\\.${out} \\}\\}\\n`));
  assert.match(flow('provision.yml'), /if: always\(\) && steps\.before\.outputs\.ours && steps\.provision\.outcome != 'skipped'\n/);
});
test('the hourly look: on main, off the hour, never in the way of a deploy, and the nightly run says when it has stopped', () => {
  const live = flow(LOOK);
  assert.match(live, /cron: '23 \* \* \* \*'/);
  // After a merge, or a deploy by hand, that went through as well, and after nothing else of ci's: a pull request from a branch called main is no merge.
  assert.match(live, /\n {2}workflow_run:\n {4}workflows: \[ci\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n/);
  const counts = `(github.event_name != 'workflow_run' || contains(fromJSON('["push", "workflow_dispatch"]'), github.event.workflow_run.event) && github.event.workflow_run.conclusion == 'success')`;
  assert.ok(job(LOOK, 'look').includes(`    if: github.event_name == 'schedule' || github.ref_name == github.event.repository.default_branch && ${counts}\n`));
  // One that doesn't count takes no look's place in the queue.
  assert.ok(live.includes(`\n  group: \${{ ${counts} && 'live-version' || format('no-look-{0}', github.run_id) }}\n  cancel-in-progress: false\n`));
  assert.doesNotMatch(code(live), /workflow_run\.head|\bref: /); // nothing of that run is fetched
  assert.deepEqual(flows.filter(([, text]) => /^ {2}workflow_run:/m.test(code(text))).map(([f]) => f), ['hourly.yml', LOOK]);
  assert.doesNotMatch(flow('hourly.yml'), /workflow_run\.head|\bref: /);
  // The key goes to these two steps and to no other; the second asks nothing of a version that is not ours.
  const keyed = job(LOOK, 'look').split(/\n {6}- /).filter(s => /secrets\./.test(s));
  assert.deepEqual(keyed.map(s => /\n +run: (.*)\n/.exec(s)[1]), ['node scripts/cloudflare/live.mjs look', 'node scripts/needs_you.mjs']);
  assert.match(keyed[1], /if: \$\{\{ always\(\) && steps\.look\.outputs\.foreign != 'true' \}\}/);
  // Production is told only of a look that ended well.
  assert.match(keyed[1], /LOOK_WELL: \$\{\{ steps\.look\.outcome == 'success' \}\}/);
  // What the public issue says is fixed here: nothing of what was found can get into it.
  assert.doesNotMatch(job(LOOK, 'issue').replace(/\n +(?:- )?if: .*/g, ''), /needs\.look|outputs\./);
  // Last in the quick checks: red there, it stops none of the night's other tests.
  assert.match(job('ci.yml', 'quick'), /if: github\.event_name == 'schedule' \|\| inputs\.deploy == 'night'\n +run: node scripts\/cloudflare\/live\.mjs fresh\n +env:\n +GITHUB_TOKEN: .*\n*$/);
  assert.doesNotMatch(job('ci.yml', 'lanes'), /live\.mjs/);
});
test('the whole dress rehearsal plays once a night, without a key, a write or a deploy, and no merge waits for it', () => {
  const night = job('ci.yml', 'rehearsal');
  assert.match(night, /\n {4}if: github\.event_name == 'schedule' \|\| inputs\.deploy == 'night'\n/);
  assert.match(night, /\n +- run: pnpm run gate:rehearsal\n*$/);
  assert.doesNotMatch(night, /secrets\.|environment:|permissions:|continue-on-error/);
  for (const name of ['gate-result', 'build', 'deploy', 'proved']) assert.doesNotMatch(job('ci.yml', name), /needs:.*rehearsal/);
});
test('whatever changes the running Workers goes one after another, and none that waits is pushed out', () => {
  const inGroup = flows.filter(([, text]) => /^ *group: deploy$/m.test(text)).map(([f]) => f).sort();
  assert.deepEqual(inGroup, ['check-deploy-token.yml', 'ci.yml', 'copy-keys.yml', 'provision.yml', 'rollback.yml']);
  for (const f of inGroup) assert.match(flows.find(([g]) => g === f)[1], /^( *)group: deploy\n\1cancel-in-progress: false\n\1queue: max(?: #.*)?$/m, f);
});

test('copy-keys: by hand and on main, with the deploy token and the providers\' keys alone, and only where what is live is ours', () => {
  const text = flow('copy-keys.yml');
  assert.match(text, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}during_evening:\n(?: {8}.+\n)+permissions:/m);
  assert.match(text, /\n {4}if: github\.ref_name == github\.event\.repository\.default_branch\n/);
  assert.deepEqual([...new Set([...text.matchAll(/secrets\.(\w+)/g)].map(m => m[1]))].sort(), ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', ...KEYS].sort());
  assert.ok(text.indexOf('live.mjs before') < text.indexOf('copy_keys.mjs') && text.indexOf('copy_keys.mjs') < text.indexOf('live.mjs record $OURS'));
  assert.match(text, /\n +OURS: \$\{\{ steps\.before\.outputs\.ours \}\}\n/);
  assert.match(text, /if: always\(\) && steps\.before\.outputs\.ours && steps\.copy\.outcome != 'skipped'\n/);
  assert.doesNotMatch(text, /continue-on-error/);
});
test('provisioning is only ever started by hand', () => assert.match(flow('provision.yml'), /^on:\n {2}workflow_dispatch:\n(?: {4}.*\n)+permissions/m));
test('a pull request is checked against main only, and again when it is moved there', () => {
  const on = flow('ci.yml').slice(0, flow('ci.yml').indexOf('\n  push:'));
  assert.match(on, /pull_request:\n\s+branches: \[main\]\n\s+types: \[[^\]]*\bedited\b[^\]]*\]/);
});

test('the merge queue is checked, migrations included, under the same name', () => {
  assert.match(flow('ci.yml'), /\n {2}merge_group:\n {4}types: \[checks_requested\]\n/);
  const step = job('ci.yml', 'quick').split(/\n {6}- /).find(s => s.includes('DBS-001'));
  assert.match(step, /if: github\.event_name == 'pull_request' \|\| github\.event_name == 'merge_group'\n/);
  assert.match(step, /run: git diff --exit-code --diff-filter=MDRT "\$BASE" HEAD -- packages\/db\/migrations\n/);
  assert.match(step, /BASE: \$\{\{ github\.event_name == 'pull_request' && 'HEAD\^1' \|\| github\.event\.merge_group\.base_sha \}\}/);
});

/** Works an expression of a workflow out for an event, as GitHub does for what is used here. */
const work = (expression, github) => Function('github', 'format', `return ${expression.replace(/github((?:\.\w+)+)/g, (_, p) => `github${p.replaceAll('.', '?.')}`)}`)(github, (text, ...v) => text.replace(/\{(\d)\}/g, (_, k) => v[k]));
const EVENTS = (() => {
  const pr = (action, draft, changes, sha = 'aaa', run_id = 1) => ({ run_id, event_name: 'pull_request', event: { action, changes, pull_request: { number: 7, draft, head: { sha } } } });
  return { push: pr('synchronize', false), ready: pr('ready_for_review', false, undefined, 'aaa', 2), next: pr('synchronize', false, undefined, 'bbb', 3), moved: pr('edited', false, { base: { ref: { from: 'x' } } }, 'aaa', 4), text: pr('edited', false, { body: { from: 'x' } }, 'aaa', 5), draft: pr('opened', true, undefined, 'aaa', 6), draftText: pr('edited', true, { title: {} }, 'aaa', 7), main: { run_id: 8, event_name: 'push', event: {} }, queue: { run_id: 9, event_name: 'merge_group', event: { action: 'checks_requested', merge_group: {} } } };
})();
const each = expression => Object.fromEntries(Object.entries(EVENTS).map(([name, e]) => [name, work(expression, e)]));

test('no run is cancelled; two on the same commit follow each other, and every other one is on its own', () => {
  const [, group, cancel] = /\nconcurrency:\n(?: +#.*\n)* {2}group: ci-\$\{\{ (.*) \}\}\n {2}cancel-in-progress: (.*)\n/.exec(flow('ci.yml'));
  assert.equal(cancel, 'false');
  assert.deepEqual(each(group), { push: '7-aaa', ready: '7-aaa', next: '7-bbb', moved: '7-aaa', text: '7-aaa', draft: 6, draftText: 7, main: 8, queue: 9 });
});

test('a draft tests nothing and never reports under the name a merge waits for; everything else tests and reports, an edit of the text too', () => {
  const result = job('ci.yml', 'gate-result'), one = (text, re) => re.exec(text)[1];
  assert.deepEqual(each(one(result, /\n {4}name: \$\{\{ (.*) \}\}\n/)), { push: 'gate-result', ready: 'gate-result', next: 'gate-result', moved: 'gate-result', text: 'gate-result', draft: 'draft, nothing tested', draftText: 'draft, nothing tested', main: 'gate-result', queue: 'gate-result' });
  assert.match(result, /\n {4}if: always\(\)\n/); // skipped would count as passed
  assert.match(result, /DRAFT: \$\{\{ github\.event\.pull_request\.draft/);
  assert.match(result, /\n {6}- run: node scripts\/gate_result\.mjs\n/); // whatever the event
  for (const name of ['lanes', 'quick']) { const runs = each(one(job('ci.yml', name), /\n {4}if: \$\{\{ (.*) \}\}\n/)); assert.deepEqual(Object.keys(runs).filter(k => !runs[k]), ['draft', 'draftText'], name); }
});

test('exactly one job in all workflows reports as gate-result, and it is in ci.yml', () => {
  const reports = (f, text) => {
    const jobs = code(text).split(/\njobs:\n/)[1] ?? '';
    return jobs.split(/^ {2}(?=[\w-]+:\s*$)/m).filter(b => b.trim()).map(b => ({ f, id: /^([\w-]+):/.exec(b)[1], name: /^ {4}name: (.+)$/m.exec(b)?.[1] })).filter(j => (j.name ?? j.id).includes('gate-result'));
  };
  const found = all => all.flatMap(([f, text]) => reports(f, text)).map(({ f, id }) => `${f} ${id}`);
  assert.deepEqual(found(flows), ['ci.yml gate-result']);
  // A second one under another id, or in another file, is caught.
  const more = 'name: x\non: push\njobs:\n  a:\n    name: gate-result\n    runs-on: x\n  gate-result:\n    runs-on: x\n  b:\n    name: b\n    runs-on: x\n';
  assert.deepEqual(found([...flows, ['more.yml', more]]), ['ci.yml gate-result', 'more.yml a', 'more.yml gate-result']);
});
