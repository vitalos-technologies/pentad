// A deploy to production ends an evening's run that is going on, as an evening keeps to the version it was started with, and that day is not
// run again. So production is not deployed around the run's start, nor while Cloudflare has one that has not ended. What cannot be read
// counts as going on. Only somebody who starts the deploy by hand and says so goes past it (docs/80-runbook.md).
import fs from 'node:fs';
import path from 'node:path';
import { london } from '../../services/worker/src/run/schedule.ts';
import { Stop, readConfig, root } from './lib.mjs';

const START = JSON.parse(fs.readFileSync(path.join(root, 'config/trading.json'), 'utf8')).run.RUN_TIME_LONDON;
/** Minutes before the start, as a deploy takes some itself, and after it, until the run is surely there to be asked for. */
const BEFORE = 30, AFTER = 15;
const minutes = time => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
/** Every state but the three that are an end (complete, errored, terminated), by Cloudflare's own list. It takes one a question. */
export const GOING = ['queued', 'running', 'paused', 'waitingForPause', 'waiting', 'rollingBack'];

/** Why production may not be deployed now, or null. */
export async function eveningInTheWay(cf, now = Date.now(), config = readConfig()) {
  const { time } = london(now), from = minutes(time) - minutes(START);
  if (from >= -BEFORE && from < AFTER) return `it is ${time} in London, and the evening's run starts at ${START}`;
  const { name } = config.env.production.workflows.find(w => w.binding === 'DAILY_RUN');
  for (const status of GOING) {
    const found = await cf.request('GET', `workflows/${name}/instances?status=${status}&per_page=1`).catch(() => null);
    if (!Array.isArray(found)) return 'Cloudflare did not say whether an evening\'s run is going on';
    if (found.length) return `an evening's run has not ended (${status})`;
  }
  return null;
}

export async function assertNoEvening(cf, now, config) {
  const why = await eveningInTheWay(cf, now, config);
  if (why) throw new Stop(`not deployed: ${why}. A deploy would end it. Once it has ended: Actions, ci, Run workflow, production (docs/80-runbook.md, "A deploy was refused because of the evening")`);
}
