// Grading the calls and the checks against what the price did next (SCR-010 to SCR-012, SCR-014). The rule is
// packages/core/grading; this finds what is due and stores the answer. A grade is a journal row and is never changed.
//
// A call is graded every day until its horizon, because the Scorecard shows how it stands. A check is stored once, at the
// horizon: 150 names with three checks each would otherwise add some 2,000 rows a day that no screen shows.
import config from '../../../../config/trading.json';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { gradeFromSessions, signalAsAction, type Action, type SessionPrices } from '@pentad/core/grading';
import type { AssetClass } from '@pentad/core/indicators';
import { tradingRules } from '@pentad/core/rules';
import type { Signal } from '@pentad/core/technicals';
import type { Env } from '../env.ts';
import { utcDays } from '../run/history.ts';
import { barsAsOf, firstOpen, type StoredBar } from '../storage/bars.ts';
import { membersOfVersion } from '../storage/members.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { isWholeDay } from './bars.ts';
import { sessionOf, type Run, type StepResult } from './run.ts';

const RULES = tradingRules(config).grading;
/**
 * What has no final grade after this many days, because its prices never came, is let go: it keeps the last grade it had, as
 * its final one, and is wrong when it never had one. A share that crashes is the likeliest to lose its prices, so leaving
 * such calls out would flatter the hit rate. A final grade with fewer days than the horizon is one of these.
 */
const GIVE_UP_DAYS = 30;
/** How far back anything is still looked for, in case no run came on the day it should have been let go. */
const LOOK_BACK_DAYS = 90;
const daysBefore = (date: string, days: number): string => new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);

interface Due {
  kind: 'call' | 'check';
  id: string;
  symbol: string;
  action: Action;
  /** The evening it was decided on. */
  madeOn: string;
  /** What was paid or got for it, when the call became an order. */
  fill: string | null;
  usOpen: boolean;
  /** The last grade stored for it: reference, mark, move, elapsed and grade. */
  last: Record<string, string | number> | null;
}

export async function gradeStep(env: Pick<Env, 'DB'>, run: Run): Promise<StepResult> {
  const db = env.DB;
  const due = await dueOn(db, run);
  const classOf = new Map((await membersOfVersion(db, run.universeVersion, [...new Set(due.map(d => d.symbol))])).map(m => [m.symbol, m.assetClass]));
  const grades: Record<string, string | number>[] = [];
  const oldest = daysBefore(run.londonDate, GIVE_UP_DAYS), isLate = (d: Due): boolean => d.madeOn < oldest;
  // A name that was never in the universe was bought outside Pentad: its Hold is nobody's judgement and is not graded.
  const missing = new Set(due.filter(d => !classOf.has(d.symbol) && !isLate(d)).map(d => d.symbol));
  let letGo = 0;

  for (const assetClass of ['us_equity', 'crypto'] as const) {
    // On a day the US market is closed a share's checks are the last session's again: graded once, not twice.
    const mine = due.filter(d => classOf.get(d.symbol) === assetClass && (d.kind === 'call' || assetClass === 'crypto' || d.usOpen));
    if (mine.length === 0) continue;
    const from = mine.reduce((a, d) => (d.madeOn < a ? d.madeOn : a), run.londonDate);
    // The whole universe is read, and not only what is due: a hole that all the due names share must show as well.
    const names = [...classOf].filter(([symbol, c]) => c === assetClass && (assetClass === 'us_equity' || mine.some(d => d.symbol === symbol))).map(([symbol]) => symbol);
    const bars = (await barsAsOf(db, names, from, sessionOf(run, assetClass), run.asOf)).filter(b => isWholeDay(b));
    const sessions = assetClass === 'crypto' ? utcDays(from, run.coinSession) : [...new Set([...bars.map(b => b.sessionDate), ...await sessionsOfRuns(db, run, from)])].sort();
    const barOf = new Map(bars.map(b => [`${b.symbol} ${b.sessionDate}`, b]));
    for (const d of mine) {
      const wanted = sessions.filter(s => s > d.madeOn).slice(0, RULES.horizonSessions);
      const own = wanted.map(s => barOf.get(`${d.symbol} ${s}`));
      const hole = own.findIndex(b => b === undefined);
      const after = own.slice(0, hole === -1 ? undefined : hole) as StoredBar[]; // a later day never stands in for the missing one
      let grade: Record<string, string | number> | null = null;
      try {
        if (after.length > 0) grade = gradeOne(d, after, d.fill === null ? null : await fillToday(db, run, d, after[0]!, assetClass), assetClass);
      } catch {
        missing.add(d.symbol);
      }
      if (hole !== -1) missing.add(d.symbol);
      if (grade?.final !== 1 && isLate(d)) {
        missing.delete(d.symbol);
        letGo++;
        grades.push({ ...never(d, assetClass), ...grade, ...d.last, id: `${d.kind}:${d.id}:let-go`, final: 1 });
      } else if (grade && (d.kind === 'call' || grade.final === 1)) grades.push(grade);
    }
  }

  await db.prepare(
    `INSERT INTO grades (id, subject_kind, subject_id, symbol, action, reference_price, mark_price, move_bps, band_bps, horizon_days, days_elapsed, grade, final, created_at)
     SELECT value ->> 'id', value ->> 'kind', value ->> 'subject', value ->> 'symbol', value ->> 'action', value ->> 'reference', value ->> 'mark', value ->> 'move', value ->> 'band', value ->> 'horizon', value ->> 'elapsed', value ->> 'grade', value ->> 'final', ?2
     FROM json_each(?1) WHERE NOT EXISTS (SELECT 1 FROM grades WHERE id = value ->> 'id')`,
  ).bind(JSON.stringify(grades), new Date().toISOString()).run();
  return { items: grades.length, dropped: missing.size, costMicroUsd: 0, note: [...(missing.size ? [`prices missing or unreadable: ${[...missing].sort().join(', ')}`] : []), ...(letGo ? [`let go without all their prices: ${letGo}`] : [])].join('; ') || null };
}

/** The US sessions the runs since `from` were for, from the market calendar: they are known also when no price came at all. */
async function sessionsOfRuns(db: D1Database, run: Run, from: string): Promise<string[]> {
  const { results } = await db.prepare('SELECT DISTINCT us_session_date AS date FROM runs WHERE account_id = ?1 AND us_session_date >= ?2 AND london_date <= ?3').bind(run.accountId, from, run.londonDate).all<{ date: string }>();
  return [...results.map(r => r.date), ...(run.usSession ? [run.usSession] : [])];
}

interface Found { id: string; symbol: string; says: string; madeOn: string; session: string | null; fill: string | null; last: string | null }
/** Everything decided before today that has no final grade yet. */
/** A check with nothing to judge had no opinion and is not graded (SCR-011): that is what "No data" says, on a verdict that was carried or reused too. */
async function dueOn(db: D1Database, run: Run): Promise<Due[]> {
  const oldest = daysBefore(run.londonDate, LOOK_BACK_DAYS);
  const open = (kind: Due['kind'], id: string): string => `NOT EXISTS (SELECT 1 FROM grades g WHERE g.subject_kind = '${kind}' AND g.subject_id = ${id} AND g.final = 1)`;
  const [calls, checks] = await db.batch<Found>([
    // An order that ended part filled was carried out for that part, so its price counts.
    db.prepare(`SELECT c.id, c.symbol, c.action AS says, r.london_date AS madeOn, r.us_session_date AS session, (SELECT s.avg_fill_price FROM proposals p JOIN orders o ON o.proposal_id = p.id AND o.purpose IN ('entry', 'exit')
        JOIN v_order_status s ON s.order_id = o.id WHERE p.call_id = c.id AND s.status IN ('filled', 'cancelled', 'expired') AND s.avg_fill_price IS NOT NULL) AS fill,
        (SELECT json_object('reference', g.reference_price, 'mark', g.mark_price, 'move', g.move_bps, 'elapsed', g.days_elapsed, 'grade', g.grade) FROM grades g WHERE g.subject_kind = 'call' AND g.subject_id = c.id ORDER BY g.days_elapsed DESC LIMIT 1) AS last
      FROM calls c JOIN runs r ON r.id = c.run_id WHERE c.account_id = ?1 AND c.opened = 1 AND r.london_date < ?2 AND r.london_date >= ?3 AND ${open('call', 'c.id')}`).bind(run.accountId, run.londonDate, oldest),
    db.prepare(`SELECT v.id, v.symbol, v.signal AS says, r.london_date AS madeOn, r.us_session_date AS session, NULL AS fill, NULL AS last
      FROM verdicts v JOIN runs r ON r.id = v.run_id WHERE r.account_id = ?1 AND v.signal <> 'none' AND v.label <> 'No data' AND r.london_date < ?2 AND r.london_date >= ?3 AND ${open('check', 'v.id')}`).bind(run.accountId, run.londonDate, oldest),
  ]);
  const as = (kind: Due['kind'], action: (says: string) => Action) => (r: Found): Due =>
    ({ kind, id: r.id, symbol: r.symbol, action: action(r.says), madeOn: r.madeOn, fill: r.fill, usOpen: r.session !== null, last: r.last === null ? null : JSON.parse(r.last) as Due['last'] });
  return [...calls!.results.map(as('call', s => s as Action)), ...checks!.results.map(as('check', s => signalAsAction(s as Signal)!))];
}

/**
 * A fill price on the basis of the prices read now. After a split or a dividend a share's past prices are fetched again and
 * all move together; the fill does not. It moves here by as much as that day's open has since it was first stored, which can be an evening late.
 */
async function fillToday(db: D1Database, run: Run, d: Due, now: StoredBar, assetClass: AssetClass): Promise<bigint> {
  const price = parseDecimal(d.fill!);
  if (assetClass === 'crypto') return price;
  const first = (await firstOpen(db, d.symbol, now.sessionDate, run.asOf))!, was = parseDecimal(first.open);
  if (was <= 0n) throw new RangeError('the first price stored for the day of the fill is not above zero');
  // Stored some days late, that price may already have a split in it that the fill has not.
  const heard = first.fetchedAt.slice(0, 10);
  const between = heard === now.sessionDate ? [] : (await splitsAsOf(db, [d.symbol], run.asOf)).filter(s => s.exDate > now.sessionDate && s.exDate <= heard);
  const [more, less] = between.reduce<[bigint, bigint]>(([n, o], s) => [n * parseDecimal(s.newRate), o * parseDecimal(s.oldRate)], [1n, 1n]);
  const divide = was * more;
  const moved = (price * parseDecimal(now.open) * less + divide / 2n) / divide;
  // Something bought or sold that day was so at a price of that day. If it does not fit, no split explains it, and none is guessed at.
  if (heard !== now.sessionDate && (moved * 100n < parseDecimal(now.low) * 90n || moved * 100n > parseDecimal(now.high) * 110n)) throw new RangeError('the fill does not fit the prices of its day');
  return moved;
}

/** The grade of what never had a price: wrong. */
const never = (d: Due, assetClass: AssetClass): Record<string, string | number> =>
  ({ kind: d.kind, subject: d.id, symbol: d.symbol, action: d.action, reference: '0', mark: '0', move: 0, band: Number(RULES.bandBps[assetClass]), horizon: RULES.horizonSessions, elapsed: 0, grade: 'wrong' });

/** `after` are the name's sessions since, oldest first: at least one, at most the horizon. */
function gradeOne(d: Due, after: readonly StoredBar[], fillPrice: bigint | null, assetClass: AssetClass): Record<string, string | number> {
  const sessions: SessionPrices[] = after.map(b => ({ open: parseDecimal(b.open), close: parseDecimal(b.close) }));
  const bandBps = RULES.bandBps[assetClass];
  const g = gradeFromSessions({ action: d.action, sessions, fillPrice, bandBps, horizonSessions: RULES.horizonSessions });
  return {
    id: `${d.kind}:${d.id}:${after.length}`, kind: d.kind, subject: d.id, symbol: d.symbol, action: d.action, reference: formatDecimal(fillPrice ?? sessions[0]!.open), mark: formatDecimal(sessions.at(-1)!.close),
    move: Number(g.moveBps), band: Number(bandBps), horizon: RULES.horizonSessions, elapsed: after.length, grade: g.state, final: g.final ? 1 : 0,
  };
}
