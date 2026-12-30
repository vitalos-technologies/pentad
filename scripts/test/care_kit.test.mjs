// The care kit (ADR-017): what its workflow may do, and what the weekly report counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const flows = path.join(root, '.github/workflows');
const code = f => fs.readFileSync(path.join(flows, f), 'utf8').split('\n').filter(l => !l.trim().startsWith('#')).join('\n');
const jobs = text => text.slice(text.search(/^jobs:/m)).split(/^(?= {2}[\w-]+:$)/m).slice(1);

test('no workflow names a Claude token: any branch here could read it', () => {
  for (const f of fs.readdirSync(flows)) assert.doesNotMatch(code(f), /CLAUDE_CODE_OAUTH_TOKEN/, f);
});
test('weekly-care.yml: it holds no secret, and no expression is put into a shell script', () => {
  const f = 'weekly-care.yml';
  for (const job of jobs(code(f))) {
    assert.match(job, /\n {4}permissions:\n/);
    assert.doesNotMatch(job, /secrets\./);
  }
  const scripts = [...code(f).matchAll(/^( *)(?:- )?run: (?:\|\n((?:\1 +.*\n|\n)*)|(.*))/gm)].map(m => m[2] ?? m[3]);
  assert.ok(scripts.length > 2);
  for (const s of scripts) assert.doesNotMatch(s, /\$\{\{/);
  assert.doesNotMatch(code(f), /pull_request\.(title|body|head\.(ref|label))|head_ref/);
  const issue = jobs(code(f)).find(j => j.startsWith('  issue:'));
  assert.doesNotMatch(issue, /uses:|npm|make |python3|node |== 'pull_request'/, 'the job that may write runs nothing but gh');
  assert.doesNotMatch(issue, /outputs\.(?!text )/, 'the other job hands over its text and nothing else');
  assert.match(issue, /github\.event_name == 'schedule' \|\|\n\s+\(github\.event_name == 'workflow_dispatch' && github\.ref_name == github\.event\.repository\.default_branch\)/);
});

// --- the weekly report, with a `gh` that answers from a list

test('a test that is red and green on one commit is flaky; a fork is never read; a slow run is named', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'care-'));
  const job = (id, name, head_sha, conclusion, minutes = 1) => ({ id, name, head_sha, run_attempt: 1, conclusion, started_at: '2026-12-29T10:00:00Z', completed_at: `2026-12-29T10:0${minutes}:00Z`, html_url: `https://example.com/${id}` });
  const answers = {
    '/runs?created': [[1, 'acme/app', 'failure'], [2, 'acme/app', 'success'], [3, 'stranger/app', 'failure']].map(([id, from, conclusion]) => ({ id, from, conclusion, run_attempt: 1 })),
    'runs/1/jobs': [job(11, 'Worker tests', 's1', 'failure'), job(12, 'lint', 's1', 'failure')],
    'runs/2/jobs': [job(21, 'Worker tests', 's1', 'success', 7), job(22, 'lint', 's2', 'success')],
  };
  const log = '2026-12-29T10:00:01.1Z \u001b[31m FAIL \u001b[39m test/api.test.ts > orders > one\n2026-12-29T10:00:01.2Z not ok 3 - in Node\n2026-12-29T10:00:01.2Z not ok 4 - a ` tick, @someone and -->\n2026-12-29T10:00:01.2Z ✖ in the other report (1.5ms)\n';
  fs.writeFileSync(path.join(tmp, 'gh'), `#!/usr/bin/env node
const url = process.argv.find(a => a.startsWith('repos/'));
if (url.endsWith('jobs/11/logs')) { process.stdout.write(${JSON.stringify(log)}); process.exit(0); }
const key = Object.keys(${JSON.stringify(answers)}).find(k => url.includes(k));
if (!key) { console.error('not expected: ' + url); process.exit(1); }
for (const x of ${JSON.stringify(answers)}[key]) console.log(JSON.stringify(x));
`, { mode: 0o755 });
  const care = (...args) => execFileSync('python3', [path.join(root, 'scripts/weekly_care.py'), ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${tmp}:${process.env.PATH}`, GITHUB_REPOSITORY: 'acme/app', CARE_OUT: path.join(tmp, 'out') } });
  try {
    const said = care('tests');
    assert.match(said, /^tests: 4 tests in 1 red jobs .*\(of 2 red jobs, in 2 runs\)$/m);
    assert.match(said, /`test\/api\.test\.ts > orders > one`; `in Node`; `a ' tick, @someone and -->`; `in the other report`$/m);
    assert.match(said, /^ci-times: 1 of 1 green runs took longer than the 5 minutes allowed/m);
    const first = care('report');
    assert.match(first, /\| \*\*Unused code\*\* \| failed \|/);
    fs.writeFileSync(path.join(tmp, 'before.md'), first);
    assert.match(care('report', path.join(tmp, 'before.md')), /\| \*\*Flaky tests\*\* \| look \| (4 tests in [^|]+) \| \1 \|/);
  } finally { fs.rmSync(tmp, { recursive: true }); }
});

test('the first report of a month names the monthly chores and says whether the central banks\' dates are there; the others do not', () => {
  const says = (day, dates) => execFileSync('python3', ['-c', `
import json, sys, tempfile
from datetime import datetime
from pathlib import Path
sys.path.insert(0, 'scripts')
import weekly_care as w
w.ROOT = Path(tempfile.mkdtemp())
(w.ROOT / 'config').mkdir()
(w.ROOT / 'config/economic-events.json').write_text(json.dumps({'fixed': [{'title': 'US interest rate decision', 'dates': json.loads(sys.argv[2])}]}))
print(w.report('', datetime.fromisoformat(sys.argv[1]), ''))`, day, JSON.stringify(dates)], { cwd: root, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.doesNotMatch(says('2027-03-08', []), /monthly chores/);
  const missing = /monthly chores too.*No dates to come in `config\/economic-events\.json` for: US interest rate decision\./, there = /monthly chores too.*dates are there\./;
  assert.match(says('2027-03-01', []), missing);
  assert.match(says('2027-03-01', ['2027-02-28']), missing);
  assert.match(says('2027-03-01', ['2027-03-17']), there);
  // In December it is next year's dates that are asked for.
  assert.match(says('2027-12-06', ['2027-12-15']), missing);
  assert.match(says('2027-12-06', ['2027-12-15', '2028-01-26']), there);
});

test('a tool that is not installed, or breaks, is never "nothing unused"', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'care-'));
  const care = answer => {
    fs.writeFileSync(path.join(tmp, 'node'), `#!/bin/sh\n${answer}\n`, { mode: 0o755 });
    return spawnSync('python3', [path.join(root, 'scripts/weekly_care.py'), 'unused-code'], { encoding: 'utf8', env: { ...process.env, PATH: `${tmp}:${process.env.PATH}`, CARE_OUT: path.join(tmp, 'out') } });
  };
  try {
    const gone = care('echo "Cannot find module" >&2; exit 1');
    assert.deepEqual([gone.status, gone.stdout], [1, '']);
    assert.match(gone.stderr, /knip did not run to its end/);
    assert.equal(fs.existsSync(path.join(tmp, 'out/unused-code.json')), false); // so the report says "failed"
    const broke = care('printf "Unused exports (2)\\na\\nb\\n"; exit 2');
    assert.deepEqual([broke.status, broke.stdout], [1, '']);
    assert.match(care('exit 0').stdout, /^unused-code: nothing unused$/m);
    assert.match(care('printf "Unused exports (2)\\na\\nb\\n"; exit 1').stdout, /^unused-code: 2 exports$/m);
  } finally { fs.rmSync(tmp, { recursive: true }); }
});
