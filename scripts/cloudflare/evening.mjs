// An evening's run keeps to the version it was started with, and a day is not run again. Cloudflare's pages do not say what a new version does to a
// run that is going on (read on 1 January 2027), so it is taken to end it. So production is
// not deployed, and gets no secret, around the run's start or while Cloudflare has one that has not ended. What cannot be read counts as going on.
// Only somebody who starts it by hand and says so goes past it (docs/80-runbook.md).
//   node scripts/cloudflare/evening.mjs      for copy-keys and provision, which are always started by hand; deploy.sh asks by prepare_deploy.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { london } from '../../services/worker/src/run/schedule.ts';
import { Stop, client, readConfig, root, run } from './lib.mjs';

const START = JSON.parse(fs.readFileSync(path.join(root, 'config/trading.json'), 'utf8')).run.RUN_TIME_LONDON;
/** Minutes before the start, as a deploy takes some itself, and after it, until the run is surely there to be asked for. */
const BEFORE = 30, AFTER = 15;
const minutes = time => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
/** The states that are an end. Any other, also one that Cloudflare only brings later, counts as going on. */
const ENDED = ['complete', 'errored', 'terminated'];
/**
 * Every run that Cloudflare still has, practice included. Not state by state: one that goes on between two questions would be in neither answer.
 * And not by date: its pages do not say which date of a run that filter goes by.
 */
export const allRuns = (cf, workflow) => cf.list(`workflows/${workflow}/instances`);

/** Why production may not be deployed now, or null. */
export async function eveningInTheWay(cf, now = Date.now(), config = readConfig()) {
  const { time } = london(now), from = minutes(time) - minutes(START);
  if (from >= -BEFORE && from < AFTER) return `it is ${time} in London, and the evening's run starts at ${START}`;
  const { name } = config.env.production.workflows.find(w => w.binding === 'DAILY_RUN');
  // No such Workflow is an answer too: nothing of it can be going on. Asked by itself: a "not found" in the middle of the list is a list that was not read.
  if (await cf.request('GET', `workflows/${name}/instances?page=1&per_page=1`).then(() => false, e => e.status === 404)) return null;
  const runs = await allRuns(cf, name).catch(() => null);
  if (!runs) return "Cloudflare did not say whether an evening's run is going on";
  const open = runs.map(r => r.status).filter(s => !ENDED.includes(s));
  return open.length ? `an evening's run has not ended (${typeof open[0] === 'string' && /^\w{1,20}$/.test(open[0]) ? open[0] : 'in a state that is not known'})` : null;
}

export async function assertNoEvening(cf, now, config) {
  const why = await eveningInTheWay(cf, now, config);
  if (why) throw new Stop(`production is left alone: ${why}, and a new version could end it. What to do: docs/80-runbook.md, "A deploy was refused because of the evening"`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  if (process.env.DURING_EVENING === 'true') { console.log('told to go past the evening'); return; }
  // Without a key neither workflow can change anything, and its own step names everything that is missing.
  if (!(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID)) { console.log('Nobody can be asked yet: the next steps say what is missing.'); return; }
  await assertNoEvening(client());
  console.log('no evening is near or going on');
});
