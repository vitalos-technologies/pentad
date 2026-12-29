#!/usr/bin/env node
// Gate (OPS-010, Phase 8): the exports can be relied on. Two things have to be there, and it says which is missing:
//   1. production's own weekly check of its newest export went well, in the last eight days (`export_check` in /api/health);
//   2. a person has built the real file up once: part A of docs/reports/restore-drill.md, with its line in PROGRESS.md:
//      evidence: phase-8-restore-by-hand <yyyy-mm-dd> <commit or link> [note]
// That a database takes an export of every table is a test in CI (scripts/test/restore_export.test.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitExists } from '../gates/repo.mjs';
import { evidenceProblem } from '../gates/rules.mjs';
import { Stop, root, run } from './cloudflare/lib.mjs';
import { healthOf, untilWell } from './gate_health.mjs';

const OLD_MS = 8 * 86_400_000, KEY = 'phase-8-restore-by-hand';
/** What is wrong with the weekly check, or null. */
export function weeklyProblem(check, now) {
  if (check === undefined) return 'the version that is live does not tell of its weekly check yet';
  if (!check) return 'production has not checked an export yet';
  if (check.ok !== true) return "production's last check of its newest export failed: the app, Agents";
  return now - Date.parse(check.at) <= OLD_MS ? null : "production's last check of its newest export is older than eight days";
}
/** Whether somebody has built the real file up, or what is missing. */
export const byHandProblem = async (progress, known = commitExists, today) => {
  const problem = await evidenceProblem({ evidence: KEY }, progress, { today, commitExists: known });
  return problem && `the restore by hand, part A of docs/reports/restore-drill.md: ${problem}`;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const byHand = await byHandProblem(fs.readFileSync(path.join(root, 'PROGRESS.md'), 'utf8'));
  const { body, problems } = await untilWell(await healthOf('production'), () => []);
  const wrong = [problems.length ? problems.join('; ') : weeklyProblem(body.export_check, Date.now()), byHand].filter(Boolean);
  if (wrong.length) throw new Stop(wrong.join('\n'));
  console.log(`production checked its newest export on ${body.export_check.at.slice(0, 10)} and it is whole; one was built up by hand as well`);
});
