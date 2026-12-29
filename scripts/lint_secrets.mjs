#!/usr/bin/env node
// Secrets scan (SEC-002): keys and email addresses in every file git holds or would add, then in every line any commit
// ever added, every commit message and every author's address, because what is removed later is still public. Ignored files, such as .env.local, are where secrets belong
// and are not read. No dependencies. It names the place, never the value.
//   node scripts/lint_secrets.mjs [folder]     default: this repository
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { givesAway } from './secret_rules.mjs';

const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
// The fonts' licences must name their authors; the lockfile is made of hashes of public packages.
const SKIP = /\.(png|jpg|jpeg|gif|webp|woff2?|ttf|otf|ico|pdf|zip|gz)$|(^|\/)LICENSE[^/]*$|^pnpm-lock\.yaml$/i;
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
const hits = [];

const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(f => f && fs.existsSync(path.join(root, f)));
for (const f of new Set(files)) {
  const name = path.basename(f);
  if ((/^\.env(\..+)?$/.test(name) && name !== '.env.example') || name.startsWith('.dev.vars')) hits.push(`${f}: this file holds secrets and must be gitignored`);
  if (SKIP.test(f) || !fs.statSync(path.join(root, f)).isFile()) continue;
  fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((line, n) => {
    const what = givesAway(line);
    if (what) hits.push(`${f}:${n + 1}: looks like a ${what}`);
  });
}

if (git('rev-parse', '--is-shallow-repository').trim() === 'true') hits.push('the history is not all here, so it cannot be scanned: fetch it in full');
let commit = '', file = '';
for (const line of git('log', '-p', '--all', '--diff-merges=separate', '--no-color', '--no-ext-diff', '--format=commit %h').split('\n')) {
  if (line.startsWith('commit ')) commit = line.slice(7);
  else if (line.startsWith('+++ ')) file = line.slice(6);
  else if (line.startsWith('+') && !SKIP.test(file)) {
    const what = givesAway(line.slice(1));
    if (what) hits.push(`commit ${commit}, ${file}: looks like a ${what}`);
  }
}
for (const entry of git('log', '--all', '-z', '--format=%h%n%ae%n%ce%n%B').split('\0').filter(Boolean)) {
  const [id, ...lines] = entry.split('\n');
  lines.forEach((line, n) => {
    const what = givesAway(line);
    if (what) hits.push(`commit ${id}, ${n < 2 ? 'its author or committer' : 'its message'}: looks like a ${what}`);
  });
}
if (hits.length) { console.error(`secrets scan FAILED (${hits.length}):`); for (const h of hits) console.error('  - ' + h); process.exit(1); }
console.log(`secrets scan passed: ${files.length} files and the whole history`);
