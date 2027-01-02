// When a round runs (docs/45-broker-spec.md section 3): every minute while there is something to watch, one at a time. And
// who notices when it does not: `lookIn`, on a cron of its own.
import { utcMillis } from '@pentad/core/indicators';
import type { Broker } from './broker.ts';
import { newId, writeIf } from './ledger.ts';
import { notify } from './notify.ts';
import { isRoundDue, lastRound, reconcileWhenDue } from './reconcile.ts';
import type { Desk } from './state.ts';
import { tick } from './watch.ts';
import { logError } from '../log.ts';

/** A round asks the broker nothing more after this long, and only after `LEASE_MS` may the next one start beside it. */
const WORK_MS = 2 * 60_000, LEASE_MS = 3 * 60_000;
/** So long without a good round, while something needs watching, and the Owner is told. */
const LATE_MS = 10 * 60_000, UNREAD_MS = 60 * 60_000;

/** The next close, as the newest comparison by then had it. */
const NEXT_CLOSE = "SELECT note ->> 'next_close' AS at FROM job_runs WHERE step = 'reconcile' AND agent = ?1 AND note IS NOT NULL AND julianday(created_at) <= julianday(?2) ORDER BY rowid DESC LIMIT 1";
/** Whether the newest snapshot has a share in it. */
const SHARES = "SELECT EXISTS (SELECT 1 FROM json_each((SELECT s.positions_json FROM equity_snapshots s WHERE s.account_id = ?1 ORDER BY s.taken_at DESC LIMIT 1)) p WHERE instr(p.value ->> 'symbol', '/') = 0) AS held";

const iso = (ms: number): string => new Date(ms).toISOString();

/** Every minute. Only the first read is made when there is nothing to do. */
export async function minute(desk: Desk, accountId: string): Promise<'nothing to do' | 'another is at work' | 'good' | 'failed'> {
  const last = await lastRound(desk.db, accountId, desk.now());
  if (!last.openSince && !last.note?.held_since && !last.takenOffSince && !isRoundDue(last, desk.now())) return 'nothing to do';
  const startedAt = iso(utcMillis(desk.now()));
  const claimed = await desk.db.prepare(`INSERT INTO broker_rounds (account_id, started_at) VALUES (?1, ?2)
    ON CONFLICT (account_id) DO UPDATE SET started_at = ?2, ended_at = NULL WHERE ended_at IS NOT NULL OR started_at <= ?3`)
    .bind(accountId, startedAt, iso(utcMillis(startedAt) - LEASE_MS)).run();
  if (claimed.meta.changes === 0) return 'another is at work';

  const timed: Desk = { ...desk, broker: until(desk.broker, () => utcMillis(desk.now()) - utcMillis(startedAt) < WORK_MS) };
  const problems: string[] = [];
  // Each on its own: an order that cannot be read must not keep the account from being compared.
  for (const [name, work] of [['orders', () => tick(timed, accountId)], ['account', () => reconcileWhenDue(timed, accountId)]] as const) {
    try {
      if (!(await work())) problems.push(name);
    } catch (error) {
      problems.push(name);
      logError('round', error, { part: name });
    }
  }
  const good = problems.length === 0, now = iso(utcMillis(desk.now()));
  if (!good) await writeIf(desk.db, 'job_runs', { id: newId(now), run_id: null, step: 'round', agent: accountId, started_at: startedAt, finished_at: now, ok: 0, items: null, dropped: problems.length, note: `not finished: ${problems.join(', ')}`, created_at: now }, '1 = 1');
  await desk.db.prepare('UPDATE broker_rounds SET ended_at = ?1, good_at = CASE WHEN ?2 THEN ?1 ELSE good_at END WHERE account_id = ?3 AND started_at = ?4').bind(now, good ? 1 : 0, accountId, startedAt).run();
  return good ? 'good' : 'failed';
}

/** The broker, for as long as the round may work. After that every call fails, so a slow round cannot act beside the next. */
function until(broker: Broker, inTime: () => boolean): Broker {
  return new Proxy(broker, {
    get(target, name) {
      const member: unknown = Reflect.get(target, name, target);
      if (typeof member !== 'function') return member;
      return (...given: unknown[]): unknown => (inTime() ? Reflect.apply(member, target, given) : Promise.reject(new Error('this round has run out of time')));
    },
  });
}

/**
 * Every five minutes, apart from the round because a round that fails, hangs or never starts cannot say so itself. Reads the
 * database only. True when the Owner had to be told; one stretch without a good round is told once, and once more when a close passes in it with
 * shares held, because what was said of their stop-losses is then no longer so.
 */
export async function lookIn(db: D1Database, accountId: string, now: string): Promise<boolean> {
  const last = await lastRound(db, accountId, now), late = utcMillis(now) - LATE_MS;
  // Something that began to need watching a moment ago has not been left alone for ten minutes yet.
  const since = [last.openSince, last.takenOffSince, last.note?.held_since ?? null].filter(at => at !== null).map(utcMillis);
  const goodAt = await db.prepare('SELECT good_at FROM broker_rounds WHERE account_id = ?').bind(accountId).first<string>('good_at');
  // With cash alone nothing is urgent, but an account that could not be compared for an hour is told as well.
  const unread = !last.ok && goodAt !== null && utcMillis(now) - utcMillis(goodAt) >= UNREAD_MS;
  if (!unread && !since.some(at => at <= late)) return false;
  if (goodAt !== null && utcMillis(goodAt) > late) return false;
  // A share's stop-loss is good until the next close, and nobody has placed another one since. A coin's stays.
  // That close is the one after the last good round: a comparison that went well by itself since may speak of the next day's already.
  const close = await db.prepare(NEXT_CLOSE).bind(accountId, goodAt ?? now).first<string>('at');
  const ended = close !== null && utcMillis(now) >= utcMillis(close) && (goodAt === null || utcMillis(close) > utcMillis(goodAt)) && (await db.prepare(SHARES).bind(accountId).first<number>('held')) === 1;
  const stops = ended ? 'A stop-loss on shares ends when New York closes.' : 'Stop-losses at Alpaca stay in place.';
  await notify(db, accountId, { kind: 'safety', category: 'trades', title: 'Pentad is not watching your orders', body: `The check has not worked for 10 minutes. ${stops} Look at your orders in Alpaca's own app.`, symbol: null, link: '/agents', key: `round-late:${goodAt ?? 'never'}${ended ? ':ended' : ''}` }, now);
  return true;
}
