// Screen 20, and the return and line that Today and Portfolio show: read from what the evening stored (docs/34-journal-and-scorecard.md).
import type { Context } from 'hono';
import config from '../../../../config/trading.json';
import { maxDrawdownBps, sinceStartBps } from '@pentad/core/scorecard';
import { tradingRules } from '@pentad/core/rules';
import { demoScorecard } from '@pentad/shared/demo';
import { ScoreRange, type Scorecard } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { latestLine, type StoredLine } from '../pipeline/line.ts';
import { fail } from '../respond.ts';
import { london } from '../run/schedule.ts';
import { nameOf } from '../storage/members.ts';
import { accountOf, named } from './rows.ts';

const DAY = 86_400_000, HORIZON = tradingRules(config).grading.horizonSessions;
const CHECKS = ['fundamentals', 'sentiment', 'technicals'] as const;
/** How many of the newest calls the screen lists. */
const RECENT = 10;

export interface Returns { sinceStartBps: number | null; benchmarkBps: number | null; pentad: number[]; benchmark: number[] }
/** Both lines and their change from the first of these points to the last. Without a line nothing is known, and nothing is zero. */
export function returnsOf(points: StoredLine['points']): Returns {
  const pentad = points.map(p => p.value_cents), benchmark = points.flatMap(p => (p.benchmark_cents === null ? [] : [p.benchmark_cents]));
  const change = (line: readonly number[]): number | null => (line.length === 0 ? null : Number(sinceStartBps(BigInt(line.at(-1)!), BigInt(line[0]!))));
  // Buy and hold is either there from the first day on or not at all: one that started later could not be compared.
  const whole = benchmark.length === points.length ? benchmark : [];
  return { sinceStartBps: change(pentad), benchmarkBps: change(whole), pentad, benchmark: whole };
}

interface Trial { started_on: string; reason: string; nth: number }
interface CallRow { id: string; symbol: string; name: string | null; action: 'buy' | 'hold' | 'sell'; at: string; grade: 'right' | 'wrong' | null; move: number | null; reference: string | null }
/** A sum over no rows is null, a count is 0. */
interface Tally { check: string | null; right: number | null; total: number; let_go: number | null }

/** Four calls to the database, two of them at once, none to the broker. */
export async function scorecard(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, range = ScoreRange.safeParse(c.req.query('range') ?? 'all');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  if (DATA_SOURCE === 'demo') return c.json(demoScorecard(mode, range.data));
  const now = Date.now(), today = london(now).date, account = await accountOf(db);
  const trial = account === null ? null : await db.prepare('SELECT started_on, reason, COUNT(*) OVER () AS nth FROM trial_segments WHERE account_id = ? AND started_on <= ? ORDER BY started_on DESC, rowid DESC LIMIT 1').bind(account, today).first<Trial>();
  const { MIN_WEEKS: min_weeks, MAX_WEEKS: max_weeks } = config.trial;
  const answer = (shown: Omit<Scorecard, 'as_of' | 'mode' | 'sample' | 'range'>): Response => c.json({ as_of: new Date(now).toISOString(), mode, sample: false, range: range.data, ...shown } satisfies Scorecard);
  if (!trial) {
    return answer({ trial: null, pentad_bps: null, benchmark_bps: null, equity: { pentad_cents: [], benchmark_cents: [] }, marks: [], left_out: [], dividends_added_cents: 0, max_drawdown_bps: null, calls: { right: 0, total: 0, let_go: 0 }, accuracy: CHECKS.map(check => ({ check, pct: null })), recent: [] });
  }
  // The id of a call or a verdict begins with its run's, and that with the account and the day. So this segment's grades are one
  // stretch of the index, and the verdicts, three a day for each name, are not read beside them.
  const from = `daily-${account!}-${trial.started_on}`, to = `daily-${account!}.`, own = 'g.subject_id >= ?1 AND g.subject_id < ?2';
  const tally = `SUM(g.grade = 'right') AS "right", COUNT(*) AS total, SUM(g.days_elapsed < ?3) AS let_go`;
  const [[calls, checks, recent], line] = await Promise.all([
    db.batch([
      db.prepare(`SELECT NULL AS "check", ${tally} FROM grades g WHERE g.subject_kind = 'call' AND g.final = 1 AND ${own}`).bind(from, to, HORIZON),
      db.prepare(`SELECT CASE ${CHECKS.map(k => `WHEN g.subject_id LIKE '%:${k}' THEN '${k}'`).join(' ')} END AS "check", ${tally} FROM grades g WHERE g.subject_kind = 'check' AND g.final = 1 AND ${own} GROUP BY 1`).bind(from, to, HORIZON),
      db.prepare(`SELECT k.id, k.symbol, ${nameOf('k.symbol')} AS name, k.action, k.created_at AS at, g.grade, g.move_bps AS move, g.reference_price AS reference
        FROM (SELECT rowid AS n, id, symbol, action, created_at FROM calls WHERE account_id = ?1 AND opened = 1 AND id >= ?2 ORDER BY rowid DESC LIMIT ${RECENT}) k
        LEFT JOIN grades g ON g.rowid = (SELECT x.rowid FROM grades x WHERE x.subject_kind = 'call' AND x.subject_id = k.id ORDER BY x.final DESC, x.days_elapsed DESC, x.rowid DESC LIMIT 1) ORDER BY k.n DESC`).bind(account!, from),
    ]),
    latestLine(db, account!),
  ]);
  // On a segment's first evening the newest line may still be the one from before it. That one is never shown as this one's.
  const mine = line?.startedOn === trial.started_on ? line : null, last = mine?.points.at(-1)?.date;
  const since = range.data === 'all' || last === undefined ? '' : new Date(Date.parse(last) - Number(range.data) * DAY).toISOString().slice(0, 10);
  const points = mine?.points.filter(p => p.date >= since) ?? [], r = returnsOf(points);
  const all = calls!.results[0] as Tally, each = checks!.results as unknown as Tally[];
  return answer({
    trial: { week: Math.floor((Date.parse(today) - Date.parse(trial.started_on)) / (7 * DAY)) + 1, min_weeks, max_weeks, note: trial.nth > 1 ? trial.reason : null },
    pentad_bps: r.sinceStartBps, benchmark_bps: r.benchmarkBps, equity: { pentad_cents: r.pentad, benchmark_cents: r.benchmark },
    marks: mine?.marks.filter(m => m.date >= since).map(m => ({ ...m, at: Math.max(0, points.findIndex(p => p.date >= m.date)) })) ?? [], left_out: mine?.left_out ?? [], dividends_added_cents: mine?.dividends_added_cents ?? 0,
    max_drawdown_bps: points.length ? Number(maxDrawdownBps(points.map(p => BigInt(p.value_cents)))) : null,
    calls: { right: all.right ?? 0, total: all.total, let_go: all.let_go ?? 0 },
    accuracy: CHECKS.map(check => { const t = each.find(x => x.check === check); return { check, pct: t ? Math.round(((t.right ?? 0) * 100) / t.total) : null }; }),
    recent: (recent!.results as unknown as CallRow[]).map(k => ({
      // A call that never had a price is let go as wrong. How far the price moved is not known then.
      id: k.id, ...named(k.symbol, k.name), action: k.action, at: k.at, grade: k.grade ?? 'open', move_bps: k.move === null || Number(k.reference) === 0 ? null : k.move,
    })),
  });
}
