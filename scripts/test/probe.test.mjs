// The probe (BRK-050) places orders on the paper account and does not go through the lock in the Worker. So nothing in this repository may
// start it: whoever wants it to run with the keys changes this test, in a pull request that everybody sees, after the Owner's own go.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..'), files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
/** Whatever can start a command: workflows and actions, package scripts, make, the repository's scripts, the gates, the agents' settings. */
const STARTS = /^\.github\/|(^|\/)package\.json$|(^|\/)(GNU)?[Mm]akefile$|\.mk$|\.sh$|^scripts\/|^gates\/|^\.claude\/|^\.pulse\/bin\//;
const NAMES = /broker\/probe\b|\bprobe\.(ts|js|mjs)\b|PROBE_PAPER_ACCOUNT/;

test('nothing starts the probe: no workflow, package script, make line, script or gate names it or its switch', () => {
  const looked = files.filter(f => STARTS.test(f) && f !== 'scripts/test/probe.test.mjs');
  for (const must of ['.github/workflows/ci.yml', 'package.json', 'services/worker/package.json', 'Makefile', 'gates/phase-5.yaml']) assert.ok(looked.includes(must), must);
  assert.deepEqual(looked.filter(f => NAMES.test(fs.readFileSync(path.join(root, f), 'utf8'))), []);
  assert.ok(files.includes('services/worker/test/broker/probe.ts'), 'the probe has moved: name its new place here');
  for (const line of ['node services/worker/test/broker/probe.ts run', 'cd services/worker/test/broker && node probe.ts run', 'PROBE_PAPER_ACCOUNT: yes']) assert.match(line, NAMES);
});
