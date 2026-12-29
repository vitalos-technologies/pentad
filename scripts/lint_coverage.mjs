#!/usr/bin/env node
// `make lint` really reads everything: each TypeScript file is linted with the typed rules, and each package that has any
// is type-checked. A new folder or package that nobody wired up is an error and not a silent pass.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts', '*.tsx', '*.mts'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => f && !/\.d\.m?ts$/.test(f) && fs.existsSync(path.join(root, f)));
const eslint = new ESLint({ cwd: root });
const problems = [];
for (const f of files) {
  const config = await eslint.calculateConfigForFile(path.join(root, f));
  if (!config?.rules?.['@typescript-eslint/no-floating-promises'] && !config?.rules?.['@typescript-eslint/no-explicit-any']) problems.push(`${f} is not linted: add its folder to eslint.config.js`);
}
for (const pkg of new Set(files.map(f => f.split('/').slice(0, 2).join('/')))) {
  const file = path.join(root, pkg, 'package.json');
  if (!fs.existsSync(file)) problems.push(`${pkg} has TypeScript but no package.json`);
  else if (!/\btsc\b/.test(JSON.parse(fs.readFileSync(file, 'utf8')).scripts?.typecheck ?? '')) problems.push(`${pkg} has no typecheck script`);
}
if (!files.length) problems.push('no TypeScript found at all');
if (problems.length) { for (const p of problems) console.error(p); process.exit(1); }
console.log(`${files.length} TypeScript files, all linted and type-checked`);
