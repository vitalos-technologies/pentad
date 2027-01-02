#!/usr/bin/env node
// Runs the newsroom's trial for a public log (ADR-013, INT-079), in .github/workflows/newsroom-live.yml. A green one is printed as it is: every article in it is about something invented. Of a red one the log
// says only that, and what it cost. All answers, and what came of each draft, go into one file in either case, which only the holders of a private key can read (scripts/private_run.mjs says how).
//   node scripts/newsroom_run.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seal } from './private_run.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TRIAL = ['node', 'services/worker/test/intel/newsroom/trial.ts', 'live'];

/** The exit code and what may be said in public. The command gets the file it writes its answers to as its last word. */
export function privately([command, ...args], { certificates, sealed }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'newsroom-')), file = path.join(dir, 'answers.json');
  try {
    const { status, stdout, stderr, error } = spawnSync(command, [...args, file], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    const kept = seal(JSON.stringify({ status, error: error?.message, stdout, stderr, answers: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null }, null, 1), certificates, sealed), where = kept ? 'The answers are in the encrypted file of this run.' : 'The answers could not be encrypted, so they are not kept.';
    if (status === 0) return { status, say: `${stdout}${/^second set: not there yet/m.test(stdout) ? 'green as a rehearsal only, and red for switching on.' : 'green.'} ${where}\n` };
    const waits = /^waiting: .*$/m.exec(stderr)?.[0], cost = /^spent \$[\d.]+ of at most \$[\d.]+$/m.exec(stdout)?.[0];
    return { status: 1, say: `${[waits ?? 'red.', cost, where].filter(Boolean).join('\n')}\n` };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { status, say } = privately(TRIAL, { certificates: ['live-run.pem', 'live-run-2.pem'].map(f => path.join(root, '.github', f)), sealed: path.join(root, 'live-run.cms') });
  process.stdout.write(say);
  process.exitCode = status;
}
