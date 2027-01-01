#!/usr/bin/env node
// Gate (JRN-003, OPS-001): the Worker's own look at the whole journal came last night and found nothing wrong. It is read from
// /api/health, with the pass that opens nothing else, so no key that reaches the journal is needed here.
//   node scripts/gate_journal.mjs [preview|production]     default: production, as evenings run nowhere else
// The look from outside, with a key of its own, is scripts/verify_journal.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stop, run } from './cloudflare/lib.mjs';
import { healthOf, untilWell } from './gate_health.mjs';

/** It comes once a day, at 03:20 UTC. */
const OLD_MS = 26 * 3_600_000;

/** Why the journal does not pass, or null. No look, an old one or one at no manifest is no pass. */
export function journalProblem(body, now) {
  const j = body?.journal;
  if (!j) return 'the journal has not been looked at yet: no evening run has finished, or the night has not come';
  if (j.faults) return `the journal does not add up: ${j.faults} ${j.faults === 1 ? 'fault' : 'faults'} (docs/80-runbook.md, "Check that the journal adds up")`;
  if (!j.manifests) return 'there is no manifest yet: no evening run has finished';
  if (!(now - Date.parse(j.at) <= OLD_MS)) return `the last look at the journal was at ${j.at}, more than a day ago`;
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const target = process.argv[2] ?? 'production', { body, problems } = await untilWell(await healthOf(target), () => []);
  if (problems.length) throw new Stop(`${target}: ${problems[0]}`);
  const why = journalProblem(body, Date.now());
  if (why) throw new Stop(why);
  console.log(`the journal of ${target} adds up: ${body.journal.manifests} manifests, ${body.journal.rows} rows, looked at ${body.journal.at}`);
});
