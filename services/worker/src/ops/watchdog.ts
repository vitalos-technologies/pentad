// The watchdog (OPS-001, docs/70-ops-monitoring.md section 1). Every five minutes it looks at each signal, tells the Owner what no
// other part has told, and keeps how each one stands for /api/health and the Agents screen (OPS-002). What stops trading by
// itself does so where it is found: the stops, the comparison with the broker and the round are in ../broker.
import { WATCHED, type Watched } from '@pentad/shared/schemas';
import { utcMillis } from '@pentad/core/indicators';
import trading from '../../../../config/trading.json' with { type: 'json' };
import { lookIn } from '../broker/round.ts';
import { lastRound } from '../broker/reconcile.ts';
import { switchState, turnOn } from '../broker/switch.ts';
import type { Env } from '../env.ts';
import { tryLock } from './lock.ts';
import { MONEY_STEP } from './money-agrees.ts';
import { runIdOf, tellMissed } from '../run/end.ts';
import { london } from '../run/schedule.ts';
import { UNNAMED, UNSEALED, onD1, onR2, verifyJournal } from '../storage/manifest.ts';
import { lastExportCheck, recordJob } from '../run/record.ts';
import { theAccount } from '../storage/account.ts';
import { notify } from '../storage/notify.ts';
import { ENGINE_ONLY } from '../providers/allowances.ts';
import { silentProviders } from '../storage/raw.ts';
import { hadUniverse } from '../storage/universe.ts';
import { logError } from '../log.ts';

/** `off`: there is nothing to watch yet. `unknown`: it could not be looked at. */
export type State = 'ok' | 'bad' | 'off' | 'unknown';
interface Stand { state: State; about?: string | null }
interface Look { db: D1Database; accountId: string; now: string; before: ReadonlyMap<string, { state: State; about: string | null }> }

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const STARTED_BY = 10, SILENT_MS = 5 * MINUTE, WATCH_LATE_MS = 15 * MINUTE;
export const ENDED_BY = 60;
/** The look at the whole journal comes once a day, so a second one that is missed shows. */
const JOURNAL_LATE_MS = 26 * HOUR;
/** One export a day, so this long without one is more than a night that was missed by an hour. */
const EXPORT_LATE_MS = 36 * HOUR;
/** The newest export is looked at once a week, so this long without a look is two Sundays that were missed. */
const EXPORT_CHECK_LATE_MS = 15 * 24 * HOUR;
/** The look at the live version comes every hour, from outside: this long without a good one is not normal, and this long is told. */
const LIVE_LATE_MS = 3 * HOUR, LIVE_TOLD_MS = 12 * HOUR;
/** So many nights without a clear answer are told as well. */
const UNCLEAR_NIGHTS = 3;
/** So long without its seal, an evening was not just interrupted. */
const OPEN_DAYS = 3;

/** Rows of `signals` that are no signal: the watchdog's own mark, the last look at the whole journal, the last try of its lock, and the last look at the live version that ended well. */
const MARK = 'watchdog', CHECK = 'journal_check', LOCK = 'journal_lock', LIVE = 'live_look';

/** A clock time in London so many minutes after the run's start. */
export const after = (minutes: number): string => {
  const [h, m] = trading.run.RUN_TIME_LONDON.split(':').map(Number) as [number, number], at = h * 60 + m + minutes;
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
};
const dayBefore = (date: string): string => new Date(Date.parse(date) - 24 * HOUR).toISOString().slice(0, 10);

/** The evening's run: started by 21:25 and ended by 22:15, UK time. How it ended the run tells itself. */
async function run({ db, accountId, now }: Look): Promise<Stand> {
  const { date: today, time } = london(utcMillis(now)), startedBy = after(STARTED_BY), endedBy = after(ENDED_BY);
  const date = time >= startedBy ? today : dayBefore(today);
  if (!await hadUniverse(db, date)) return { state: 'off' };
  const id = runIdOf(accountId, date);
  const status = await db.prepare('SELECT status FROM v_run_status WHERE run_id = ?').bind(id).first<string>('status');
  if (status === null) {
    if (date === today) await tellMissed(db, date, `It had not started by ${startedBy} UK.`, now);
    return { state: 'bad' };
  }
  if (status !== 'running') return { state: status === 'failed' ? 'bad' : 'ok' };
  if (date === today && time < endedBy) return { state: 'ok' };
  await notify(db, { accountId, kind: 'run_problem', category: 'research', title: 'Daily run incomplete', body: `It had not finished by ${endedBy} UK.`, link: `/runs/${id}`, dedupeKey: `run:${id}:late` }, now);
  return { state: 'bad' };
}

/** The last runs that ended, newest first. */
const ended = async (db: D1Database, accountId: string, n: number): Promise<{ id: string; at: string; began: string }[]> =>
  (await db.prepare(`SELECT r.id, s.since AS at, r.created_at AS began FROM runs r JOIN v_run_status s ON s.run_id = r.id AND s.status <> 'running'
    WHERE r.account_id = ? AND r.kind = 'daily' ORDER BY r.london_date DESC LIMIT ?`).bind(accountId, n).all<{ id: string; at: string; began: string }>()).results;

/** Worked out once for each run that ended, and kept until the next one has. */
const ofRuns = (name: Watched, n: number, work: (l: Look, runs: { id: string; at: string; began: string }[]) => Promise<State>) => async (l: Look): Promise<Stand> => {
  const runs = await ended(l.db, l.accountId, n), about = runs[0]?.id ?? null, last = l.before.get(name);
  if (about === null) return { state: 'off' };
  return last?.about === about && last.state !== 'unknown' ? { state: last.state, about } : { state: await work(l, runs), about };
};

/** More than a tenth of the names had no price in the last run. The run's own word said what was missing. */
const quality = ofRuns('quality', 1, async ({ db }, [last]) => {
  const n = await db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(label = 'No data'), 0) AS none FROM verdicts WHERE run_id = ? AND check_name = 'technicals'").bind(last!.id).first<{ total: number; none: number }>();
  return n!.none * 10 > n!.total ? 'bad' : 'ok';
});

/** A provider that was asked in each of the last two runs and never once answered well. */
const providers = ofRuns('providers', 2, async ({ db }, runs) => {
  const failing = await Promise.all(runs.map(async r => {
    const model = await db.prepare("SELECT SUM(outcome = 'error') > 0 AND SUM(outcome IN ('ok', 'rejected')) = 0 AS silent FROM agent_calls WHERE run_id = ?").bind(r.id).first<number | null>('silent');
    return new Set([...(await silentProviders(db, r.began, r.at)).filter(p => !ENGINE_ONLY.has(p)), ...(model ? ['anthropic'] : [])]);
  }));
  return failing.length === 2 && [...failing[0]!].some(p => failing[1]!.has(p)) ? 'bad' : 'ok';
});

/** The day's limit for the model was reached in the last run, or its day cost more than an ordinary one ever does (ADR-027). That line only tells. The Intelligence Engine has a limit of its own (docs/36-intelligence.md). */
const spend = ofRuns('spend', 1, async ({ db }, [last]) =>
  ((await db.prepare(`SELECT EXISTS (SELECT 1 FROM agent_calls WHERE run_id = ?1 AND outcome = 'skipped_budget')
    OR (SELECT COALESCE(SUM(COALESCE(settled_micro, reserved_micro)), 0) FROM ai_spend WHERE substr(id, 1, 6) <> 'intel:' AND london_date = (SELECT london_date FROM runs WHERE id = ?1)) > ?2 AS hit`)
    .bind(last!.id, Math.round(trading.budgets.AI_DAILY_TELL_USD * 1_000_000)).first<number>('hit')) ? 'bad' : 'ok'));

/** An order the broker has not said a word about for five minutes, in market hours; a coin's market never closes. */
async function orders({ db, accountId, now }: Look): Promise<Stand> {
  const { note } = await lastRound(db, accountId, now);
  const { results } = await db.prepare(`SELECT o.id, o.symbol FROM orders o JOIN v_order_status s ON s.order_id = o.id
    WHERE o.account_id = ? AND (s.status IS NULL OR s.status IN ('created', 'unknown')) AND o.created_at <= ?`).bind(accountId, new Date(utcMillis(now) - SILENT_MS).toISOString()).all<{ id: string; symbol: string }>();
  const silent = results.filter(o => note?.open === true || o.symbol.includes('/'));
  for (const o of silent) await notify(db, { accountId, kind: 'safety', category: 'trades', title: `No answer about your ${o.symbol} order`, body: "Alpaca has not answered for 5 minutes. Look in Alpaca's own app before you order it again.", link: `/orders/${o.id}`, dedupeKey: `order-silent:${o.id}` }, now);
  return { state: silent.length ? 'bad' : 'ok' };
}

const round = async ({ db, accountId, now }: Look): Promise<Stand> => ({ state: await lookIn(db, accountId, now) ? 'bad' : 'ok' });

/** Both stop trading where they are found, so they are bad for as long as trading stands still because of them. */
const stops = async ({ db, accountId }: Look): Promise<Stand> => ({ state: (await switchState(db, accountId)).cause === 'no_stop' ? 'bad' : 'ok' });
async function reconciliation({ db, accountId, now }: Look): Promise<Stand> {
  const { note } = await lastRound(db, accountId, now);
  return { state: (note?.rounds ?? 0) >= 2 || (await switchState(db, accountId)).cause === 'reconciliation' ? 'bad' : 'ok' };
}

/** What the nightly look at the whole journal found, under a name of its own, and whether that look came at all. One that stays
 *  away is told every day, whatever the last one had found: it could not say so itself. */
async function journal({ db, accountId, now }: Look): Promise<Stand> {
  const last = await db.prepare(`SELECT state, checked_at AS at FROM signals WHERE name = '${CHECK}'`).first<{ state: State; at: string }>();
  const since = last?.at ?? await db.prepare('SELECT MIN(created_at) AS at FROM journal_manifests').first<string>('at');
  const open = await db.prepare(`SELECT state FROM signals WHERE name = '${LOCK}'`).first<string>('state') === 'bad';
  if (since === null) return { state: open ? 'bad' : 'off' };
  const late = !(utcMillis(now) - Date.parse(since) <= JOURNAL_LATE_MS); // and so is a time that cannot be read
  if (late) await notify(db, { accountId, kind: 'safety', category: 'trades', title: "Pentad's records were not checked", body: 'The nightly check of all records has not worked for more than a day. Trading goes on as before.', link: '/agents', dedupeKey: `journal:late:${london(utcMillis(now)).date}` }, now);
  return { state: open || last?.state === 'bad' ? 'bad' : late ? 'unknown' : last ? 'ok' : 'off' };
}

/** The last export that can be restored, and the weekly look at one; before the first of either, since there is an account. Told by an issue (scripts/needs_you.mjs), not by a push. */
async function backups({ db, now }: Look): Promise<Stand> {
  const last = await db.prepare("SELECT COALESCE((SELECT MAX(finished_at) FROM job_runs WHERE step = 'export' AND ok = 1), (SELECT MIN(created_at) FROM accounts)) AS at").first<string>('at');
  const check = await lastExportCheck(db), looked = check?.at ?? await db.prepare('SELECT MIN(created_at) AS at FROM accounts').first<string>('at');
  const since = (at: string | null): number => utcMillis(now) - Date.parse(at ?? '');
  return { state: since(last) <= EXPORT_LATE_MS && check?.ok !== false && since(looked) <= EXPORT_CHECK_LATE_MS ? 'ok' : 'bad' };
}

/** What was told by POST /api/health. A look that found something, or could not find out, says nothing and so counts as none. Before the first one there is nothing to miss. */
async function live_version({ db, accountId, now }: Look): Promise<Stand> {
  const at = await db.prepare(`SELECT checked_at AS at FROM signals WHERE name = '${LIVE}'`).first<string>('at');
  if (at === null) return { state: 'off' };
  const ago = utcMillis(now) - utcMillis(at);
  if (ago > LIVE_TOLD_MS) await notify(db, { accountId, kind: 'look_late', category: 'trades', title: 'Pentad was not checked from outside', body: 'For more than 12 hours nobody has checked that the running app is the one we deployed. Pentad goes on as before.', link: '/agents', dedupeKey: `look-late:${london(utcMillis(now)).date}` }, now);
  return { state: ago > LIVE_LATE_MS ? 'bad' : 'ok' };
}

/** What the nightly comparison of the screens' money left behind (./money-agrees.ts, ADR-028). It tells, and stops nothing. A row older than a day and a bit is of no use:
 *  there may be nothing to compare since then, and that the night did not come at all the journal's own look says. */
async function money({ db, accountId, now }: Look): Promise<Stand> {
  const last = await db.prepare(`SELECT id, ok, note, started_at AS at FROM job_runs WHERE step = '${MONEY_STEP}' ORDER BY started_at DESC LIMIT 1`).first<{ id: string; ok: number; note: string | null; at: string }>();
  if (!last || !(utcMillis(now) - Date.parse(last.at) <= JOURNAL_LATE_MS)) return { state: 'off' };
  if (last.ok === 1) return { state: 'ok' };
  if (last.note === null) return { state: 'unknown' }; // the comparison itself failed: no screen is known to be wrong
  await notify(db, { accountId, kind: 'money_differs', category: 'trades', title: 'Two amounts in Pentad do not agree', body: 'The nightly check found a screen that differs from another one or from the records. Trading goes on as before.', link: '/agents', dedupeKey: last.id }, now);
  return { state: 'bad' };
}

const LOOKS: Record<Watched, (l: Look) => Promise<Stand>> = { run, quality, orders, round, stops, reconciliation, providers, spend, journal, backups, live_version, money };

const keep = (db: D1Database, name: string, { state, about = null }: Stand, now: string): D1PreparedStatement =>
  db.prepare(`INSERT INTO signals (name, state, since, about, checked_at) VALUES (?1, ?2, ?3, ?4, ?3)
    ON CONFLICT (name) DO UPDATE SET since = CASE WHEN state = ?2 THEN since ELSE ?3 END, state = ?2, about = ?4, checked_at = ?3`).bind(name, state, now, about);

/** One row, written over, by our own clock and at most once a minute. */
export const lookedWell = (db: D1Database, now: string): D1PreparedStatement =>
  db.prepare(`INSERT INTO signals (name, state, since, checked_at) VALUES ('${LIVE}', 'ok', ?1, ?1) ON CONFLICT (name) DO UPDATE SET checked_at = ?1 WHERE checked_at <= ?2`).bind(now, new Date(utcMillis(now) - MINUTE).toISOString());

/** Every five minutes. Each look is on its own: one that cannot be made never keeps the others from being made. On sample data only the round is looked at. */
export async function watchdog(env: Env, now: string): Promise<void> {
  const { DB: db } = env, accountId = await theAccount(db), mark = keep(db, MARK, { state: 'ok' }, now);
  // Production has no account before live data. There is nothing to look at then, but that this runs has to show (scripts/gate_health.mjs).
  if (accountId === null) { await mark.run(); return; }
  const { results } = await db.prepare('SELECT name, state, about FROM signals').all<{ name: string; state: State; about: string | null }>();
  const look: Look = { db, accountId, now, before: new Map(results.map(r => [r.name, r])) };
  const found = await Promise.all((env.DATA_SOURCE === 'live' ? WATCHED : ['round'] as const).map(async (name): Promise<[Watched, Stand]> => {
    try {
      return [name, await LOOKS[name](look)];
    } catch (error) {
      logError('watchdog', error, { signal: name });
      return [name, { state: 'unknown', about: look.before.get(name)?.about ?? null }];
    }
  }));
  // Its own mark comes last and only after all the others: `watchTheWatchdog` reads it.
  await db.batch([...found.map(([name, s]) => keep(db, name, s, now)), mark]);
}

/** The mark, or where there is none yet, the moment from which one was due: when the table came, or the account if that is newer. */
const MARKED = `SELECT name, state, checked_at AS at FROM signals WHERE name = '${MARK}' UNION ALL SELECT '${MARK}', 'unknown', MAX(a.at, COALESCE((SELECT strftime('%Y-%m-%dT%H:%M:%fZ', MAX(applied_at)) FROM d1_migrations WHERE name LIKE '%_signals.sql'), ''))
  FROM (SELECT MIN(created_at) AS at FROM accounts) a WHERE a.at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM signals WHERE name = '${MARK}')`;

/** On the every-minute cron, because a cron that is dead cannot say so itself. The watchdog looks at that one in turn (`round`). */
export async function watchTheWatchdog(db: D1Database, now: string): Promise<boolean> {
  const at = await db.prepare(MARKED).first<string>('at');
  if (at === null || utcMillis(now) - utcMillis(at) <= WATCH_LATE_MS) return false;
  const accountId = await theAccount(db);
  if (accountId !== null) await notify(db, { accountId, kind: 'safety', category: 'trades', title: 'Pentad is not watching itself', body: 'The check of the daily run, the orders and the stops has not worked for 15 minutes. Stop-losses at Alpaca stay in place.', link: '/agents', dedupeKey: `watchdog-late:${at}` }, now);
  return true;
}

/** What the last look at the whole journal found: counts only, because /api/health shows it. */
export interface Journal { at: string; manifests: number; rows: number; faults: number }

/** Once a night, after the evening's seal: the whole journal, from its first day. A record that was changed stops trading. */
export async function checkJournal(env: Env, now: string): Promise<Journal | null> {
  const accountId = await theAccount(env.DB);
  if (accountId === null) return null;
  const { manifests, rows, faults } = await verifyJournal(onD1(env.DB), onR2(env.RAW), now);
  if (!manifests && !faults.length) return null;
  if (faults.length) {
    const title = "Pentad's records do not add up", changed = faults.some(f => f.what !== UNNAMED && f.what !== UNSEALED);
    // What has no day, such as a file without one in its name, gives no number of days. Date.parse and not utcMillis: that one throws, and the check would end before it stops and tells.
    const first = faults.map(f => f.date).sort()[0]!, days = Math.floor((utcMillis(now) - Date.parse(`${first}T00:00:00.000Z`)) / (24 * HOUR));
    const why = changed ? 'Nothing is traded until that is explained.'
      : !(days >= OPEN_DAYS) ? 'An evening was not sealed as it should be. The next one should put that right. Trading goes on.'
        : `An evening has not been sealed for ${days} days. That is no passing fault any more and needs a look. Trading goes on.`;
    // Stopped already, for another reason: then the switch says nothing new, and the Owner still has to know.
    if (!changed || !await turnOn(env.DB, accountId, 'journal', `${title}. ${why}`, now)) await notify(env.DB, { accountId, kind: 'safety', category: 'trades', title, body: why, link: '/agents', dedupeKey: changed ? `journal:changed:${first}:${faults.length}` : `journal:unsealed:${london(utcMillis(now)).date}` }, now);
  }
  const found: Journal = { at: now, manifests, rows, faults: faults.length };
  await keep(env.DB, CHECK, { state: faults.length ? 'bad' : 'ok', about: JSON.stringify(found) }, now).run();
  return found;
}

/** Once a night, on sample data too: whether the lock on the journal's files holds against this very Worker (./lock.ts). */
export async function checkLock(env: Env, now: string): Promise<boolean | null> {
  const { DB: db } = env, date = london(utcMillis(now)).date;
  const about = await db.prepare(`SELECT about FROM signals WHERE name = '${LOCK}'`).first<string>('about'), last = about ? JSON.parse(about) as { made: boolean; unclear: number } : { made: false, unclear: 0 };
  const { holds, why } = await tryLock(env, last.made), unclear = holds === null ? last.unclear + 1 : 0;
  // A file that is gone is made again the next night.
  await keep(db, LOCK, { state: holds === null ? 'unknown' : holds ? 'ok' : 'bad', about: JSON.stringify({ made: holds === true || (holds === null && last.made), unclear, why }) }, now).run();
  await recordJob(db, { id: `journal-lock-${date}`, runId: `journal-lock-${date}`, step: 'journal lock', startedAt: now, finishedAt: now, ok: holds === true, items: 0, dropped: 0, costMicroUsd: 0, note: why });
  const accountId = await theAccount(db);
  if (accountId === null || env.APP_ENV === 'local' || holds === true || (holds === null && unclear < UNCLEAR_NIGHTS)) return holds;
  await notify(db, { accountId, kind: 'safety', category: 'trades', link: '/agents', dedupeKey: `journal-lock:${date}`, title: holds === null ? "The lock on Pentad's records could not be checked" : "The lock on Pentad's records does not hold",
    body: holds === null ? `For ${unclear} nights it was not clear whether it holds. The records themselves are checked as always. Trading goes on.` : 'Their files in Cloudflare could be changed or deleted. The records themselves are checked as always. Trading goes on.' }, now);
  return holds;
}

/** What is not as it should be, for the Agents screen's one line: bad, or not to be looked at. "watchdog": the look itself is late. */
export const notNormal = (rows: readonly { name: string; state: State; at: string }[], now: number): (Watched | 'watchdog')[] => [
  ...WATCHED.filter(n => rows.some(r => r.name === n && (r.state === 'bad' || r.state === 'unknown'))),
  ...(rows.some(r => r.name === MARK && now - utcMillis(r.at) > WATCH_LATE_MS) ? ['watchdog' as const] : []),
];
export const readSignals = (db: D1Database): D1PreparedStatement => db.prepare(`SELECT name, state, checked_at AS at FROM signals WHERE name <> '${MARK}' UNION ALL ${MARKED}`);

export interface Stands { signals: Partial<Record<Watched, { state: State; since: string }>>; watchedAt: string | null; journal: Journal | null; /** The last night's try at the lock on the journal's files. */ lock: { at: string; state: 'ok' | 'bad' | 'unknown'; why: string } | null }
/** How everything stood at the last look. */
export async function stands(db: D1Database): Promise<Stands> {
  const { results } = await db.prepare('SELECT name, state, since, about, checked_at AS at FROM signals').all<{ name: string; state: State; since: string; about: string | null; at: string }>();
  const by = new Map(results.map(r => [r.name, r])), about = by.get(CHECK)?.about, lock = by.get(LOCK);
  return {
    signals: Object.fromEntries(WATCHED.flatMap(n => { const r = by.get(n); return r ? [[n, { state: r.state, since: r.since }]] : []; })),
    watchedAt: by.get(MARK)?.at ?? null, journal: about ? JSON.parse(about) as Journal : null,
    lock: lock ? { at: lock.at, state: lock.state as 'ok' | 'bad' | 'unknown', why: (JSON.parse(lock.about ?? '{}') as { why?: string }).why ?? '' } : null,
  };
}
