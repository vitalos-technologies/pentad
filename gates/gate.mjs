#!/usr/bin/env node
// Gate runner: `make gate PHASE=n` runs gates/phase-n.yaml, locally and in CI, with identical checks.
// Gate files are YAML written in its JSON form (so this runner needs no dependency); lines starting with # are comments.
// Each check is either:
//   { "name": "...", "run": "<shell command>" }        passes when the command exits 0
//   { "name": "...", "evidence": "<key>" }             passes when PROGRESS.md has a line "evidence: <key> <link or note>"
// Thresholds are exported to every command as GATE_<KEY> so tests read the same numbers the gate file holds.
// The build agent never edits a threshold (CLAUDE.md section 2, step 5): a change is a reviewed diff the Owner approved.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const phase = process.argv[2];
if (!/^\d+$/.test(phase || '')) { console.error('usage: gate.mjs <phase number>'); process.exit(2); }
const file = path.join(process.env.GATES_DIR || here, `phase-${phase}.yaml`);
if (!fs.existsSync(file)) { console.error(`no gate file: ${file}`); process.exit(2); }

/** Only the two checks that ask Cloudflare get its keys. */
const envFor = (run, all) => (/^pnpm run gate:(health|access)$/.test(run) ? all : Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith('CLOUDFLARE_'))));

const spec = JSON.parse(fs.readFileSync(file, 'utf8').split('\n').filter(l => !l.trim().startsWith('#')).join('\n'));
const env = { ...process.env };
for (const [k, v] of Object.entries(spec.thresholds || {})) env[`GATE_${k.toUpperCase()}`] = String(v);
const progress = fs.existsSync(path.join(root, 'PROGRESS.md')) ? fs.readFileSync(path.join(root, 'PROGRESS.md'), 'utf8') : '';

console.log(`== Gate for phase ${spec.phase}: ${spec.name}`);
const failed = [];
for (const c of spec.checks) {
  const t0 = Date.now();
  let ok;
  if (c.evidence) {
    ok = new RegExp(`^\\s*[-*]?\\s*evidence: ${c.evidence}\\b.+`, 'm').test(progress);
    if (!ok) console.log(`   needs a line in PROGRESS.md: "evidence: ${c.evidence} <link or note>"`);
  } else {
    ok = spawnSync(c.run, { shell: true, stdio: 'inherit', cwd: root, env: envFor(c.run, env) }).status === 0;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  if (!ok) failed.push(c.name);
}
if (spec.owner_stop) console.log(`\nOwner stop after this gate: ${spec.owner_stop}`);
if (failed.length) { console.error(`\nGATE FAILED: ${failed.length} of ${spec.checks.length}\n  - ${failed.join('\n  - ')}`); process.exit(1); }
console.log(`\nGATE PASSED: ${spec.checks.length} checks`);
