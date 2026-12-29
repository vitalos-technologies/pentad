#!/usr/bin/env node
// Gate (Phase 3): the validator's table tests pass, and there are at least as many as the gate asks for.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const min = Number(process.env.GATE_VALIDATOR_CASES_MIN || 40);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validator-')), report = path.join(dir, 'report.json');
const { status } = spawnSync('pnpm', ['--filter', '@pentad/worker', 'exec', 'vitest', 'run', 'test/agents/validate.test.ts', '--reporter=json', `--outputFile=${report}`], { cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), stdio: 'inherit' });
const passed = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')).numPassedTests : 0;
fs.rmSync(dir, { recursive: true });
console.log(`${passed} validator tests passed; the gate needs ${min}`);
process.exit(status === 0 && passed >= min ? 0 : 1);
