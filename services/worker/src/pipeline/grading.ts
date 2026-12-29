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
import { barsAsOf, type StoredBar } from '../storage/bars.ts';
import { membersOfVersion } from '../storage/members.ts';
import { isWholeDay } from './bars.ts';
import { sessionOf, type Run, type StepResult } from './run.ts';

const RULES = tradingRules(config).grading;
/** What has no final grade after this many days, because its prices never came, is left without one. */
const GIVE_UP_DAYS = 30;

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
}

export async function gradeStep(env: Pick<Env, 'DB'>, run: Run): Promise<StepResult> {
  const db = env.DB;
  const due = await dueOn(db, run);
  const classOf = new Map((await membersOfVersion(db, run.universeVersion, [...new Set(due.map(d => d.symbol))])).map(m => [m.symbol, m.assetClass]));
  const grades: Record<string, string | number>[] = [];
  const missing = new Set(due.filter(d => !classOf.has(d.symbol)).map(d => d.symbol));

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
      if (hole !== -1) missing.add(d.symbol); // a later day never stands in for the missing one
      const after = own.slice(0, hole === -1 ? undefined : hole) as StoredBar[];
      if (after.length === 0 || (d.kind === 'check' && after.length < RULES.horizonSessions)) continue;
      try {
        grades.push(gradeOne(d, after, d.fill === null ? null : await fillToday(db, d.symbol, d.fill, after[0]!, assetClass), assetClass));
      } catch {
        missing.add(d.symbol);
      }
    }
  }

  await db.prepare(
    `INSERT INTO grades (id, subject_kind, subject_id, symbol, action, reference_price, mark_price, move_bps, band_bps, horizon_days, days_elapsed, grade, final, created_at)
     SELECT value ->> 'id', value ->> 'kind', value ->> 'subject', value ->> 'symbol', value ->> 'action', value ->> 'reference', value ->> 'mark', value ->> 'move', value ->> 'band', value ->> 'horizon', value ->> 'elapsed', value ->> 'grade', value ->> 'final', ?2
     FROM json_each(?1) WHERE NOT EXISTS (SELECT 1 FROM grades WHERE id = value ->> 'id')`,
  ).bind(JSON.stringify(grades), new Date().toISOString()).run();
  return { items: grades.length, dropped: missing.size, costMicroUsd: 0, note: missing.size ? `prices missing or unreadable: ${[...missing].sort().join(', ')}` : null };
}

/** The US sessions the runs since `from` were for, from the market calendar: they are known also when no price came at all. */
async function sessionsOfRuns(db: D1Database, run: Run, from: string): Promise<string[]> {
  const { results } = await db.prepare('SELECT DISTINCT us_session_date AS date FROM runs WHERE account_id = ?1 AND us_session_date >= ?2 AND london_date <= ?3').bind(run.accountId, from, run.londonDate).all<{ date: string }>();
  return [...results.map(r => r.date), ...(run.usSession ? [run.usSession] : [])];
}

/** Everything decided before today that has no final grade yet. */
async function dueOn(db: D1Database, run: Run): Promise<Due[]> {
  const oldest = new Date(Date.parse(run.londonDate) - GIVE_UP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const open = (kind: Due['kind'], id: string): string => `NOT EXISTS (SELECT 1 FROM grades g WHERE g.subject_kind = '${kind}' AND g.subject_id = ${id} AND g.final = 1)`;
  const [calls, checks] = await db.batch<{ id: string; symbol: string; says: string; madeOn: string; session: string | null; fill: string | null }>([
    // An order that ended part filled was carried out for that part, so its price counts.
    db.prepare(`SELECT c.id, c.symbol, c.action AS says, r.london_date AS madeOn, r.us_session_date AS session, (SELECT s.avg_fill_price FROM proposals p JOIN orders o ON o.proposal_id = p.id AND o.purpose IN ('entry', 'exit')
        JOIN v_order_status s ON s.order_id = o.id WHERE p.call_id = c.id AND s.status IN ('filled', 'cancelled', 'expired') AND s.avg_fill_price IS NOT NULL) AS fill
      FROM calls c JOIN runs r ON r.id = c.run_id WHERE c.account_id = ?1 AND c.opened = 1 AND r.london_date < ?2 AND r.london_date >= ?3 AND ${open('call', 'c.id')}`).bind(run.accountId, run.londonDate, oldest),
    db.prepare(`SELECT v.id, v.symbol, v.signal AS says, r.london_date AS madeOn, r.us_session_date AS session, NULL AS fill
      FROM verdicts v JOIN runs r ON r.id = v.run_id WHERE r.account_id = ?1 AND v.signal <> 'none' AND r.london_date < ?2 AND r.london_date >= ?3 AND ${open('check', 'v.id')}`).bind(run.accountId, run.londonDate, oldest),
  ]);
  const as = (kind: Due['kind'], action: (says: string) => Action) => (r: { id: string; symbol: string; says: string; madeOn: string; session: string | null; fill: string | null }): Due =>
    ({ kind, id: r.id, symbol: r.symbol, action: action(r.says), madeOn: r.madeOn, fill: r.fill, usOpen: r.session !== null });
  return [...calls!.results.map(as('call', s => s as Action)), ...checks!.results.map(as('check', s => signalAsAction(s as Signal)!))];
}

/**
 * A fill price on the basis of the prices read now. After a split or a dividend a share's past prices are fetched again and
 * all move together; the fill does not. It moves here by as much as that day's open has since the evening of that day.
 */
async function fillToday(db: D1Database, symbol: string, fill: string, now: StoredBar, assetClass: AssetClass): Promise<bigint> {
  const price = parseDecimal(fill);
  if (assetClass === 'crypto') return price;
  const [then] = await barsAsOf(db, [symbol], now.sessionDate, now.sessionDate, `${now.sessionDate}T23:59:59.999Z`);
  const was = then ? parseDecimal(then.open) : 0n;
  if (was <= 0n) throw new RangeError('no price from the day of the fill to compare with');
  return (price * parseDecimal(now.open) + was / 2n) / was;
}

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
