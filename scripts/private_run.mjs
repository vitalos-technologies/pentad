#!/usr/bin/env node
// Runs a live red-team set for a public log (ADR-013). When it is green, its output is printed as it is. When it is red, the log says
// that and nothing of why; the output and the answers go into one file that only the holders of a private key can read.
//   node scripts/private_run.mjs [analyst]      in .github/workflows/agents-live.yml. The certificates are .github/live-run.pem (pt07) and live-run-2.pem (pentad-01)
// To read it, where the key is: openssl cms -decrypt -binary -inform DER -in live-run.cms -recip <your certificate> -inkey <your key>
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANALYST_PLANTS } from '../services/worker/test/agents/redteam/analyst-cases.ts';
import { PLANTS } from '../services/worker/test/agents/redteam/cases.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), AT = 'services/worker/test/agents/redteam';

export const COMMAND = ['node', `${AT}/run.ts`, 'live'];
/** Each set: how it is run, the file it writes its answers to, and how many plants it has. */
export const SETS = {
  'red-team': { command: COMMAND, answers: `${AT}/recorded.json`, asked: PLANTS.length },
  analyst: { command: ['node', `${AT}/analyst.ts`, 'live'], answers: `${AT}/analyst-recorded.json`, asked: ANALYST_PLANTS.length },
};

/** Encrypts a text to each of the certificates and writes it. False when that did not work: then nothing is left behind. */
export function seal(text, certificates, file) {
  const { status } = spawnSync('openssl', ['cms', '-encrypt', '-binary', '-aes-256-cbc', '-outform', 'DER', '-out', file, ...certificates.flatMap(c => ['-recip', c])], { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
  if (status !== 0) fs.rmSync(file, { force: true });
  return status === 0;
}

/** Runs a command and returns the exit code and what may be said in public. `answers` is the file the command writes its answers to. */
export function quietly([command, ...args], { asked, answers, certificates, sealed }) {
  fs.rmSync(sealed, { force: true });
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (status === 0) return { status, say: stdout + stderr };
  const all = JSON.stringify({ status, error: error?.message, stdout, stderr, answers: fs.existsSync(answers) ? fs.readFileSync(answers, 'utf8') : null }, null, 1);
  const kept = seal(all, certificates, sealed);
  return { status: 1, say: `red. The set has ${asked} plants. ${kept ? 'What came of it is in the encrypted file of this run' : 'What came of it could not be encrypted, so it is not kept'}: scripts/private_run.mjs\n` };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { command, answers, asked } = SETS[process.argv[2] ?? 'red-team'];
  const { status, say } = quietly(command, { asked, answers: path.join(root, answers), certificates: ['live-run.pem', 'live-run-2.pem'].map(f => path.join(root, '.github', f)), sealed: path.join(root, 'live-run.cms') });
  process.stdout.write(say);
  process.exitCode = status;
}
