#!/usr/bin/env node
// Secrets scan (SEC-002): key-shaped strings in the working tree, then in every line any commit ever added, because a
// key removed later is still public. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { RULES } from './secret_rules.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', '.wrangler', 'coverage', 'playwright-report', 'test-results']);
const SKIP_FILE = /\.(png|jpg|jpeg|gif|webp|woff2?|ttf|otf|ico|pdf|zip|gz)$/i;
const hits = [];
const walk = dir => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (SKIP_FILE.test(e.name) || fs.statSync(p).size > 2_000_000) continue;
    if (/^\.env(\..+)?$/.test(e.name) && e.name !== '.env.example') { hits.push(`${path.relative(root, p)}: an env file is in the tree; it must be gitignored and never committed`); continue; }
    if (e.name === '.dev.vars') { hits.push(`${path.relative(root, p)}: .dev.vars is in the tree; it must be gitignored and never committed`); continue; }
    fs.readFileSync(p, 'utf8').split('\n').forEach((line, n) => {
      for (const [name, re] of RULES) if (re.test(line)) hits.push(`${path.relative(root, p)}:${n + 1}: looks like a ${name}`);
    });
  }
};
walk(root);

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
if (git('rev-parse', '--is-shallow-repository').trim() === 'true') hits.push('the history is not all here, so it cannot be scanned: fetch it in full');
let commit = '', file = '';
for (const line of git('log', '-p', '--all', '--no-color', '--no-ext-diff', '--format=commit %h').split('\n')) {
  if (line.startsWith('commit ')) commit = line.slice(7);
  else if (line.startsWith('+++ ')) file = line.slice(6);
  else if (line.startsWith('+')) for (const [name, re] of RULES) if (re.test(line)) hits.push(`commit ${commit}, ${file}: looks like a ${name}`);
}
if (hits.length) { console.error(`secrets scan FAILED (${hits.length}):`); for (const h of hits) console.error('  - ' + h); process.exit(1); }
console.log('secrets scan passed: no key-shaped strings in the working tree or the history');
