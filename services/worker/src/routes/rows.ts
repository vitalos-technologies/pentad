// What several screens read, from stored rows only. A route asks here and shapes the answer; it works nothing out itself.
// Everything is of one account. What is not stored is null, and the screen says that it is not known.
import trading from '../../../../config/trading.json';
import { parseDecimal } from '@pentad/core/decimal';
import { changeBps } from '@pentad/core/discover';
import type { Run, Today } from '@pentad/shared/schemas';
import { london } from '../run/schedule.ts';
import { EXPIRED, WAITING, isLive, isOver, type ExpiredBecause, type ProposalStatus } from '../broker/ledger.ts';
import { barsAsOf, finalAt } from '../storage/bars.ts';
import { countOf } from '../storage/members.ts';
import type { Close } from './quotes.ts';

const DAY = 86_400_000;
const { RUN_TIME_LONDON } = trading.run;
export type RunStatus = NonNullable<Run['run']>['status'];

/** Null before anything has made it. A read never makes it: that would change something (API-002). */
export const accountOf = (db: D1Database): Promise<string | null> => db.prepare('SELECT id FROM accounts ORDER BY created_at, id LIMIT 1').first<string>('id');

/** Symbols in the newest snapshot of the account, as a table for `IN`. Expects the account at ?1. */
export const HELD = "(SELECT p.value ->> 'symbol' FROM json_each((SELECT s.positions_json FROM equity_snapshots s WHERE s.account_id = ?1 ORDER BY s.taken_at DESC LIMIT 1)) p)";
/** How a row shows a name. Without a stored name it is only its ticker. */
export const named = (symbol: string, name: string | null): { symbol: string; sub: string; logo: null } => ({ symbol, sub: symbol.includes('/') ? `${name ?? symbol} · Crypto` : name ?? symbol, logo: null });

/** The account's value at the newest snapshot: at a US close or a fill. */
export const lastValue = (db: D1Database, account: string): D1PreparedStatement => db.prepare('SELECT taken_at AS at, created_at AS written, session_date AS date, value_cents AS value, cash_cents AS cash, positions_json AS positions FROM equity_snapshots WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1').bind(account);
/** Where a proposal stands now: an approval lasts ten minutes, and nothing outlives the time the next evening run was due. The broker's own checks read it the same way. */
export const statusNow = (p: { status: ProposalStatus; since: string; initial: ProposalStatus; madeAt: string; /** Of an order of the Owner's own, which has its own end. Left out where none can be. */ origin?: 'owner' | null; runBegan?: number }, now: string): ProposalStatus => {
  if (p.initial === 'blocked') return 'blocked';
  if (!WAITING.includes(p.status)) return p.status;
  return isOver({ madeAt: p.madeAt, origin: p.origin ?? null, runBegan: p.runBegan ?? 0 }, now, RUN_TIME_LONDON) ? 'expired' : p.status === 'approved' && !isLive(p.since, now) ? 'awaiting_approval' : p.status;
};
/** Why it expired. Null when it has not, or when the journal does not say. One that is too old may not be written down as expired yet. */
export const expiredBecause = (p: Parameters<typeof statusNow>[0] & { note: string | null }, now: string): ExpiredBecause | null => {
  if (statusNow(p, now) !== 'expired') return null;
  return p.status === 'expired' ? (Object.keys(EXPIRED) as ExpiredBecause[]).find(k => EXPIRED[k] === p.note) ?? null : p.origin !== 'owner' ? 'too_old' : p.runBegan === 1 ? 'newer_run' : 'own_lapsed';
};
/** Nothing made before this can still wait: it is longer than from one evening run to the next, on the day the clocks go back too. */
export const stillOpen = (now: string): string => new Date(Date.parse(now) - 26 * 3_600_000).toISOString();
/** `WAITING` as a list for `IN`. */
export const WAITS = `(${WAITING.map(s => `'${s}'`).join(', ')})`;
export const firstPin = (db: D1Database, account: string): D1PreparedStatement => db.prepare('SELECT symbol FROM watchlist_items WHERE account_id = ? ORDER BY slot LIMIT 1').bind(account);

export interface RunHead { id: string; status: RunStatus; note: string | null; startedAt: string; finishedAt: string | null; coinsOnly: boolean; total: number; done: number; practice: boolean }
interface HeadRow { id: string; status: RunStatus; note: string | null; since: string; started: string; opened: number; session: string | null; total: number; done: number; practice: number }
/** The names of a run `e` that are researched. */
export const DONE = '(SELECT COUNT(*) FROM (SELECT v.symbol FROM verdicts v LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.run_id = e.run_id GROUP BY v.symbol HAVING COUNT(*) = 3 AND SUM(v.reused_from IS NOT NULL AND c.reject_reason IS NOT NULL) = 0))';
/**
 * One evening run, or the newest. A run is known by its events, and its id ends with its day: one that could not start has no row of its own. A name counts
 * as researched when all three checks were made in this run; one carried over from an earlier day does not.
 */
export const runHead = (db: D1Database, account: string, id: string | null): D1PreparedStatement => db.prepare(
  `SELECT e.run_id AS id, e.status, e.note, e.since, e.started, r.id IS NOT NULL AS opened, r.us_session_date AS session,
     ${countOf('r.universe_version')} AS total,
     ${DONE} AS done,
     ${PRACTICE} AS practice
   FROM v_run_status e LEFT JOIN runs r ON r.id = e.run_id
   WHERE substr(e.run_id, 1, length(?1)) = ?1 AND (?2 IS NULL OR e.run_id = ?2) ORDER BY e.run_id DESC LIMIT 1`,
).bind(`daily-${account}-`, id);
/** Whether an evening was a practice one (ADR-020): it made proposals that can never become an order, or wrote the practice report, which an evening without proposals does too. */
export const PRACTICE = "(EXISTS (SELECT 1 FROM proposals d WHERE d.run_id = e.run_id AND d.mode = 'dry') OR EXISTS (SELECT 1 FROM job_runs j WHERE j.run_id = e.run_id AND j.step = 'report' AND j.note LIKE 'report: reports/practice/%'))";
export const headOf = (row: unknown): RunHead | null => {
  const r = row as HeadRow | undefined;
  if (!r) return null;
  const over = r.status !== 'running' && r.status !== 'scheduled';
  return { id: r.id, status: r.status, note: r.note, startedAt: r.started, finishedAt: over ? r.since : null, coinsOnly: r.opened === 1 && r.session === null, total: r.total, done: Math.min(r.done, r.total), practice: r.practice === 1 };
};

/** The next time it is 21:15 in London, whatever the clocks do. */
export function nextRunAt(now: number): string {
  for (let k = 0; ; k++) {
    const at = Date.parse(`${london(now + k * DAY).date}T${RUN_TIME_LONDON}:00Z`);
    const next = london(at).time === RUN_TIME_LONDON ? at : at - 3_600_000;
    if (next > now) return new Date(next).toISOString();
  }
}

/** The last close that is final and the move from the one before it. A name without a close is left out. */
export async function lastCloses(db: D1Database, symbols: readonly string[], now: string): Promise<Map<string, Close>> {
  const quotes = new Map<string, Close>();
  if (!symbols.length) return quotes;
  // Two weeks reach over any run of holidays.
  const bars = (await barsAsOf(db, symbols, new Date(Date.parse(now) - 14 * DAY).toISOString().slice(0, 10), now.slice(0, 10), now)).filter(b => b.fetchedAt >= finalAt(b));
  for (const symbol of symbols) {
    const [before, last] = [undefined, ...bars.filter(b => b.symbol === symbol)].slice(-2);
    const move = last && before ? changeBps(parseDecimal(last.close), parseDecimal(before.close)) : null;
    if (last) quotes.set(symbol, { price: last.close, changeBps: move === null ? null : Number(move), day: last.sessionDate });
  }
  return quotes;
}

export type Mark = Today['watchlist'][number]['signals']['F'];

/** The newest evening run that finished, for the account at ?1. */
export const LATEST = "(SELECT s.run_id FROM v_run_status s JOIN runs r ON r.id = s.run_id WHERE r.account_id = ?1 AND r.kind = 'daily' AND s.status IN ('complete', 'degraded') ORDER BY r.london_date DESC LIMIT 1)";
