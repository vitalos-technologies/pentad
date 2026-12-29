// The eight go-live conditions (docs/55-evaluation-protocol.md section 4), measured the way that section says. Pure. A condition is
// met only when it was measured: what is not known is never a pass. Every limit is compared with the exact figure; only the text is rounded.
import { worstFall } from './scorecard.ts';

/** The figures of gates/phase-9.yaml. Percent and points are per cent, not basis points. */
export interface GoLiveLimits {
  min_weeks: number; max_weeks: number; min_final_grades: number; min_points_ahead_of_buy_and_hold: number; max_drawdown_pct: number; max_drawdown_worse_than_benchmark_pts: number; min_hit_rate_pct: number;
  orders_outside_gate_max: number; duplicate_orders_max: number; unexplained_positions_max: number; discipline_window_weeks: number; min_runs_complete_pct: number;
}
export interface GoLiveInput {
  /** The line of this one segment, oldest first (pipeline/line.ts). `costCents` is what the cost model charges the fills since the close before. */
  points: readonly { date: string; valueCents: bigint; rawCents: bigint; benchmarkCents: bigint | null; costCents: bigint }[];
  /** Calls opened in the segment with a final grade. */
  calls: { final: number; right: number };
  discipline: { outsideGate: number; duplicates: number; unexplained: number };
  /** For each London day since the start, oldest first: did its run come to a result? A day without a run did not. */
  days: readonly boolean[];
  spend: { ai: { highestMicroUsd: number; capMicroUsd: number }; calls: readonly { provider: string; highestDay: number; limit: number }[]; paidSources: number };
}
export interface Condition { n: number; name: string; /** False when a figure it needs is not there. */ measured: boolean; met: boolean; value: string; needs: string }

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const bps = (percent: number): bigint => BigInt(Math.round(percent * 100));
const roundDiv = (a: bigint, b: bigint): bigint => (a < 0n ? -((-2n * a + b) / (2n * b)) : (2n * a + b) / (2n * b));
/** "+1.32", from basis points. */
const signed = (value: bigint): string => { const v = value < 0n ? -value : value; return `${value < 0n ? '-' : '+'}${v / 100n}.${String(v % 100n).padStart(2, '0')}`; };

interface Fraction { over: bigint; under: bigint }
/** Pentad's growth since the first close, each day's return less that day's costs as a part of what the account was worth the close before (EVL-004). */
export function afterCosts(points: GoLiveInput['points']): Fraction | null {
  let g: Fraction = { over: 1n, under: 1n };
  for (const [k, p] of points.entries()) {
    const before = points[k - 1];
    if (!before) continue;
    if (before.valueCents <= 0n || before.rawCents <= 0n) return null;
    g = { over: g.over * (p.valueCents * before.rawCents - p.costCents * before.valueCents), under: g.under * before.valueCents * before.rawCents };
  }
  return g;
}

export function goLiveConditions(i: GoLiveInput, limits: GoLiveLimits): Condition[] {
  const first = i.points[0], last = i.points.at(-1), many = i.points.length > 1;
  const said = (n: number, name: string, needs: string, value: string | null, met: boolean): Condition => ({ n, name, measured: value !== null, met: value !== null && met, value: value ?? 'not measured yet', needs });
  const length = first && last ? daysBetween(first.date, last.date) : null;

  const own = many ? afterCosts(i.points) : null, base = first?.benchmarkCents ?? null, now = last?.benchmarkCents ?? null;
  const ahead = own && base !== null && base > 0n && now !== null ? { over: own.over * base - now * own.under, under: own.under * base } : null;

  const values = i.points.map(p => p.valueCents), marks = i.points.flatMap(p => (p.benchmarkCents === null ? [] : [p.benchmarkCents]));
  const fall = many ? worstFall(values) : null, theirs = many && marks.length === values.length ? worstFall(marks) : null;
  const most = -bps(limits.max_drawdown_pct), worse = bps(limits.max_drawdown_worse_than_benchmark_pts);
  const fallText = (f: { fall: bigint; peak: bigint }): string => signed(-roundDiv(f.fall * 10_000n, f.peak));

  const { final, right } = i.calls, { outsideGate, duplicates, unexplained } = i.discipline;
  const good = i.days.filter(Boolean).length, twice = i.days.some((ok, k) => !ok && i.days[k - 1] === false);
  const { ai, calls, paidSources } = i.spend;
  const dollars = (micro: number): string => `$${(micro / 1_000_000).toFixed(2)}`;

  return [
    said(1, 'Length', `${limits.min_weeks} to ${limits.max_weeks} full weeks in one segment`, length === null ? null : `${Math.floor(length / 7)} full weeks (${length} days)`, length !== null && length >= limits.min_weeks * 7 && length <= limits.max_weeks * 7),
    said(2, 'Sample', `at least ${limits.min_final_grades} final grades of calls`, `${final}`, final >= limits.min_final_grades),
    said(3, 'Result', `${limits.min_points_ahead_of_buy_and_hold.toFixed(2)} points or more ahead of buy and hold after costs`, ahead && `${signed(roundDiv(ahead.over * 10_000n, ahead.under))} points`, ahead !== null && ahead.over * 10_000n >= bps(limits.min_points_ahead_of_buy_and_hold) * ahead.under),
    said(4, 'Drawdown', `no worse than ${limits.max_drawdown_pct.toFixed(2)}%, and at most ${limits.max_drawdown_worse_than_benchmark_pts.toFixed(2)} points worse than buy and hold's`, fall && theirs && `${fallText(fall)}%, buy and hold ${fallText(theirs)}%`,
      fall !== null && theirs !== null && fall.fall * 10_000n <= most * fall.peak && (fall.fall * theirs.peak - theirs.fall * fall.peak) * 10_000n <= worse * fall.peak * theirs.peak),
    said(5, 'Hit rate', `${limits.min_hit_rate_pct}% or better on final grades`, final === 0 ? null : `${((right * 100) / final).toFixed(1)}% (${right} of ${final})`, right * 100 >= limits.min_hit_rate_pct * final),
    said(6, 'Discipline', `in the last ${limits.discipline_window_weeks} weeks at most ${limits.orders_outside_gate_max} orders outside the risk gate, ${limits.duplicate_orders_max} duplicate orders, ${limits.unexplained_positions_max} unexplained positions`,
      `${outsideGate} outside the gate, ${duplicates} duplicate, ${unexplained} unexplained`, outsideGate <= limits.orders_outside_gate_max && duplicates <= limits.duplicate_orders_max && unexplained <= limits.unexplained_positions_max),
    said(7, 'Reliability', `at least ${limits.min_runs_complete_pct}% of scheduled runs with a result, and never two in a row without`, i.days.length === 0 ? null : `${((good * 100) / i.days.length).toFixed(1)}% (${good} of ${i.days.length})${twice ? ', two in a row without' : ''}`,
      good * 100 >= limits.min_runs_complete_pct * i.days.length && !twice),
    said(8, 'Spend', `AI at most ${dollars(ai.capMicroUsd)} on any day, every provider inside its daily calls, no paid data source`,
      `AI ${dollars(ai.highestMicroUsd)} on the highest day; ${calls.map(c => `${c.provider} ${c.highestDay} of ${c.limit} calls`).join(', ') || 'no provider was asked'}; ${paidSources} paid data sources, as read from the configuration`,
      ai.highestMicroUsd <= ai.capMicroUsd && calls.every(c => c.highestDay <= c.limit) && paidSources === 0),
  ];
}
