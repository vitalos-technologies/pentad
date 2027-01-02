#!/usr/bin/env node
// Writes COMPLETION.md from the requirement lines in the specs, so the checklist can never drift from them.
// A requirement line looks like:   - **ENG-012** · P3 · The fact sheet builder ...
// Ticks and their evidence already in COMPLETION.md are kept.
//   node scripts/gen_completion.mjs           write the file
//   node scripts/gen_completion.mjs --check   exit 1 if the file is out of date
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LINE = /^\s*- \*\*([A-Z]{3}-\d{3})\*\* · P(\d{1,2}) · (.+)$/;
const PHASES = ['Foundations', 'Data', 'Technicals, Discover and replay', 'Research agents', 'Manager, risk gate and journal', 'Alpaca paper pipeline', 'The app', 'Alerts and phone approvals', 'Ops', 'Paper launch', 'Live gate', 'Thirty more screens', null, 'The Intelligence Engine'];

export function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

export function collect() {
  const reqs = [];
  for (const dir of ['docs', 'design']) {
    for (const file of walk(path.join(root, dir)).sort()) {
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, n) => {
        const m = line.match(LINE);
        if (m) reqs.push({ id: m[1], phase: Number(m[2]), text: m[3].trim(), file: path.relative(root, file), line: n + 1 });
      });
    }
  }
  return reqs;
}

const short = t => {
  const first = t.split(/(?<=[.;:])\s/)[0].replace(/[.;:]$/, '');
  return first.length > 118 ? first.slice(0, 115).trimEnd() + '...' : first;
};

export function render(reqs, kept = new Map()) {
  const out = ['# COMPLETION: one line per requirement', '',
    'Written by `scripts/gen_completion.mjs` from the requirement lines in `docs/` and `design/`. Do not edit the text of a',
    'line here: change the spec and regenerate. Tick a line (`[x]`) only when its test passes in CI, and add the commit or',
    'CI run after the tick, like this: `- [x] ENG-001 ... | run 1234567`.', '',
    'Rules: always work on the first unchecked line of the current phase; Owner items become needs-you issues and never',
    'block the list.', ''];
  for (let p = 0; p < PHASES.length; p++) {
    if (PHASES[p] === null) continue; // kept for work that isn't merged yet
    const rows = reqs.filter(r => r.phase === p).sort((a, b) => a.id.localeCompare(b.id));
    out.push(`## Phase ${p}: ${PHASES[p]}`, ''); // no count in the file: two changes that each add a line would clash in it
    for (const r of rows) {
      const k = kept.get(r.id);
      out.push(`- [${k ? 'x' : ' '}] ${r.id} ${short(r.text)} (\`${r.file}\`)${k ? ` | ${k}` : ''}`);
    }
    out.push('');
  }
  return out.join('\n');
}

/** Ticks without evidence: each needs the CI run or the commit in which its test passed. */
export const badTicks = text => text.split('\n').filter(l => /^\s*[-*] \[x\]/i.test(l) && !/^- \[x\] [A-Z]{3}-\d{3} .* \| (run \d{8,}|[0-9a-f]{7,40})$/.test(l)).map(l => l.trim().slice(0, 40));

export function keptTicks() {
  const kept = new Map();
  const file = path.join(root, 'COMPLETION.md');
  if (!fs.existsSync(file)) return kept;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^- \[x\] ([A-Z]{3}-\d{3}) .*?(?: \| (.+))?$/);
    if (m) kept.set(m[1], m[2] || 'ticked');
  }
  return kept;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const reqs = collect();
  const text = render(reqs, keptTicks());
  const file = path.join(root, 'COMPLETION.md');
  if (process.argv.includes('--check')) {
    const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (now !== text) { console.error('COMPLETION.md is out of date: run `make gen-completion`'); process.exit(1); }
    console.log(`COMPLETION.md is up to date (${reqs.length} requirements)`);
  } else {
    fs.writeFileSync(file, text);
    console.log(`wrote COMPLETION.md (${reqs.length} requirements)`);
  }
}
