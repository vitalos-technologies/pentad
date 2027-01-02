#!/usr/bin/env node
// Does production need the Owner? Every hour, from outside Cloudflare (OPS-001, docs/70-ops-monitoring.md section 1): what the app itself
// has told by push is not told again, only what has gone on for so long that somebody has to act, and an app that says nothing at all.
//   node scripts/needs_you.mjs      writes owner, silent, shut and answers, true or false, for the workflow live-version.yml. The first three have an issue each: an app that
//                                   gives no answer is never held back by an older word about something else, and is told again at every look, until it answers.
// This log and the issue are public: neither says what it is. The app does, under Agents.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { busy, github, lastLooks } from './cloudflare/live.mjs';
import { Stop, client, run } from './cloudflare/lib.mjs';
import { dayBefore, lastDue } from './gate_unattended.mjs';
import { healthOf, missingMigrations, untilWell } from './gate_health.mjs';

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** The last two evenings that were due have no run that ended with a result. Before there ever was one, nothing is missed. */
export function missedTwice(evenings, now) {
  const last = lastDue(evenings, now), before = dayBefore(last), well = d => evenings.some(e => e.date === d && ['complete', 'degraded'].includes(e.status));
  return !well(last) && !well(before) && evenings.some(e => e.date <= before);
}

/** What needs the Owner, by name, from production's health report. The names stay in here and in the tests. */
export function needs(body, now) {
  // A provider or the budget is judged once an evening, and turns bad at the second: still so after a day is the third.
  const bad = (name, forMs = 0) => body.signals[name]?.state === 'bad' && now - Date.parse(body.signals[name].since) >= forMs;
  return [
    ...(body.problems.length ? ['problems'] : []),
    ...(now - Date.parse(body.watched_at ?? '') <= HOUR ? [] : ['watchdog']),
    ...(missedTwice(body.evenings, now) ? ['run'] : []),
    ...['reconciliation', 'backups'].filter(n => bad(n)),
    ...['providers', 'spend'].filter(n => bad(n, DAY + HOUR)),
  ];
}
/** The deploy token ends within thirty days. Without an end it never does. */
export const endsSoon = (token, now) => Boolean(token?.expires_on) && Date.parse(token.expires_on) - now < 30 * DAY;

/** What the Worker says when it runs and its database does not (services/worker/src/routes/health.ts). Every screen is dead then. */
export const NO_DATABASE = 'the database did not answer';
/** Nobody at home: no report, or one without a database behind it. It is asked again for three minutes, as a moment of it is no matter. */
export const silence = body => (!body?.secrets || body.problems.includes(NO_DATABASE) ? [NO_DATABASE] : []);
/** Production's report, asked for until it is one with a database behind it, for three minutes. No way in is no word about the app, good or bad. */
export async function reportFrom(ask, ...clock) {
  const { body, asked } = await untilWell(ask, silence, ...clock);
  if (!asked) throw new NoWayIn('the check could not be made: it did not come as far as the app');
  return body;
}
/** What the workflow opens an issue for. An app that is silent is one by itself, and what else is wrong with it cannot be known then. */
export const verdictOf = (body, token, now) => { const silent = silence(body).length > 0; return { silent, owner: (!silent && needs(body, now).length > 0) || endsSoon(token, now) }; };

/** Whether the last two looks that ended were red as well. One bad hour at Cloudflare or GitHub is nobody's matter; a token that is gone is. */
export const redBefore = runs => { const last = runs.filter(r => ['success', 'failure'].includes(r.conclusion)).slice(0, 2); return last.length === 2 && last.every(r => r.conclusion === 'failure'); };

/** The check did not come as far as the app, so nothing is known of it, and perhaps the Owner can't get in either. */
export class NoWayIn extends Stop {}
/** Whether the looks have been red since an hour ago, more or less. After a deploy, or started twice, two come within minutes, and those are one. */
export const redForAnHour = (runs, now) => { const ended = runs.filter(r => ['success', 'failure'].includes(r.conclusion)), good = ended.findIndex(r => r.conclusion === 'success'); return (good < 0 ? ended : ended.slice(0, good)).some(r => now - Date.parse(r.created_at) >= 0.75 * HOUR); };

/** The answer for the workflow, with what the log says. `ask` finds out what needs the Owner; when it cannot, `before` gives the runs before this one, the newest first. Only a Stop is written for this log; another error's words stay out. */
export async function answer(ask, before, now = Date.now()) {
  try {
    const { owner, silent, said } = await ask();
    return { owner, silent, shut: false, said, failed: false };
  } catch (e) {
    if (e instanceof NoWayIn) {
      const shut = redForAnHour(await before(), now);
      return { owner: false, silent: false, shut, said: [e.message, ...(shut ? ['it is so for an hour: that needs the Owner'] : [])], failed: true };
    }
    const owner = redBefore(await before());
    return { owner, silent: false, shut: false, said: [...(e instanceof Stop ? [e.message] : []), `it could not be found out whether something needs the Owner${owner ? ', for the third time: that needs the Owner' : ''}`], failed: true };
  }
}

/** Whether production's database has every migration of the code that is live there, and not of `main`, which can be ahead: a deploy waits for the end of an evening. `files` asks GitHub for a folder at a commit. */
export async function wholeDatabase(body, files) {
  const names = (await files(`packages/db/migrations?ref=${body.build}`)).map(f => f.name).filter(n => n.endsWith('.sql')).sort();
  const missing = names.length ? missingMigrations(body, names) : ['its migrations, or there are none at that commit'];
  if (missing.length) throw new Stop(`production's database is without ${missing.join(', ')}`);
}

/** Tells production that the look at both live versions ended well. Its watchdog misses that word after three hours. */
export async function tellWell(ask) {
  const { status } = await ask('POST').catch(() => ({ status: 'nothing' }));
  if (status !== 204) throw new Stop(`production did not take the word that the look was made: ${status}`);
  console.log('production knows that the look was made');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const gh = github();
  let ask = null;
  const { owner, silent, shut, said, failed } = await answer(async () => {
    // A deploy asks the same with the same pass, and may have the app in between two versions.
    if (await busy(gh, process.env.GITHUB_REPOSITORY)) return { owner: false, silent: false, said: ['a deploy is on its way: the next hour looks'] };
    ask = await healthOf('production').catch(e => { throw new NoWayIn(e instanceof Stop ? e.message : 'the check could not be made: Cloudflare gave it no way to ask'); });
    const body = await reportFrom(ask);
    const token = await client().request('GET', 'tokens/verify').catch(() => null);
    const { owner, silent } = verdictOf(body, token, Date.now());
    // Looked at every hour. When something needs the Owner anyway, it is only said beside it.
    const gap = silent ? null : await wholeDatabase(body, github(process.env, fetch, 'contents')).then(() => null, e => e);
    if (gap && !owner) throw gap;
    return { owner, silent, said: [...(gap instanceof Stop ? [gap.message] : []), ...(token ? [] : ['not looked at, the token may not read it: when the deploy token ends']), silent ? 'production does not answer' : owner ? 'something needs the Owner: the app says what, under Agents' : 'nothing needs the Owner'] };
  }, () => lastLooks(gh, process.env.GITHUB_REPOSITORY));
  for (const line of said) console.log(line);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `owner=${owner}\nsilent=${silent}\nshut=${shut}\nanswers=${Boolean(ask) && !failed && !silent}\n`);
  // After everything else, so that it keeps nothing from being told. `ask` works by now, or there was no report.
  if (ask && !failed && process.env.LOOK_WELL === 'true') await tellWell(ask);
  if (failed) throw new Stop('What to do: docs/80-runbook.md, "Pentad asks you to look at Agents", or "Open Pentad once" when the check did not come as far as the app');
});
