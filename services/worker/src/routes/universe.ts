// A list of names that waits (ADR-019): what is in it, "Use this list" and "Build it again" (docs/47-api.md section 3).
// Neither asks for the passkey. Whoever has the app open can let in only a list that Pentad built itself, and every buy still needs the
// passkey on a screen that names the share. BEFORE REAL MONEY, or if an order could ever go without a passkey, decide this again.
import { Hono, type Context } from 'hono';
import { LetInSent, type WaitingList } from '@pentad/shared/schemas';
import type { App } from '../env.ts';
import { ENDED_BY, after } from '../ops/watchdog.ts';
import { runIdOf } from '../run/end.ts';
import { fail } from '../respond.ts';
import { BUILD_CALLS, buildFits, missed } from '../run/build-universe.ts';
import { ASKED, letIn, newListNotice, newestWaiting, tooOld, type Waiting } from '../run/let-in.ts';
import { WAITS_AS } from '../run/record.ts';
import { london } from '../run/schedule.ts';
import { startOnce } from '../run/workflow.ts';
import { ensureAccount, theAccount } from '../storage/account.ts';
import { heldNames } from '../storage/names.ts';
import { notice } from '../storage/notify.ts';
import { ownerDidIfChanged, ownerDidOnce } from '../storage/owner.ts';
import { companyNames, lastChange, openMembers } from '../storage/universe.ts';
import { goodAnswers, usageOf } from '../storage/raw.ts';

type Ctx = Context<App>;
const NOTHING = 'Nothing was changed.', BUILD = 'universe_build', LET_IN = 'universe_let_in';
/** Each build spends calls that the evening run needs too. One that fails counts as well. */
const BUILDS_A_DAY = 3;
const ENDED = ['complete', 'errored', 'terminated', 'unknown'];
const buildId = (day: string, n: number): string => `${ASKED}${day}-${n}`;

const today = (): { now: string; day: string; time: string } => { const ms = Date.now(), { date, time } = london(ms); return { now: new Date(ms).toISOString(), day: date, time }; };
const NONE = { waiting: null, in_force: null, building: false, progress: null, builds_left: 0, failed: null };
const answer = (c: Ctx, now: string, what: Pick<WaitingList, keyof typeof NONE>): Response =>
  c.json({ as_of: now, mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo', ...what } satisfies WaitingList);

/** The last build the Owner asked for, and how many there were today. */
async function builds(c: Ctx, account: string, day: string): Promise<{ last: string | null; today: number }> {
  const got = await c.env.DB.prepare(`SELECT (SELECT subject_id FROM owner_actions WHERE account_id = ?1 AND action = ?2 ORDER BY rowid DESC LIMIT 1) AS last,
    (SELECT COUNT(*) FROM owner_actions WHERE account_id = ?1 AND action = ?2 AND subject_id LIKE ?3) AS today`).bind(account, BUILD, `${ASKED}${day}-%`).first<{ last: string | null; today: number }>();
  return got!;
}
/** The one asked for last, or the month's own. */
async function isBuilding(c: Ctx, last: string | null, day: string): Promise<boolean> {
  const states = await Promise.all([last, `universe-${day}`].map(async id => (id === null ? null : c.env.BUILD_UNIVERSE!.get(id).then(i => i.status(), () => null))));
  return states.some(s => s !== null && !ENDED.includes(s.status));
}

/** Counted from the calls on record since the Owner asked, or for the month's own build since midnight. */
async function progressOf(c: Ctx, account: string, last: string | null, day: string): Promise<NonNullable<WaitingList['progress']>> {
  const at = last?.startsWith(`${ASKED}${day}-`) ? await c.env.DB.prepare('SELECT created_at AS at FROM owner_actions WHERE account_id = ? AND action = ? AND subject_id = ?').bind(account, BUILD, last).first<string>('at') : null;
  const of = BUILD_CALLS - 1;
  return { read: Math.min(of, await goodAnswers(c.env.DB, 'sec', 'sec.submissions', at ?? `${day}T00:00:00.000Z`)), of };
}

/** From a quarter of an hour before the evening run until it has ended, or until it should have. */
async function isRunTime(c: Ctx, account: string, day: string, time: string): Promise<boolean> {
  if (time < after(-15) || time >= after(ENDED_BY)) return false;
  const status = await c.env.DB.prepare('SELECT status FROM v_run_status WHERE run_id = ?').bind(runIdOf(account, day)).first<string>('status');
  return status === null || status === 'running';
}

/** Why the last build the Owner asked for gave no list, or null: also when a list has come since, by any way. Asked only once it has ended. */
async function whyFailed(c: Ctx, account: string, last: string | null): Promise<string | null> {
  if (last === null) return null;
  const row = await c.env.DB.prepare("SELECT ok, note, finished_at AS at FROM job_runs WHERE id = ? AND step = 'universe'").bind(last).first<{ ok: number; note: string | null; at: string }>();
  const since = row?.at ?? await c.env.DB.prepare('SELECT created_at AS at FROM owner_actions WHERE account_id = ? AND action = ? AND subject_id = ?').bind(account, BUILD, last).first<string>('at');
  const came = await c.env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM job_runs WHERE step = 'universe' AND finished_at >= ?1 AND (ok = 1 OR instr(note, ?2) > 0)) OR EXISTS (SELECT 1 FROM owner_actions WHERE account_id = ?3 AND action = ?4 AND created_at >= ?1) AS came`)
    .bind(since, WAITS_AS, account, LET_IN).first<number>('came');
  if (came) return null;
  const why = /^refused: ([^;]+)/.exec(row?.note ?? '')?.[1];
  return why === undefined ? 'The last build did not finish.' : `The last build gave no list: ${why}.`;
}

type Change = Pick<NonNullable<WaitingList['waiting']>, 'comes_in' | 'goes_out'>;
/** Against the list in force now. */
async function changeOf(c: Ctx, account: string, waiting: Waiting, day: string): Promise<Change> {
  const now = (await openMembers(c.env.DB)).map(m => m.symbol), next = new Set(waiting.members.map(m => m.symbol)), had = new Set(now), out = now.filter(s => !next.has(s));
  const [names, held] = await Promise.all([companyNames(c.env.DB, out, day), heldNames(c.env.DB, account)]);
  return {
    comes_in: waiting.members.filter(m => !had.has(m.symbol)).map(m => ({ symbol: m.symbol, name: m.name, group: m.group })),
    goes_out: out.map(symbol => ({ symbol, name: names.get(symbol) ?? symbol, held: held.has(symbol) })).sort((a, b) => Number(b.held) - Number(a.held)),
  };
}
async function show(c: Ctx, account: string, now: string, day: string): Promise<Response> {
  const [found, asked, last] = await Promise.all([newestWaiting(c.env.DB, c.env.RAW, day), builds(c, account, day), lastChange(c.env.DB)]);
  const building = await isBuilding(c, asked.last, day), builds_left = Math.max(0, BUILDS_A_DAY - asked.today), [failed, progress] = building ? [null, await progressOf(c, account, asked.last, day)] : [await whyFailed(c, account, asked.last), null];
  const all = { in_force: last && { version: last.version, comes_in: last.came.length, goes_out: last.went.length }, building, progress, builds_left, failed };
  if (!found) return answer(c, now, { ...all, waiting: null });
  const { name, waiting } = found, of = (group: string): number => waiting.members.filter(m => m.group === group).length;
  return answer(c, now, { ...all, waiting: {
    name, built_on: waiting.londonDate, first: waiting.replaces === null, counts: { us: of('us'), global: of('global'), crypto: of('crypto') },
    ...await changeOf(c, account, waiting, day), left_out: missed(waiting.dropped ?? []),
    can_use: !tooOld(name, day),
  } });
}
/** Sample data has no list of its own, so nothing here does anything on it. */
const isReal = (c: Ctx): boolean => c.env.DATA_SOURCE === 'live' && c.env.BUILD_UNIVERSE !== undefined;
const noList = (c: Ctx): Response => fail(c, 409, 'no_list', `No list of stocks is waiting. ${NOTHING}`);
const running = (c: Ctx): Response => fail(c, 409, 'building', `A new list is being built. Wait until it is ready. ${NOTHING}`);

export const universe = new Hono<App>()
  .get('/waiting', async c => {
    const { now, day } = today();
    return isReal(c) ? show(c, await theAccount(c.env.DB) ?? '', now, day) : answer(c, now, NONE);
  })
  .post('/let-in', async c => {
    const body = LetInSent.safeParse(await c.req.json().catch(() => null)), { now, day } = today();
    if (!body.success) return fail(c, 400, 'bad_request', `Say which list. ${NOTHING}`);
    if (!isReal(c)) return noList(c);
    const { DB, RAW } = c.env, account = await ensureAccount(c.env), found = await newestWaiting(DB, RAW, day);
    if (!found) return noList(c);
    const { name, waiting } = found, moved = (): Response => fail(c, 409, 'list_moved', `This is not the newest list any more. Look at it again. ${NOTHING}`);
    if (name !== body.data.name) return moved();
    if (tooOld(name, day)) return fail(c, 409, 'too_old', `This list has waited too long. Build it again. ${NOTHING}`);
    if (await isBuilding(c, (await builds(c, account, day)).last, day)) return running(c);
    const { comes_in, goes_out } = await changeOf(c, account, waiting, day), held = goes_out.filter(n => n.held).map(n => n.symbol);
    const done = await letIn({ db: DB, bucket: RAW, name, londonDate: day, now, accountId: account, also: version => [
      ownerDidIfChanged(DB, account, LET_IN, { kind: 'universe', id: name }, { version, comes_in: comes_in.map(n => n.symbol), goes_out: goes_out.map(n => n.symbol), held }, now),
      notice(DB, newListNotice({ accountId: account, version, builtOn: waiting.londonDate, came: comes_in.length, went: goes_out.length, held: held.length, byTap: true }), now, 'changes() > 0'),
    ] });
    return done.outcome === 'saved' && done.added > 0 ? show(c, account, now, day) : moved();
  })
  .post('/build', async c => {
    const { now, day, time } = today();
    if (!isReal(c)) return noList(c);
    const account = await ensureAccount(c.env), asked = await builds(c, account, day);
    if (await isBuilding(c, asked.last, day)) return running(c);
    if (await isRunTime(c, account, day, time)) return fail(c, 409, 'run_time', `The evening run needs the providers now. Try again once it has ended, at ${after(ENDED_BY)} UK at the latest. ${NOTHING}`);
    if (asked.today >= BUILDS_A_DAY) return fail(c, 409, 'no_builds_left', `The list was built ${BUILDS_A_DAY} times today. Try again tomorrow. ${NOTHING}`);
    // The evening run comes first: a build that might take its calls is not begun.
    if (!buildFits((await usageOf(c.env.DB, 'sec', Date.now())).today)) return fail(c, 409, 'calls_kept', `The calls to SEC that are left today are kept for the evening run. Try again tomorrow. ${NOTHING}`);
    // Counted before it starts, and of two taps at the same moment only one counts and starts.
    const id = buildId(day, asked.today + 1);
    if (!(await ownerDidOnce(c.env.DB, account, BUILD, { kind: 'universe', id }, {}, now).run()).meta.changes) return running(c);
    await startOnce(c.env.BUILD_UNIVERSE!, id, day);
    return show(c, account, now, day);
  });
