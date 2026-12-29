#!/usr/bin/env node
// Runs packages/core's tests in three time zones (TST-002) and holds line coverage at the gate's floor (TST-008).
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const floor = Number(process.env.GATE_CORE_COVERAGE_MIN_PCT || 95);
for (const TZ of ['Europe/London', 'America/Los_Angeles', 'Pacific/Auckland']) {
  const last = TZ === 'Pacific/Auckland';
  const args = ['--test', '--test-reporter=dot', ...(last ? ['--test-reporter-destination=stdout', '--experimental-test-coverage', `--test-coverage-lines=${floor}`, '--test-coverage-include=packages/core/src/**'] : []), 'packages/core/test/*.test.ts'];
  if (last) args.splice(1, 1, '--test-reporter=spec');
  console.log(`\npackages/core with TZ=${TZ}`);
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, TZ } });
  if (status !== 0) process.exit(status ?? 1);
}
