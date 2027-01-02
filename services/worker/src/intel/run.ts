// One turn of the engine, and its reading of the past (docs/36-intelligence.md section 1). A turn begins every quarter of an hour, does what is due and not done
// yet, and writes down each try. What a turn doesn't get to, the next one does.
import { on } from '../../../../config/intelligence.json';
import type { Env } from '../env.ts';
import { logError, nameOf } from '../log.ts';
import { realClock, type Clock } from '../providers/budget.ts';
import { ProviderClient, type Drop, type Transport } from '../providers/client.ts';
import { stampOf } from '../providers/gdelt.ts';
import type { Steps } from '../run/daily.ts';
import { lastEvenings } from '../run/end.ts';
import { TRIES_TO_READ, addTry, slotsLeft, standsOf } from '../storage/intel.ts';
import { gdeltJob, readQuarter } from './gdelt.ts';
import { Failed, Later, type Job, type Result, type Work } from './job.ts';
import { lookJobs } from './look.ts';
import { noticeJobs } from './official/job.ts';
import { macroJobs } from './macro.ts';
import { matcher, type Matcher } from './matcher.ts';
import { secJob } from './sec.ts';
import { gapAfter, isQuiet, quarters, quietEnds } from './slots.ts';

const MINUTE = 60_000, HOUR = 3_600_000;
/** A turn ends before the next one begins. */
const TURN_MS = 13 * MINUTE;
/** The time before the engine began, for what is usual (docs/36-intelligence.md section 4). */
const PAST_HOURS = 30 * 24;
export const PAST = 'the 30 days before';

/** In this order: what is quick and what is news first, and after them what works on what was read. */
export const jobsOf = (m: Matcher = matcher): Job[] => [...(on.macro ? macroJobs : []), ...(on.gdelt ? [gdeltJob(m)] : []), ...(on.sec ? [secJob] : []), ...lookJobs(), ...(on.official ? noticeJobs() : [])];

export interface Engine { env: Env; steps: Steps; clock?: Clock; jobs?: readonly Job[]; matcher?: Matcher; transport?: Transport }

/** The evening run has its time to itself, and as long as it takes: one that began less than six hours ago and has no end is still at work. The news page waits for it too. */
export async function mustWait(db: D1Database, now: number): Promise<boolean> {
  if (isQuiet(now)) return true;
  const [last] = await lastEvenings(db, 1);
  return last?.status === 'running' && now - Date.parse(last.began) < 6 * HOUR;
}

interface Due { source: string; slot: string; number: number }
async function dueNow(db: D1Database, jobs: readonly Job[], now: number): Promise<Due[]> {
  const due: Due[] = [];
  for (const job of jobs) {
    const slots = job.slots(now).filter(s => s.due <= now && now < s.until), stands = await standsOf(db, job.source, slots.map(s => s.id));
    due.push(...slots.flatMap(({ id }) => {
      const stand = stands.get(id);
      return stand && (stand.done || now < Date.parse(stand.at) + gapAfter(stand.tries)) ? [] : [{ source: job.source, slot: id, number: (stand?.tries ?? 0) + 1 }];
    }).slice(0, job.most));
  }
  return due;
}

type Stepped<T> = { value: T } | { failed: string; drop: Drop | null } | { later: true };
/** No answer to any try. To ask it for the next thing would only take the time of the sources after it. */
const isSilent = (error: unknown): boolean => error instanceof Failed && (error.drop?.reason === 'failing' || error.drop?.reason === 'down');

export async function turn({ env, steps, clock = realClock, matcher: m = matcher, jobs = jobsOf(m), transport }: Engine): Promise<{ done: number; failed: number }> {
  const now = (): number => clock.now();
  const { at, due } = await steps.do('what is due', async () => ({ at: now(), due: await mustWait(env.DB, now()) ? [] : await dueNow(env.DB, jobs, now()) })), all = { done: 0, failed: 0 };
  const silent = new Set<string>();
  let startedAt = new Date(at).toISOString();
  for (const { source, slot, number } of due) {
    if (silent.has(source)) continue; // the next turn asks for it
    const job = jobs.find(j => j.source === source)!;
    const work: Work = {
      env, now, sleep: ms => clock.sleep(ms), client: within => new ProviderClient(env, { clock, ...(transport && { transport }), ...(within !== undefined && { within: { sec: within } }) }),
      // What a source did wrong is an answer, not an error: Cloudflare would do the step again at once.
      step: async <T>(name: string, w: () => Promise<T>): Promise<T> => {
        const got = await steps.do(`${source} ${name}`, async (): Promise<Stepped<T>> => {
          if (now() >= at + TURN_MS || await mustWait(env.DB, now())) return { later: true };
          try { return { value: await w() }; } catch (error) { if (error instanceof Failed) return { failed: error.message, drop: error.drop }; if (error instanceof Later) return { later: true }; throw error; }
        });
        if ('failed' in got) throw new Failed(got.failed, got.drop);
        if ('later' in got) throw new Later();
        return got.value; // not there when the step gives nothing back
      },
    };
    let result: Result | { failed: string };
    try { result = await job.work(work, slot); } catch (error) {
      if (error instanceof Later) continue;
      if (isSilent(error)) silent.add(source);
      if (!(error instanceof Failed)) logError('intel', error, { part: source, step: slot });
      result = { failed: error instanceof Failed ? error.message : `it stopped (${nameOf(error)})` };
    }
    const ok = !('failed' in result);
    startedAt = await steps.do(`${source} ${slot} written down`, async () => {
      const finishedAt = new Date(now()).toISOString(), row = 'failed' in result ? { items: 0, kept: 0, bytes: 0, newestAt: null, note: result.failed } : result;
      await addTry(env.DB, { ...row, source, slot, number, ok, startedAt, finishedAt });
      return finishedAt;
    });
    if (ok) all.done++; else all.failed++;
  }
  return all;
}

/** Whether the past is still to be read, and which try that would be. */
export async function pastIsDue(db: D1Database, now: number): Promise<number | null> {
  if (!on.gdelt || await mustWait(db, now)) return null;
  const stand = (await standsOf(db, 'gdelt', [PAST])).get(PAST);
  return !stand ? 1 : stand.done || now < Date.parse(stand.at) + gapAfter(stand.tries) ? null : stand.tries + 1;
}

/** The end of one try at the past. One that has its end already keeps it. */
export const pastEnded = (db: D1Database, number: number, ok: boolean, note: string | null, began: number, now: number): Promise<void> =>
  addTry(db, { source: 'gdelt', slot: PAST, number, ok, items: 0, kept: 0, bytes: 0, newestAt: null, note, startedAt: new Date(began).toISOString(), finishedAt: new Date(now).toISOString() });

/**
 * GDELT's files of the 30 days before that are not read yet, four of them a step, the newest first. The past is done when every one was read or is not there
 * (404): with a file that failed for any other reason it is begun again later, for what is missing. A file that came and could not be read is tried three times.
 */
export async function readPast({ env, steps, clock = realClock, matcher: m = matcher, transport }: Engine, number: number): Promise<{ files: number }> {
  const now = (): number => clock.now();
  const began = await steps.do('begin', () => Promise.resolve(now())), end = async (ok: boolean, files: number, note: string | null): Promise<{ files: number }> => {
    await steps.do('end', () => pastEnded(env.DB, number, ok, note, began, now()));
    return { files };
  };
  // The last day is the turns' own.
  const all = await steps.do('what is missing', () => slotsLeft(env.DB, 'gdelt', quarters(began - 24 * HOUR, PAST_HOURS).map(s => s.id).reverse()));
  const some = async (stamps: string[]): Promise<{ wait: number } | { missing: number; silent: boolean }> => {
    if (await mustWait(env.DB, now())) return { wait: isQuiet(now()) ? quietEnds(now()) - now() : 10 * MINUTE };
    const client = new ProviderClient(env, { clock, ...(transport && { transport }) }), stands = await standsOf(env.DB, 'gdelt', stamps);
    let missing = 0, heard = 0;
    for (const stamp of stamps) {
      const stand = stands.get(stamp);
      if (stand?.done) { heard++; continue; }
      const startedAt = new Date(now()).toISOString(), write = (r: Result, ok: boolean): Promise<void> => addTry(env.DB, { ...r, source: 'gdelt', slot: stamp, number: (stand?.tries ?? 0) + 1, ok, startedAt, finishedAt: new Date(now()).toISOString() });
      try { await write(await readQuarter(env, client, stamp, m), true); heard++; } catch (error) {
        if (!(error instanceof Failed)) throw error;
        await write({ items: 0, kept: 0, bytes: 0, newestAt: null, note: error.message }, false);
        // Now and then GDELT has no file for a quarter of an hour. That is its answer; no answer is something else.
        const isNone = error.drop?.status === 404, isOdd = error.drop?.reason === 'unreadable';
        if (isNone || isOdd) heard++;
        if (!isNone && !(isOdd && (stand?.tries ?? 0) + 1 >= TRIES_TO_READ)) missing++;
      }
    }
    return { missing, silent: heard === 0 };
  };
  let silent = 0, waits = 0, missing = 0;
  for (let k = 0; k < all.length;) {
    const stamps = all.slice(k, k + 4);
    let got: Awaited<ReturnType<typeof some>>;
    try { got = await steps.do(`files up to ${stamps[0]!}${waits ? `, again ${waits}` : ''}`, () => some(stamps)); } catch (error) {
      logError('intel past', error);
      return end(false, k, `it stopped (${nameOf(error)})`);
    }
    if ('wait' in got) { waits++; await steps.sleep(`wait ${waits}`, got.wait); continue; }
    missing += got.missing;
    silent = got.silent ? silent + 1 : 0;
    // The rest is tried again another time, from here.
    if (silent === 3) return end(false, k, 'GDELT did not answer for twelve files in a row');
    k += 4;
  }
  return end(missing === 0, all.length, missing ? `${missing} files did not come` : null);
}
export const turnId = (scheduledMs: number): string => `intel-${stampOf(scheduledMs)}`;
