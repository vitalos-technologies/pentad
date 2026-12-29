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
import { barsAsOf, type StoredBar } from '../storage/bars.ts';
import { membersOn } from '../storage/members.ts';
import { isWholeDay } from './bars.ts';
import { sessionOf, type Run, type StepResult } from './run.ts';

const RULES = tradingRules(config).grading;
const NAMES_A_QUERY = 25;
/** A name with no prices for this long will not get any: it is reported once a day until then, and then left ungraded. */
const GIVE_UP_DAYS = 30;

interface Due { kind: 'call' | 'check'; id: string; symbol: string; action: Action; /** The evening it was decided on. */ madeOn: string; fill: string | null }

export async function gradeStep(env: Pick<Env, 'DB'>, run: Run): Promise<StepResult> {
  const db = env.DB;
  const due = await dueOn(db, run);
  const classOf = new Map((await membersOn(db, run.londonDate, [...new Set(due.map(d => d.symbol))])).map(m => [m.symbol, m.assetClass]));
  const grades: Record<string, string | number>[] = [];
  const unread = new Set<string>();

  for (const assetClass of ['us_equity', 'crypto'] as const) {
    const mine = due.filter(d => classOf.get(d.symbol) === assetClass);
    const symbols = [...new Set(mine.map(d => d.symbol))].sort();
    for (let k = 0; k < symbols.length; k += NAMES_A_QUERY) {
      const names = symbols.slice(k, k + NAMES_A_QUERY);
      const from = mine.reduce((a, d) => (d.madeOn < a ? d.madeOn : a), run.londonDate);
      const bars = new Map<string, StoredBar[]>(names.map(n => [n, []]));
      for (const b of await barsAsOf(db, names, from, sessionOf(run, assetClass), run.asOf)) if (isWholeDay(b, assetClass)) bars.get(b.symbol)!.push(b);
      for (const d of mine.filter(x => bars.has(x.symbol))) {
        try {
          const row = gradeOne(d, bars.get(d.symbol)!, assetClass);
          if (row) grades.push(row);
        } catch {
          unread.add(d.symbol);
        }
      }
    }
  }

  await db.prepare(
    `INSERT INTO grades (id, subject_kind, subject_id, symbol, action, reference_price, mark_price, move_bps, band_bps, horizon_days, days_elapsed, grade, final, created_at)
     SELECT value ->> 'id', value ->> 'kind', value ->> 'subject', value ->> 'symbol', value ->> 'action', value ->> 'reference', value ->> 'mark', value ->> 'move', value ->> 'band', value ->> 'horizon', value ->> 'elapsed', value ->> 'grade', value ->> 'final', ?2
     FROM json_each(?1) WHERE NOT EXISTS (SELECT 1 FROM grades WHERE id = value ->> 'id')`,
  ).bind(JSON.stringify(grades), new Date().toISOString()).run();
  return { items: grades.length, dropped: unread.size, costMicroUsd: 0, note: unread.size ? `prices could not be read: ${[...unread].sort().join(', ')}` : null };
}

/** Everything decided before today that has no final grade yet. */
async function dueOn(db: D1Database, run: Run): Promise<Due[]> {
  const oldest = new Date(Date.parse(run.londonDate) - GIVE_UP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const open = (kind: string, id: string): string => `NOT EXISTS (SELECT 1 FROM grades g WHERE g.subject_kind = '${kind}' AND g.subject_id = ${id} AND g.final = 1)`;
  const [calls, checks] = await db.batch<Record<string, string | null>>([
    // A call that became an order is graded from what was paid or got for it (docs/34 section 3).
    db.prepare(`SELECT c.id, c.symbol, c.action, r.london_date AS madeOn, (SELECT s.avg_fill_price FROM proposals p JOIN orders o ON o.proposal_id = p.id AND o.purpose IN ('entry', 'exit') JOIN v_order_status s ON s.order_id = o.id WHERE p.call_id = c.id AND s.status = 'filled') AS fill
      FROM calls c JOIN runs r ON r.id = c.run_id WHERE c.account_id = ?1 AND c.opened = 1 AND r.london_date < ?2 AND r.london_date >= ?3 AND ${open('call', 'c.id')}`).bind(run.accountId, run.londonDate, oldest),
    // On a day the US market is closed a share's checks are yesterday's again: graded once, not twice.
    db.prepare(`SELECT v.id, v.symbol, v.signal, r.london_date AS madeOn, r.us_session_date AS session, (SELECT m.asset_class FROM universe_members m WHERE m.symbol = v.symbol LIMIT 1) AS cls
      FROM verdicts v JOIN runs r ON r.id = v.run_id WHERE r.account_id = ?1 AND v.signal <> 'none' AND r.london_date < ?2 AND r.london_date >= ?3 AND ${open('check', 'v.id')}`).bind(run.accountId, run.londonDate, oldest),
  ]);
  return [
    ...calls!.results.map(c => ({ kind: 'call' as const, id: c.id!, symbol: c.symbol!, action: c.action as Action, madeOn: c.madeOn!, fill: c.fill ?? null })),
    ...checks!.results.filter(v => v.cls === 'crypto' || v.session !== null).map(v => ({ kind: 'check' as const, id: v.id!, symbol: v.symbol!, action: signalAsAction(v.signal as Signal)!, madeOn: v.madeOn!, fill: null })),
  ];
}

/** Null while there is nothing to store yet. `bars` are the name's own, oldest first. */
function gradeOne(d: Due, bars: readonly StoredBar[], assetClass: AssetClass): Record<string, string | number> | null {
  const after = bars.filter(b => b.sessionDate > d.madeOn).slice(0, RULES.horizonSessions);
  if (after.length === 0 || (d.kind === 'check' && after.length < RULES.horizonSessions)) return null;
  const sessions: SessionPrices[] = after.map(b => ({ open: parseDecimal(b.open), close: parseDecimal(b.close) }));
  const fillPrice = d.fill === null ? null : parseDecimal(d.fill);
  const bandBps = RULES.bandBps[assetClass];
  const g = gradeFromSessions({ action: d.action, sessions, fillPrice, bandBps, horizonSessions: RULES.horizonSessions });
  return {
    id: `${d.kind}:${d.id}:${after.length}`, kind: d.kind, subject: d.id, symbol: d.symbol, action: d.action, reference: formatDecimal(fillPrice ?? sessions[0]!.open), mark: formatDecimal(sessions.at(-1)!.close),
    move: Number(g.moveBps), band: Number(bandBps), horizon: RULES.horizonSessions, elapsed: after.length, grade: g.state, final: g.final ? 1 : 0,
  };
}
