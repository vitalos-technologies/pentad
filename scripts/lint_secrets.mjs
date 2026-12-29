#!/usr/bin/env node
// Secrets scan for the working tree (SEC-002). No dependencies, so it runs from the first commit.
// It looks for key-shaped strings in every text file that is not ignored. Phase 0 adds a history scan (gitleaks or the
// care kit's scanner) beside it; this check stays, because it is the one that runs with nothing installed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', '.wrangler', 'coverage', 'playwright-report', 'test-results']);
const SKIP_FILE = /\.(png|jpg|jpeg|gif|webp|woff2?|ttf|otf|ico|pdf|zip|gz)$/i;
const RULES = [
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['Alpaca key id', /\b(PK|AK|CK)[A-Z0-9]{18}\b/],
  ['Cloudflare API token in an assignment', /CLOUDFLARE_API_TOKEN\s*[=:]\s*["']?[A-Za-z0-9_-]{30,}/],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._-]{30,}/],
  ['secret-looking assignment', /\b[A-Z0-9_]*(SECRET|TOKEN|API_KEY|PRIVATE_KEY|KEY_ID)\b\s*[=:]\s*["']?(?!\$\{|<|FILL_IN|your|xxx|\.\.\.)[A-Za-z0-9+/_-]{20,}/],
];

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
if (hits.length) { console.error(`secrets scan FAILED (${hits.length}):`); for (const h of hits) console.error('  - ' + h); process.exit(1); }
console.log('secrets scan passed: no key-shaped strings in the working tree');
