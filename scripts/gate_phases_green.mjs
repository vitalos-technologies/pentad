#!/usr/bin/env node
// Gate (Phase 9): the gate of each phase named is green, by the newest finished run of gate.yml on main for that phase.
//   node scripts/gate_phases_green.mjs 5 6 7 8
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ask } from '../gates/repo.mjs';

/** The phases that are not green, each with its reason. `runs`: newest first. */
export const notGreen = (phases, runs) => phases.flatMap(phase => {
  const last = runs.find(r => r.display_title === `gate, phase ${phase}` && r.event === 'workflow_dispatch' && r.head_branch === 'main' && r.status === 'completed');
  return last?.conclusion === 'success' ? [] : [`phase ${phase}: ${last ? `its last gate ended in ${last.conclusion}` : 'its gate has not been run on main'}`];
});

/** Every finished run, newest first, page by page. */
export async function finishedRuns(askFor = ask) {
  const all = [];
  for (let page = 1; ; page++) {
    const { workflow_runs: runs } = await askFor(`actions/workflows/gate.yml/runs?branch=main&status=completed&per_page=100&page=${page}`);
    all.push(...runs);
    if (runs.length < 100) return all.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const phases = process.argv.slice(2).filter(a => a !== '--');
  if (!phases.length || !phases.every(p => /^\d+$/.test(p))) { console.error('usage: gate_phases_green.mjs <phase> ...'); process.exit(2); }
  const problems = notGreen(phases, await finishedRuns());
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log(`phases ${phases.join(', ')} are green`);
}
