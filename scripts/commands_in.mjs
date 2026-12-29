// The commands a page tells somebody to run (pack_check.mjs): each must exist. A way out that isn't there is worse than none.
import fs from 'node:fs';
import path from 'node:path';
import { readConfig } from './cloudflare/lib.mjs';

/** pnpm's own words, which are no script of ours. */
const PNPM = ['install', 'exec', 'outdated', 'audit'];

/** What there is to run: package scripts, make targets, workflows by file and by name, and Cloudflare's Workflows. */
export function there(root) {
  const read = p => fs.readFileSync(path.join(root, p), 'utf8'), flows = '.github/workflows', files = fs.readdirSync(path.join(root, flows));
  return {
    exists: p => fs.existsSync(path.join(root, p)), files,
    scripts: Object.keys(JSON.parse(read('package.json')).scripts), targets: [...read('Makefile').matchAll(/^([\w-]+):(?!=)/gm)].map(m => m[1]),
    names: files.map(f => /^name: *["']?(.+?)["']?$/m.exec(read(`${flows}/${f}`))[1]), workflows: Object.values(readConfig().env).flatMap(e => e.workflows.map(w => w.name)),
  };
}

/** What a text tells to run and is not there, each in its own words. */
export function missingCommands(text, { exists, files, scripts, targets, names, workflows }) {
  const missing = [], code = [...text.matchAll(/```[\s\S]*?```|`([^`]+)`/g)].map(m => (m[1] ?? m[0]).replace(/\s+/g, ' '));
  const look = (re, known, kind) => { for (const c of code) for (const [, word] of c.matchAll(re)) if (!known(word)) missing.push(`${kind} ${word}`); };
  look(/\bpnpm (?:-s )?(?:run )?([\w:-]+)/g, w => PNPM.includes(w) || scripts.includes(w), 'pnpm');
  look(/(?:^|[;&|] ?)make ([\w-]+)/g, w => targets.includes(w), 'make');
  look(/\bnode ((?!-)[\w./-]+)/g, exists, 'node');
  look(/\bgh workflow run ([\w.-]+)/g, w => files.includes(w), 'the workflow');
  look(/\bwrangler workflows (?:trigger|instances \w+) ([\w-]+)/g, w => workflows.includes(w), "Cloudflare's Workflow");
  // "GitHub, Actions, **ci**, Run workflow", and wherever else a page sets a workflow's name in bold before "Run workflow".
  for (const [, name] of text.replace(/\s+/g, ' ').matchAll(/\*\*([\w -]+)\*\*, Run workflow/g)) if (!names.includes(name)) missing.push(`the workflow ${name}`);
  for (const [, name] of text.replace(/\s+/g, ' ').matchAll(/\bActions, \*\*([\w -]+)\*\*/g)) if (!names.includes(name)) missing.push(`the workflow ${name}`);
  return [...new Set(missing)];
}
