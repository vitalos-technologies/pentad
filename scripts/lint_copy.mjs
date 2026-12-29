#!/usr/bin/env node
// Copy lint: fails when a banned word appears in anything the Owner reads (CLAUDE.md section 5, CMP-002): the demo
// fixture, the design reference, the screen specs' copy, the notification wording, and the code that writes text for him.
//   node scripts/lint_copy.mjs [folder]     default: this repository
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bannedIn, plain } from './copy_rules.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, '..'));
const cfg = fs.readFileSync(path.join(here, 'banned_words.yaml'), 'utf8');
const list = key => {
  const out = [];
  let on = false;
  for (const line of cfg.split('\n')) {
    if (/^\S/.test(line)) on = line.startsWith(key + ':');
    else if (on) { const m = line.match(/^\s*-\s*"(.+)"\s*$/); if (m) out.push(m[1]); }
  }
  return out;
};
const banned = list('banned');
const allowed = list('allowed_phrases');
if (!banned.length) { console.error('no banned words loaded'); process.exit(1); }

const SOURCES = ['packages/shared/fixtures/demo.json', 'packages/shared/demo.ts', 'packages/shared/schemas', 'packages/core/src', 'design/reference/src/screens.mjs', 'design/states.md', 'design/screens', 'docs/62-alerts-and-notifications.md', 'apps/web/src', 'apps/web/index.html', 'services/worker/src'];
const files = [];
const add = p => {
  const full = path.join(root, p);
  if (!fs.existsSync(full)) return;
  if (fs.statSync(full).isDirectory()) for (const e of fs.readdirSync(full)) add(path.join(p, e));
  else if (/\.(json|mjs|md|ts|tsx|txt|html)$/.test(p)) files.push(p);
};
SOURCES.forEach(add);

if (!files.length) { console.error('no files to check'); process.exit(1); }

let hits = 0;
for (const f of files) {
  const text = plain(fs.readFileSync(path.join(root, f), 'utf8'));
  for (const { word, line } of bannedIn(text, banned, allowed)) { hits++; console.error(`${f}:${line}: banned "${word}": ${text.split('\n')[line - 1].trim().slice(0, 100)}`); }
}
if (hits) { console.error(`\ncopy lint FAILED: ${hits} hit(s)`); process.exit(1); }
console.log(`copy lint passed (${files.length} files, ${banned.length} banned words, ${allowed.length} allowed phrases)`);
