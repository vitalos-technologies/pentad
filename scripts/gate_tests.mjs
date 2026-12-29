#!/usr/bin/env node
// Runs some of the Worker's tests as a gate and counts the ones that passed, because a filter that matches nothing is
// green in Vitest. As a command: gate_tests.mjs <test file> <name pattern>, which needs at least one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function runTests(file, pattern) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')), report = path.join(dir, 'report.json');
  const { status } = spawnSync('pnpm', ['--filter', '@pentad/worker', 'exec', 'vitest', 'run', file, ...(pattern ? ['-t', pattern] : []), '--reporter=json', `--outputFile=${report}`], { cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), stdio: 'inherit' });
  const passed = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')).numPassedTests : 0;
  fs.rmSync(dir, { recursive: true });
  return { ok: status === 0, passed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, pattern] = process.argv.slice(2);
  if (!file || !pattern) { console.error('usage: gate_tests.mjs <test file> <name pattern>'); process.exit(2); }
  const { ok, passed } = runTests(file, pattern);
  console.log(`${passed} tests passed in ${file}`);
  process.exit(ok && passed > 0 ? 0 : 1);
}
