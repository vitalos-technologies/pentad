#!/usr/bin/env node
// Runs every *.test.ts under packages/core in three time zones (TST-002) and holds line coverage at the gate's floor (TST-008).
// Finding no tests is a failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(process.argv[2] ?? path.join(root, 'packages/core'));
const tests = fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.test.ts') && !f.includes('node_modules')).map(f => path.join(dir, f));
if (!tests.length) { console.error(`no tests found under ${dir}`); process.exit(1); }
const floor = Number(process.env.GATE_CORE_COVERAGE_MIN_PCT || 95);
for (const TZ of ['Europe/London', 'America/Los_Angeles', 'Pacific/Auckland']) {
  const last = TZ === 'Pacific/Auckland';
  const args = ['--test', '--test-reporter=dot', ...(last ? ['--test-reporter-destination=stdout', '--experimental-test-coverage', `--test-coverage-lines=${floor}`, `--test-coverage-include=${dir}/src/**`] : []), ...tests];
  if (last) args.splice(1, 1, '--test-reporter=spec');
  console.log(`\npackages/core with TZ=${TZ}`);
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, TZ } });
  if (status !== 0) process.exit(status ?? 1);
}
