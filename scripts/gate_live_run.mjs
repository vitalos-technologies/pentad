#!/usr/bin/env node
// Gate (Phase 3): the two checks that ask the real models are run by hand in agents-live.yml, the only place with the key
// beside no package manager. The gate asks nothing itself: it passes on the newest such run on main when that is green and
// nothing that decides its answer has changed since.
//   node scripts/gate_live_run.mjs red-team | dry-run | analyst
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ask, root } from '../gates/repo.mjs';

const WORKER = 'services/worker';
/** The file each run starts from. What it imports, and what those files import, decides its answer. */
export const ENTRIES = { 'red-team': `${WORKER}/test/agents/redteam/run.ts`, 'dry-run': `${WORKER}/test/agents/dry-run.ts`, analyst: `${WORKER}/test/agents/redteam/analyst.ts` };
/** Read by name and not imported, or beside the runs; and the agents as a whole. */
const NAMED = [`${WORKER}/src/agents`, '.github/workflows/agents-live.yml', 'scripts/private_run.mjs', 'config/trading.json', 'config/ai-prices.json', 'config/sec-concepts.json'];
/** Of these files only a part counts. */
const SDKS = '@anthropic-ai\\/sdk|zod', all = re => text => text.match(re)?.join('\n');
const PARTS = [
  [`${WORKER}/wrangler.jsonc`, 'the models', all(/"AI_MODEL_\w+": *"[^"]*"/g)],
  ['gates/phase-3.yaml', 'the thresholds', all(/"thresholds": *\{[^}]*\}/g)],
  [`${WORKER}/package.json`, 'the SDK or zod', all(new RegExp(`"(?:${SDKS})": *"[^"]*"`, 'g'))],
  ['pnpm-lock.yaml', 'the SDK or zod', all(new RegExp(`^ +'?(?:${SDKS})'?:\\n +specifier: .*\\n +version: .*|^ {2}'?(?:${SDKS})@.*:\\n +resolution: .*`, 'gm'))],
];

/** Where an import leads: a file here, or null for a package from outside. Types are gone when the code runs. */
function target(cwd, from, spec) {
  if (spec.startsWith('.')) return path.join(path.dirname(from), spec);
  const [, name, rest] = /^@pentad\/([\w-]+)(\/.*)?$/.exec(spec) ?? [];
  if (!name) return null;
  const { exports } = JSON.parse(fs.readFileSync(path.join(cwd, 'packages', name, 'package.json'), 'utf8')), key = `.${rest ?? ''}`;
  const to = exports[key] ?? exports['./*']?.replace('*', key.slice(2));
  if (!to) throw new Error(`${from} imports ${spec}, which leads nowhere`);
  return path.join('packages', name, to);
}
/** The entry file and every file it reaches. One that cannot be read is an error: nothing is left out in silence. */
export function reached(entry, cwd = root) {
  const found = new Set(), todo = [entry];
  for (let file = todo.pop(); file; file = todo.pop()) {
    if (found.has(file)) continue;
    found.add(file);
    if (!/\.(ts|mjs|js)$/.test(file)) continue;
    const code = fs.readFileSync(path.join(cwd, file), 'utf8');
    for (const [, spec] of code.matchAll(/^(?:import|export)(?! type\b)(?:[^'";]*?\bfrom)? *['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm).map(m => [m[0], m[1] ?? m[2]])) { const to = target(cwd, file, spec); if (to) todo.push(to); }
  }
  return [...found].sort();
}

const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
/** The file a run starts from. A name that is none of the two is an error: with no file to begin at, nothing would seem to have changed. */
function entryOf(which) {
  if (!Object.hasOwn(ENTRIES, which ?? '')) throw new Error(`there is no live run called "${which}", only ${Object.keys(ENTRIES).join(' and ')}`);
  return ENTRIES[which];
}
/** What differs between the commit of a run and the files here, committed or not. */
export function changedSince(sha, which, cwd = root) {
  const diff = git(cwd, 'diff', '--name-only', sha, '--', ...NAMED, ...reached(entryOf(which), cwd));
  if (diff.status !== 0) throw new Error(`cannot compare with ${sha}`);
  const parts = PARTS.filter(([file, , part]) => {
    const then = git(cwd, 'show', `${sha}:${file}`), before = part(then.stdout);
    return then.status !== 0 || before === undefined || before !== part(fs.readFileSync(path.join(cwd, file), 'utf8'));
  });
  return [...diff.stdout.split('\n').filter(Boolean), ...parts.map(([file, what]) => `${what} in ${file}`)];
}

/** What is wrong, or null. The newest run counts whatever became of it, so none is hidden behind an older green one. */
export function problemWith(runs, which, { isAncestor, changed }) {
  entryOf(which);
  const [last] = runs.filter(r => r.display_title === `agents live: ${which}` && r.event === 'workflow_dispatch' && r.head_branch === 'main').sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const again = `Start agents-live.yml with "${which}" on main.`;
  if (!last) return `waiting: there is no live run yet. ${again}`;
  if (last.status !== 'completed') return `waiting: the live run ${last.id} is not finished`;
  if (last.conclusion !== 'success') return `the newest live run, ${last.id}, ended as ${last.conclusion}. ${again}`;
  if (!isAncestor(last.head_sha)) return `the live run ${last.id} was on a commit that is not part of this one. ${again}`;
  const files = changed(last.head_sha);
  return files.length ? `changed since the live run ${last.id}: ${files.join(', ')}. ${again}` : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const which = process.argv[2];
  if (!Object.hasOwn(ENTRIES, which ?? '')) { console.error(`usage: gate_live_run.mjs ${Object.keys(ENTRIES).join(' | ')}`); process.exit(2); }
  const { workflow_runs: runs } = await ask('actions/workflows/agents-live.yml/runs?branch=main&event=workflow_dispatch&per_page=100');
  const problem = problemWith(runs, which, { isAncestor: sha => git(root, 'merge-base', '--is-ancestor', sha, 'HEAD').status === 0, changed: sha => changedSince(sha, which) });
  if (problem) { console.error(problem); process.exit(1); }
  console.log(`${which}: the newest live run is green, and nothing that decides its answer has changed since`);
}
