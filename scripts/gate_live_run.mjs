#!/usr/bin/env node
// Gate (Phase 3): the two checks that ask the real models are run by hand in agents-live.yml, the only place with the key
// beside no package manager. The gate asks nothing itself: it passes on the newest such run on main when that is green and
// nothing that decides its answer has changed since.
//   node scripts/gate_live_run.mjs red-team | dry-run
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ask, root } from '../gates/repo.mjs';

const AGENTS = 'services/worker/test/agents';
/** What decides an answer or its verdict, by run. A folder stands for all of it but the tests and the recording. */
export const DECIDES = {
  'red-team': [`${AGENTS}/redteam`],
  'dry-run': [`${AGENTS}/dry-run.ts`],
};
const BOTH = ['services/worker/src/agents', `${AGENTS}/live.ts`, 'config/trading.json', 'config/ai-prices.json', 'config/sec-concepts.json', 'config/product-names.json', 'scripts/banned_words.yaml'];
/** Of these two files only a part counts. */
const PARTS = [
  ['services/worker/wrangler.jsonc', 'the models', text => text.match(/"AI_MODEL_\w+": *"[^"]*"/g)?.join()],
  ['gates/phase-3.yaml', 'the thresholds', text => /"thresholds": *\{[^}]*\}/.exec(text)?.[0]],
];
/** The files of packages/core that the agents or their questions use, and those that these use. */
export function coreUsed(cwd = root) {
  const read = p => { try { return fs.readFileSync(path.join(cwd, p), 'utf8'); } catch { return ''; } }, src = 'services/worker/src/agents', found = new Set();
  const files = (dir, all = {}) => (fs.existsSync(path.join(cwd, dir)) ? fs.readdirSync(path.join(cwd, dir), all).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts')).map(f => `${dir}/${f}`) : []);
  const add = name => { const file = `packages/core/src/${name}.ts`; if (found.has(file)) return; found.add(file); for (const [, next] of read(file).matchAll(/from '\.\/([\w-]+)\.ts'/g)) add(next); };
  for (const file of [...files(src, { recursive: true }), ...files(`${AGENTS}/redteam`), `${AGENTS}/dry-run.ts`, `${AGENTS}/live.ts`]) for (const [, name] of read(file).matchAll(/from '@pentad\/core\/([\w-]+)'/g)) add(name);
  return [...found].sort();
}
const ASIDE = /\.test\.ts$|\.node\.mjs$|\/recorded\.json$/;

const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
/** What differs between the commit of a run and the files here, committed or not. */
export function changedSince(sha, which, cwd = root) {
  const diff = git(cwd, 'diff', '--name-only', sha, '--', ...DECIDES[which], ...BOTH, ...coreUsed(cwd));
  if (diff.status !== 0) throw new Error(`cannot compare with ${sha}`);
  const parts = PARTS.filter(([file, , part]) => {
    const then = git(cwd, 'show', `${sha}:${file}`), now = git(cwd, 'show', `HEAD:${file}`), before = part(then.stdout);
    return then.status !== 0 || before === undefined || before !== part(now.stdout);
  });
  return [...diff.stdout.split('\n').filter(f => f && !ASIDE.test(f)), ...parts.map(([file, what]) => `${what} in ${file}`)];
}

/** What is wrong, or null. The newest finished run counts, so a red one is not hidden behind an older green one. */
export function problemWith(runs, which, { isAncestor, changed }) {
  const last = runs.filter(r => r.display_title === `agents live: ${which}` && r.event === 'workflow_dispatch' && r.head_branch === 'main' && r.status === 'completed' && r.conclusion !== 'cancelled')
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  const again = `Start agents-live.yml with "${which}" on main.`;
  if (!last) return `waiting: there is no finished live run yet. ${again}`;
  if (last.conclusion !== 'success') return `the newest live run, ${last.id}, ended as ${last.conclusion}`;
  if (!isAncestor(last.head_sha)) return `the live run ${last.id} was on a commit that is not part of this one. ${again}`;
  const files = changed(last.head_sha);
  return files.length ? `changed since the live run ${last.id}: ${files.join(', ')}. ${again}` : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const which = process.argv[2];
  if (!Object.hasOwn(DECIDES, which ?? '')) { console.error(`usage: gate_live_run.mjs ${Object.keys(DECIDES).join(' | ')}`); process.exit(2); }
  const { workflow_runs: runs } = await ask('actions/workflows/agents-live.yml/runs?branch=main&event=workflow_dispatch&per_page=100');
  const problem = problemWith(runs, which, { isAncestor: sha => git(root, 'merge-base', '--is-ancestor', sha, 'HEAD').status === 0, changed: sha => changedSince(sha, which) });
  if (problem) { console.error(problem); process.exit(1); }
  console.log(`${which}: the newest live run is green, and nothing that decides its answer has changed since`);
}
