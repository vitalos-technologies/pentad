#!/usr/bin/env node
// The hour that starts itself (.github/workflows/hourly.yml): GitHub's timer can come late or not at all, and the look at the live version must not.
//   node scripts/hourly.mjs begin     writes go=true and the time, or go=false when another run waits already or nothing keeps the hour yet
//   node scripts/hourly.mjs next      after the hour: starts this workflow again, then the look, and once a day the night's checks
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOK, github, runsOf } from './cloudflare/live.mjs';
import { Stop, run } from './cloudflare/lib.mjs';

export const SELF = 'hourly.yml';
const LEAST_MS = 50 * 60_000;
/** A run is over after little more than an hour. One older than this is stuck, and must not keep a new row from beginning. */
const STUCK_MS = 3 * 3_600_000;

/** The other runs of this workflow on main that have not ended. */
const others = async (gh, id) => (await runsOf(gh, process.env.GITHUB_REPOSITORY, SELF, 'per_page=100')).filter(r => r.id !== id && r.status !== 'completed');

/** One in the row, or one begun by hand, always goes on. One that a merge or the timer began is only for when the row has broken. */
export const goes = async (gh, id, event, now) => event === 'workflow_dispatch' || !(await others(gh, id)).some(r => r.id < id && now - Date.parse(r.created_at) < STUCK_MS);

/** Whether the environment that keeps the hour is there, with its timer. Until the Owner has made it nothing begins, and that is no fault. */
export async function keepsTheHour(environment) {
  const found = await environment('hourly').catch(e => { if (/answered 404/.test(e.message)) return null; throw e; });
  return (found?.protection_rules ?? []).some(r => r.type === 'wait_timer' && r.wait_timer * 60_000 >= LEAST_MS);
}

/**
 * After the hour. An environment that is not there is made by GitHub without a timer, and then this would go round without end: so
 * nothing is started when no hour has passed. Of two rows the newer goes on. The look is started even when the row could not go on.
 */
export async function next({ gh, start, id, began, now }) {
  if (!(now - began >= LEAST_MS)) throw new Stop('no hour has passed, so nothing is started: the environment `hourly` has no wait timer (docs/80-runbook.md, "The hour that starts itself")');
  const said = [], bad = [];
  const tried = async (what, does) => { try { said.push(await does()); } catch { bad.push(what); } };
  await tried('the next hour', async () => {
    if ((await others(gh, id)).some(r => r.event === 'workflow_dispatch' && r.id > id)) return 'another run waits for the next hour';
    await start(SELF);
    return 'the next hour has begun';
  });
  await tried('the look', async () => { await start(LOOK); return 'the look at the live version is started'; });
  await tried("the night's checks", async () => { if (!await nightIsDue(gh, now)) return "the night's checks are not due"; await start('ci.yml', { deploy: 'night' }); return "the night's checks are started"; });
  return { said, bad };
}

/** The night's run of ci: every check, the whole rehearsal and whether the look still comes. GitHub's timer should start it at 03:17 UTC. */
export const NIGHT = 'ci, the night';
/** Whether it is due: in the small hours when none began for twenty hours, and at any hour after twenty-six. One that began counts, however it ended. */
export async function nightIsDue(gh, now) {
  const nights = (await runsOf(gh, process.env.GITHUB_REPOSITORY, 'ci.yml', 'per_page=50')).filter(r => r.event === 'schedule' || r.display_title === NIGHT);
  const ago = now - Math.max(0, ...nights.map(r => Date.parse(r.created_at))), hour = new Date(now).getUTCHours();
  return ago >= 26 * 3_600_000 || (hour >= 4 && hour < 7 && ago >= 20 * 3_600_000);
}

/** Starts a workflow on main, and asks three times: one bad moment at GitHub must not end the row. */
export const starter = (env = process.env, fetcher = fetch, pause = () => new Promise(done => setTimeout(done, 20_000))) => async (file, inputs) => {
  for (let tries = 1; ; tries++) {
    const res = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${file}/dispatches`, {
      method: 'POST', body: JSON.stringify({ ref: 'main', ...(inputs && { inputs }) }),
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'pentad-ci' },
    }).catch(() => null);
    if (res?.ok) return;
    if (tries === 3) throw new Error(`GitHub answered ${res?.status ?? 'nothing'}`);
    await pause();
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const id = Number(process.env.GITHUB_RUN_ID), gh = github();
  if (process.argv[2] === 'begin') {
    const ready = await keepsTheHour(github(process.env, fetch, 'environments')), go = ready && await goes(gh, id, process.env.GITHUB_EVENT_NAME, Date.now());
    console.log(!ready ? 'not begun: the environment `hourly` has no wait timer yet (docs/80-runbook.md, "The hour that starts itself")' : go ? 'waits for an hour' : 'another run waits already');
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `go=${go}\nat=${Date.now()}\n`);
  } else if (process.argv[2] === 'next') {
    const { said, bad } = await next({ gh, start: starter(), id, began: Number(process.env.BEGAN || NaN), now: Date.now() });
    for (const line of said) console.log(line);
    if (bad.length) throw new Stop(`GitHub did not start: ${bad.join(', ')}`);
  } else throw new Stop('usage: hourly.mjs begin | next');
});
