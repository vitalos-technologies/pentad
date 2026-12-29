#!/usr/bin/env node
// Copy lint: fails when a banned word appears in anything the Owner reads (CLAUDE.md section 5, CMP-002).
// Sources today: the demo fixture, the design reference, the screen specs' copy and the notification wording.
// The agent prompts join when they exist.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = fs.readFileSync(path.join(root, 'scripts/banned_words.yaml'), 'utf8');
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

const SOURCES = ['packages/shared/fixtures/demo.json', 'design/reference/src/screens.mjs', 'design/states.md', 'design/screens', 'docs/62-alerts-and-notifications.md', 'apps/web/src', 'apps/web/index.html', 'services/worker/src', 'services/worker/src/agents/prompts'];
const files = [];
const add = p => {
  const full = path.join(root, p);
  if (!fs.existsSync(full)) return;
  if (fs.statSync(full).isDirectory()) for (const e of fs.readdirSync(full)) add(path.join(p, e));
  else if (/\.(json|mjs|md|ts|tsx|txt|html)$/.test(p)) files.push(p);
};
SOURCES.forEach(add);

let hits = 0;
for (const f of files) {
  let text = fs.readFileSync(path.join(root, f), 'utf8');
  for (const a of allowed) text = text.split(a).join(' ');
  text.split('\n').forEach((line, n) => {
    for (const w of banned) {
      const re = new RegExp(`(^|[^A-Za-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z]|$)`, 'i');
      if (re.test(line)) { hits++; console.error(`${f}:${n + 1}: banned "${w}": ${line.trim().slice(0, 100)}`); }
    }
  });
}
if (hits) { console.error(`\ncopy lint FAILED: ${hits} hit(s)`); process.exit(1); }
console.log(`copy lint passed (${files.length} files, ${banned.length} banned words, ${allowed.length} allowed phrases)`);
