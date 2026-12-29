#!/usr/bin/env node
// Gate (Phase 8): so many evenings in a row, up to the last one due, production's run started by itself and was complete.
//   node scripts/gate_unattended.mjs      GATE_UNATTENDED_RUNS says how many, so run it through make gate
// "Complete" is meant strictly: an evening that ended degraded breaks the row, though the scorecard counts it as reliable (docs/55).
// "By itself" is read from the clock: the crons start the run at 21:15 UK, so one that began at another time was started by hand, and
// one that ended after 22:15 hung, and may have been brought to its end by hand.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { london } from '../services/worker/src/run/schedule.ts';
import { Stop, root, run } from './cloudflare/lib.mjs';
import { healthOf, untilWell } from './gate_health.mjs';

const START = JSON.parse(fs.readFileSync(path.join(root, 'config/trading.json'), 'utf8')).run.RUN_TIME_LONDON;
/** A run has ten minutes to begin and an hour to end, as for the watchdog. */
const plus = minutes => { const [h, m] = START.split(':').map(Number), at = h * 60 + m + minutes; return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`; };
export const dayBefore = date => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

/** The last evening that is due: tonight's counts once it has ended, and is missed when it should have. */
export function lastDue(evenings, now) {
  const { date, time } = london(now);
  return time < plus(60) && (evenings.find(e => e.date === date)?.status ?? 'running') === 'running' ? dayBefore(date) : date;
}

/** How many evenings in a row were well, counted back from the last one due, and what ended the row. */
export function inARow(evenings, now) {
  const by = new Map(evenings.map(e => [e.date, e]));
  for (let n = 0, date = lastDue(evenings, now); ; n++, date = dayBefore(date)) {
    const e = by.get(date);
    if (!e) return { n, why: `${date} has no run` };
    if (e.status !== 'complete') return { n, why: `${date} ended ${e.status}` };
    const began = london(Date.parse(e.began));
    if (began.date !== date || began.time < START || began.time > plus(10)) return { n, why: `${date} was not started by the clock` };
    const ended = e.ended ? london(Date.parse(e.ended)) : null;
    if (ended?.date !== date || ended.time > plus(60)) return { n, why: `${date} did not end by ${plus(60)} UK` };
  }
}

/** What is wrong, or null. A number that is not there or not above zero never passes. */
export function rowProblem(evenings, now, wanted) {
  const { n, why } = inARow(evenings, now);
  if (!(Number(wanted) > 0)) return 'GATE_UNATTENDED_RUNS is not set: run it through make gate';
  return n >= Number(wanted) ? null : `${n} of ${wanted} evenings in a row: ${why}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const { body, problems } = await untilWell(await healthOf('production'), () => []);
  if (problems.length) throw new Stop(problems.join('; '));
  if (!Array.isArray(body.evenings)) throw new Stop('the version that is live does not tell of its evenings yet');
  const problem = rowProblem(body.evenings, Date.now(), process.env.GATE_UNATTENDED_RUNS);
  if (problem) throw new Stop(problem);
  console.log(`production ran by itself and was complete on ${inARow(body.evenings, Date.now()).n} evenings in a row`);
});
