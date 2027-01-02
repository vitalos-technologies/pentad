// The weekly report (SCR-020, EVL-004, EVL-005, EVL-010, OPS-041): what the trial's current segment has come to, and where each go-live
// condition stands, measured as docs/55-evaluation-protocol.md section 4 says. It holds results, so it goes to R2 and nowhere
// else (ADR-013). Its job row says where it is and which conditions were measured and met, for the gates, which cannot open R2.
import LIMITS from '../../../../config/go-live.json';
import PROVIDERS from '../../../../config/providers.json';
import config from '../../../../config/trading.json';
import { afterCosts, goLiveConditions, type Condition, type GoLiveInput } from '@pentad/core/golive';
import { gradeFromSessions, type Action } from '@pentad/core/grading';
import { parseDecimal } from '@pentad/core/decimal';
import { maxDrawdownBps, sinceStartBps } from '@pentad/core/scorecard';
import { tradingRules } from '@pentad/core/rules';
import { UNANSWERED } from '../broker/state.ts';
import type { Env } from '../env.ts';
import { barsAsOf } from '../storage/bars.ts';
import { ENGINE_ONLY } from '../providers/allowances.ts';
import { theAccount } from '../storage/account.ts';
import { notify } from '../storage/notify.ts';
import { busiestDays } from '../storage/raw.ts';
import { COMPARED } from '../run/collect.ts';
import { recordJob } from '../run/record.ts';
import { isWholeDay } from './bars.ts';
import { spendBetween } from './spend.ts';
import type { StoredLine } from './line.ts';
import { scoreOf, sharePct, unsaid, type Score } from './score.ts';

const RULES = tradingRules(config);
const daysAfter = (day: string, n: number): string => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const perCent = (bps: number | null): string => (bps === null ? 'not known' : `${bps < 0 ? '-' : '+'}${(Math.abs(bps) / 100).toFixed(2)}%`);

export interface Weekly {
  /** The last London day it covers, and the first of its week. */
  to: string; week_from: string;
  segment: { started_on: string; reason: string | null; earlier: { started_on: string; reason: string }[] };
  result: {
    since_start_bps: number | null; after_costs_bps: number | null; buy_and_hold_bps: number | null; max_drawdown_bps: number | null; buy_and_hold_drawdown_bps: number | null; cost_cents: number;
    /** The same cash in SPY alone. Null when a price of it is missing at either end. */ spy_bps: number | null; dividends_added_cents: number; left_out: string[];
  };
  score: Score;
  reviews: { days: number; calls: number; right: number; without_price: number }[];
  not_comparable: ReturnType<typeof unsaid>['notComparable']; not_explained: ReturnType<typeof unsaid>['notExplained'];
  corrections: { day: string; symbol: string; kind: string; ex_date: string | null; source: string; qty: string; cents: number }[];
  week: { runs: { complete: number; degraded: number; failed: number; missing: number }; orders: Record<string, number>; incidents: { day: string; what: string }[]; outside_trades: number };
  spend: { ai_micro_usd: number; ai_week_micro_usd: number; model_calls: number; provider_calls: number; workflow_steps: number; busiest_days: { provider: string; calls: number; limit: number }[]; database_bytes: number };
  conditions: Condition[];
  /** The orders that condition 6 counted, so that the Owner can tell what they were. */
  counted_orders: { why: 'outside the gate' | 'more than one at the broker'; day: string; symbol: string; side: string; broker_orders: number }[];
  /** What they were measured against, for the gate to hold beside its own. */
  limits: Record<string, number>;
}

/** One report for the week that ended on the day `to`. Null when there is nothing to report on: no trial and no close. */
export async function weeklyReport(db: D1Database, accountId: string, to: string): Promise<Weekly | null> {
  const { results: segments } = await db.prepare('SELECT started_on, reason FROM trial_segments WHERE account_id = ? AND started_on <= ? ORDER BY started_on DESC, rowid DESC').bind(accountId, to).all<{ started_on: string; reason: string }>();
  const newest = await db.prepare('SELECT line_json AS json FROM value_lines WHERE account_id = ? AND london_date <= ? ORDER BY london_date DESC, rowid DESC LIMIT 1').bind(accountId, to).first<string>('json');
  const stored = newest === null ? null : JSON.parse(newest) as StoredLine;
  const from = segments[0]?.started_on ?? stored?.startedOn;
  if (from === undefined) return null;
  // A line of the segment before says nothing about this one.
  const line = stored?.startedOn === from ? stored : null, points = line?.points ?? [], first = points[0], last = points.at(-1);
  const weekFrom = daysAfter(to, -6), week = weekFrom > from ? weekFrom : from;

  const score = await scoreOf(db, accountId, from, null), runs = await runsOf(db, accountId, from, to), { spend, limits } = await spendOf(db, week, from, to);
  const { counted, ...discipline } = await disciplineOf(db, accountId, daysAfter(to, 1 - 7 * LIMITS.discipline_window_weeks), to);
  const input: GoLiveInput = {
    points: points.map(p => ({ date: p.date, valueCents: BigInt(p.value_cents), rawCents: BigInt(p.raw_cents), benchmarkCents: p.benchmark_cents === null ? null : BigInt(p.benchmark_cents), costCents: BigInt(p.cost_cents) })),
    calls: score.calls, discipline, days: runs.map(r => r.result), spend: limits,
  };
  const values = input.points.map(p => p.valueCents), marks = input.points.flatMap(p => (p.benchmarkCents === null ? [] : [p.benchmarkCents])), whole = marks.length === values.length && values.length > 0;
  const net = afterCosts(input.points), has = first !== undefined && first.value_cents > 0;
  const of = (r: typeof runs, status: string): number => r.filter(x => x.status === status).length, thisWeek = runs.filter(r => r.day >= week);
  const { notComparable, notExplained } = unsaid(line ?? { marks: [] });

  return {
    to, week_from: week, segment: { started_on: from, reason: segments[0]?.reason ?? null, earlier: segments.slice(1) },
    result: {
      since_start_bps: has ? Number(sinceStartBps(BigInt(last!.value_cents), BigInt(first.value_cents))) : null,
      after_costs_bps: has && net ? Number(sinceStartBps(net.over * 1_000_000n / net.under, 1_000_000n)) : null,
      buy_and_hold_bps: whole ? Number(sinceStartBps(marks.at(-1)!, marks[0]!)) : null, max_drawdown_bps: values.length ? Number(maxDrawdownBps(values)) : null, buy_and_hold_drawdown_bps: whole ? Number(maxDrawdownBps(marks)) : null,
      cost_cents: points.reduce((sum, p) => sum + p.cost_cents, 0), spy_bps: first && last ? await comparedBps(db, first.date, last.date, to) : null, dividends_added_cents: line?.dividends_added_cents ?? 0, left_out: line?.left_out ?? [],
    },
    score, reviews: await reviewsOf(db, accountId, from, to), not_comparable: notComparable, not_explained: notExplained,
    corrections: (await db.prepare("SELECT session_date AS day, symbol, kind, ex_date, source, qty, cents FROM value_corrections WHERE account_id = ? AND session_date BETWEEN ? AND ? AND kind NOT IN ('not_explained', 'not_comparable') ORDER BY session_date, symbol, rowid").bind(accountId, from, to).all<Weekly['corrections'][number]>()).results,
    week: { runs: { complete: of(thisWeek, 'complete'), degraded: of(thisWeek, 'degraded'), failed: of(thisWeek, 'failed'), missing: of(thisWeek, 'missing') }, ...await weekOf(db, accountId, week, to) },
    // Evenings before the trial's recorded first day are practice, and no condition is measured on them (EVL-001).
    spend, conditions: goLiveConditions(input, LIMITS).map(c => (segments.length ? c : { ...c, measured: false, met: false, value: 'no trial has begun' })),
    counted_orders: counted,
    limits: Object.fromEntries(Object.entries(LIMITS).filter((e): e is [string, number] => typeof e[1] === 'number')),
  };
}

/** Every London day since the start is a scheduled run. One is a result when it is complete, or degraded and published. */
async function runsOf(db: D1Database, accountId: string, from: string, to: string): Promise<{ day: string; status: string; result: boolean }[]> {
  const { results } = await db.prepare(`SELECT r.london_date AS day, (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) AS status, EXISTS (SELECT 1 FROM publications p WHERE p.id = r.id) AS published
    FROM runs r WHERE r.account_id = ? AND r.kind = 'daily' AND r.london_date BETWEEN ? AND ?`).bind(accountId, from, to).all<{ day: string; status: string | null; published: number }>();
  const found = new Map(results.map(r => [r.day, r])), days: { day: string; status: string; result: boolean }[] = [];
  for (let day = from; day <= to; day = daysAfter(day, 1)) {
    const r = found.get(day);
    // A run that failed before it opened has no row in `runs`: to the Owner it is a day without one all the same.
    days.push({ day, status: !r ? 'missing' : r.status === 'complete' || r.status === 'degraded' ? r.status : 'failed', result: r?.status === 'complete' || (r?.status === 'degraded' && r.published === 1) });
  }
  return days;
}

/** Condition 6. Stops need no approval, and one that takes the place of another is no duplicate. */
async function disciplineOf(db: D1Database, accountId: string, from: string, to: string): Promise<GoLiveInput['discipline'] & { counted: Weekly['counted_orders'] }> {
  const numbers = '(SELECT COUNT(DISTINCT e.broker_order_id) FROM order_events e WHERE e.order_id = o.id) AS broker_orders', what = `substr(o.created_at, 1, 10) AS day, o.symbol, o.side, ${numbers}`;
  const reached = 'EXISTS (SELECT 1 FROM order_events e WHERE e.order_id = o.id AND e.broker_order_id IS NOT NULL)';
  const [outside, twice, asked, rounds] = await db.batch([
    db.prepare(`SELECT 'outside the gate' AS why, ${what} FROM orders o WHERE o.account_id = ?1 AND o.purpose IN ('entry', 'exit') AND substr(o.created_at, 1, 10) BETWEEN ?2 AND ?3 AND ${reached} AND NOT (
        EXISTS (SELECT 1 FROM proposal_events c WHERE c.proposal_id = o.proposal_id AND c.status = 'confirmed')
        AND EXISTS (SELECT 1 FROM risk_reviews r WHERE r.proposal_id = o.proposal_id AND r.stage = 'confirmed' AND json_array_length(r.checks_json) > 0 AND NOT EXISTS (SELECT 1 FROM json_each(r.checks_json) k WHERE k.value ->> 'ok' IS NOT 1)
          AND COALESCE(json_array_length(r.portfolio_json, '$.reasons'), 1) = 0))`).bind(accountId, from, to),
    // The journal takes one order a proposal; the broker's own numbers tell whether it has more of them.
    db.prepare(`SELECT * FROM (SELECT 'more than one at the broker' AS why, ${what} FROM orders o WHERE o.account_id = ?1 AND o.purpose IN ('entry', 'exit') AND substr(o.created_at, 1, 10) BETWEEN ?2 AND ?3) WHERE broker_orders > 1`).bind(accountId, from, to),
    // Something done outside that the Owner has not answered for, or said was not theirs.
    db.prepare(`SELECT COUNT(*) AS n FROM external_events x WHERE x.account_id = ?1 AND x.created_at < ?3 || '~' AND ((${UNANSWERED})
      OR (x.created_at >= ?2 AND EXISTS (SELECT 1 FROM owner_actions a WHERE a.subject_id = x.id AND a.action = 'outside_not_mine')))`).bind(accountId, from, to),
    db.prepare("SELECT note FROM job_runs WHERE step = 'reconcile' AND agent = ?1 AND dropped > 0 AND created_at >= ?2 AND created_at < ?3 || '~' ORDER BY rowid").bind(accountId, from, to),
  ]);
  return { counted: [...outside!.results, ...twice!.results] as Weekly['counted_orders'], outsideGate: outside!.results.length, duplicates: twice!.results.length, unexplained: (asked!.results[0] as { n: number }).n + stood((rounds!.results as { note: string | null }[]).flatMap(r => (r.note === null ? [] : [JSON.parse(r.note) as Round]))) };
}

interface Round { differences: string[]; rounds: number }
/**
 * Names whose holding differed from the journal in two finished rounds running (broker/reconcile.ts), each time counted once. `rounds`
 * counts the finished rounds in a row with a difference; one that could not be finished repeats the note of the one before it.
 */
function stood(rounds: readonly Round[]): number {
  const holdings = (r: Round): string[] => [...new Set(r.differences.map(d => d.split(':')[0]!).filter(n => n !== 'cash' && !n.startsWith('order for ')))];
  let n = 0, standing = new Set<string>();
  for (const [k, r] of rounds.entries()) {
    const before = rounds[k - 1];
    if (before && r.rounds === before.rounds) continue;
    const both = before && r.rounds === before.rounds + 1 ? holdings(r).filter(x => holdings(before).includes(x)) : [];
    n += both.filter(x => !standing.has(x)).length;
    standing = new Set(both);
  }
  return n;
}

async function spendOf(db: D1Database, week: string, from: string, to: string): Promise<{ spend: Weekly['spend']; limits: GoLiveInput['spend'] }> {
  // A call that is not settled yet counts at its worst cost.
  const { results: ai } = await db.prepare('SELECT london_date AS day, SUM(COALESCE(settled_micro, reserved_micro)) AS micro FROM ai_spend WHERE london_date BETWEEN ? AND ? GROUP BY london_date').bind(from, to).all<{ day: string; micro: number }>();
  const own = await spendBetween(db, week, to), allowed = PROVIDERS as unknown as Record<string, { per_day: number } | undefined>;
  // A provider with no allowance of its own is over it with its first call.
  const busiest = (await busiestDays(db, from, to)).filter(({ provider }) => !ENGINE_ONLY.has(provider)).map(({ provider, calls: n }) => ({ provider, calls: n, limit: allowed[provider]?.per_day ?? 0 }));
  return {
    spend: { ai_micro_usd: ai.reduce((sum, d) => sum + d.micro, 0), ai_week_micro_usd: own.ai_micro_usd, model_calls: own.model_calls, provider_calls: own.provider_calls, workflow_steps: own.workflow_steps, busiest_days: busiest, database_bytes: own.database_bytes },
    limits: {
      ai: { highestMicroUsd: Math.max(0, ...ai.map(d => d.micro)), capMicroUsd: Math.round(config.budgets.AI_DAILY_BUDGET_USD * 1_000_000) }, calls: busiest.map(b => ({ provider: b.provider, highestDay: b.calls, limit: b.limit })),
      paidSources: config.budgets.X_ENABLED ? 1 : 0, // X is the only source that costs money; every other is on a free plan
    },
  };
}

async function weekOf(db: D1Database, accountId: string, week: string, to: string): Promise<Pick<Weekly['week'], 'orders' | 'incidents' | 'outside_trades'>> {
  const [orders, stops, losses, trades] = await db.batch([
    db.prepare("SELECT COALESCE(s.status, 'created') AS status, COUNT(*) AS n FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ?1 AND o.purpose IN ('entry', 'exit') AND substr(o.created_at, 1, 10) BETWEEN ?2 AND ?3 GROUP BY 1").bind(accountId, week, to),
    db.prepare("SELECT substr(created_at, 1, 10) AS day, 'Trading was stopped: ' || cause AS what FROM switch_events WHERE account_id = ?1 AND state = 'on' AND substr(created_at, 1, 10) BETWEEN ?2 AND ?3 ORDER BY rowid").bind(accountId, week, to),
    db.prepare("SELECT london_date AS day, 'The daily loss limit was reached' AS what FROM loss_days WHERE account_id = ?1 AND london_date BETWEEN ?2 AND ?3").bind(accountId, week, to),
    db.prepare("SELECT COUNT(*) AS n FROM external_events WHERE account_id = ?1 AND kind = 'trade' AND substr(created_at, 1, 10) BETWEEN ?2 AND ?3").bind(accountId, week, to),
  ]);
  return {
    orders: Object.fromEntries((orders!.results as { status: string; n: number }[]).map(o => [o.status, o.n])),
    incidents: ([...stops!.results, ...losses!.results] as { day: string; what: string }[]).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)), outside_trades: (trades!.results[0] as { n: number }).n,
  };
}

/** The fund from the line's first close to its last, both as adjusted now for splits and dividends, as the basket is. A price of another day never stands in: the two would not be of the same days. */
async function comparedBps(db: D1Database, first: string, last: string, to: string): Promise<number | null> {
  const bars = (await barsAsOf(db, [COMPARED], first, last, endOf(to))).filter(b => isWholeDay(b));
  const [start, end] = [first, last].map(day => parseDecimal(bars.find(b => b.sessionDate === day)?.close ?? '0')) as [bigint, bigint];
  return start > 0n && end > 0n ? Number(sinceStartBps(end, start)) : null;
}

/** What a report may know: everything fetched by the end of the day it is written on. */
const endOf = (to: string): string => `${daysAfter(to, 1)}T23:59:59.999Z`;
const NAMES_A_QUERY = 50;
/**
 * The calls once more at 7, 14 and 30 days (EVL-005), beside their final grade and judging nothing: from the next open after the call to the
 * last close by that day, both as adjusted now, with the same band. A name without a price in the last five days before it is not judged.
 */
async function reviewsOf(db: D1Database, accountId: string, from: string, to: string): Promise<Weekly['reviews']> {
  const { results: calls } = await db.prepare("SELECT c.symbol, c.action, r.london_date AS day FROM calls c JOIN runs r ON r.id = c.run_id WHERE c.account_id = ? AND c.opened = 1 AND r.kind = 'daily' AND r.london_date BETWEEN ? AND ?")
    .bind(accountId, from, to).all<{ symbol: string; action: Action; day: string }>();
  const bars = new Map<string, { sessionDate: string; open: string; close: string }[]>(), names = [...new Set(calls.map(c => c.symbol))];
  for (let k = 0; k < names.length; k += NAMES_A_QUERY) {
    for (const b of (await barsAsOf(db, names.slice(k, k + NAMES_A_QUERY), from, to, endOf(to))).filter(b => isWholeDay(b))) bars.set(b.symbol, [...bars.get(b.symbol) ?? [], b]);
  }
  return config.grading.REVIEW_DAYS.map(days => {
    const review = { days, calls: 0, right: 0, without_price: 0 };
    for (const c of calls) {
      const until = daysAfter(c.day, days);
      if (until > to) continue;
      const own = (bars.get(c.symbol) ?? []).filter(b => b.sessionDate > c.day && b.sessionDate <= until).sort((a, b) => (a.sessionDate < b.sessionDate ? -1 : 1)), end = own.at(-1);
      if (!end || end.sessionDate < daysAfter(until, -5) || [own[0]!.open, end.close].some(p => parseDecimal(p) <= 0n)) { review.without_price++; continue; }
      const { state } = gradeFromSessions({ action: c.action, sessions: [{ open: parseDecimal(own[0]!.open), close: parseDecimal(end.close) }], bandBps: RULES.grading.bandBps[c.symbol.includes('/') ? 'crypto' : 'us_equity'], horizonSessions: 1 });
      review.calls++;
      if (state === 'right') review.right++;
    }
    return review;
  });
}

const OUTCOMES: Record<keyof Score['outcomes'], string> = { done: 'carried out', skipped: 'skipped by the Owner', expired: 'left to expire', blocked: 'blocked by the risk gate', other: 'approved or refused at the check, and never bought or sold', none: 'no proposal' };
/** From here on the database needs a look (DBS-007, docs/60-capacity-and-budgets.md section 5). */
const DATABASE_LOOK = 2_000_000_000;
/** The same report to read. */
export function inWords(w: Weekly): string {
  const share = (t: { final: number; right: number; letGo: number }): string => `${t.final === 0 ? 'no final grade yet' : `${sharePct(t)}% (${t.right} of ${t.final})`}${t.letGo ? `, ${t.letGo} of them let go without all their prices` : ''}`;
  const ofCheck = (t: Score['checks']['sentiment']): string => `${t.says ? t.says.toLowerCase() : share(t)}${t.noOpinion ? `; no opinion ${t.noOpinion} times, not graded` : ''}`;
  const dollars = (micro: number): string => `$${(micro / 1_000_000).toFixed(2)}`, cents = (c: number): string => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toFixed(2)}`, list = (all: string[], none: string): string[] => (all.length ? all.map(x => `- ${x}`) : [none]);
  const { result: r, score: s } = w;
  return [
    `# Pentad, week to ${w.to}`, '', `Segment since ${w.segment.started_on}${w.segment.reason ? `: ${w.segment.reason}` : ': no trial has begun'}.${w.segment.earlier.length ? ` Earlier segments, reported by themselves: ${w.segment.earlier.map(e => `${e.started_on} (${e.reason})`).join('; ')}.` : ''}`, '',
    '## Go-live conditions', '', '| # | Condition | Needs | Now | Met |', '| --- | --- | --- | --- | --- |', ...w.conditions.map(c => `| ${c.n} | ${c.name} | ${c.needs} | ${c.value} | ${c.met ? 'yes' : 'no'} |`), '', ...w.counted_orders.flatMap((o, k) => [...(k ? [] : ['Orders that condition 6 counted. One that was changed in Alpaca\'s own app has more than one number there.', '']), `- ${o.day} ${o.side} ${o.symbol}: ${o.why} (${o.broker_orders} at the broker)`]), '',
    '## Result since the start', '', `- Pentad ${perCent(r.since_start_bps)}, after the cost model ${perCent(r.after_costs_bps)} (${cents(r.cost_cents)} charged)`, `- Buy and hold ${perCent(r.buy_and_hold_bps)}${r.left_out.length ? `, without ${r.left_out.join(', ')}: no first price` : ''}`,
    `- The same cash in ${COMPARED} ${perCent(r.spy_bps)}`, `- Largest fall ${perCent(r.max_drawdown_bps)}, buy and hold ${perCent(r.buy_and_hold_drawdown_bps)}`, `- Dividends that the account did not pay and Pentad added: ${cents(r.dividends_added_cents)}`, '',
    '## Calls and checks', '', `- Calls: ${share(s.calls)}; ${s.calls.open} still open${s.calls.notGraded ? `; ${s.calls.notGraded} not graded, never in the universe: ${s.calls.names.join(', ')}` : ''}`,
    ...(Object.keys(OUTCOMES) as (keyof Score['outcomes'])[]).filter(o => s.outcomes[o].calls > 0).map(o => `  - ${OUTCOMES[o]}: ${s.outcomes[o].calls}, ${share(s.outcomes[o])}`),
    ...w.reviews.map(v => `- After ${v.days} days: ${v.calls === 0 ? 'none yet' : `${v.right} of ${v.calls} right`}${v.without_price ? `, ${v.without_price} without a price` : ''}`), `- Fundamentals: ${ofCheck(s.checks.fundamentals)}`, `- Sentiment: ${ofCheck(s.checks.sentiment)}`, `- Technicals: ${ofCheck(s.checks.technicals)}`, '',
    '## What the figures rest on', '', ...list([...w.not_comparable.map(n => `${n.symbol} is not comparable since ${n.since}: a merger, a spin-off or a dividend in another currency`), ...w.not_explained.map(n => `${n.symbol} is not explained on ${n.days.join(', ')}`), ...w.corrections.map(c => `${c.day} ${c.symbol}: ${c.kind.replaceAll('_', ' ')}${c.ex_date ? ` of ${c.ex_date}` : ''}, ${c.qty} shares, ${cents(c.cents)} (${c.source})`)], 'Nothing was corrected.'), '',
    '## The week', '', `- Runs: ${w.week.runs.complete} complete, ${w.week.runs.degraded} incomplete, ${w.week.runs.failed} failed, ${w.week.runs.missing} missing`, `- Orders: ${Object.entries(w.week.orders).map(([k, n]) => `${n} ${k.replaceAll('_', ' ')}`).join(', ') || 'none'}; made in Alpaca's own app: ${w.week.outside_trades}`,
    ...list(w.week.incidents.map(i => `${i.day}: ${i.what}`), '- No incident'), '',
    '## Spend', '', `- AI: ${dollars(w.spend.ai_week_micro_usd)} this week for ${w.spend.model_calls} model calls, ${dollars(w.spend.ai_micro_usd)} since the start`, `- Calls to data providers this week: ${w.spend.provider_calls}`, ...w.spend.busiest_days.map(b => `- ${b.provider}: ${b.calls} of ${b.limit} calls on its busiest day`), `- Database: ${(w.spend.database_bytes / 1_000_000).toFixed(1)} MB${w.spend.database_bytes > DATABASE_LOOK ? ', which is over 2 GB. Something is stored in it that belongs in R2, and at 10 GB it is full' : ''}`, `- Workflow steps this week, the Intelligence Engine's left out: ${w.spend.workflow_steps}`, '',
    '## Honest limits', '', 'Paper fills are kinder than real ones; the cost model above stands in for that. Eight to twelve weeks cannot prove an edge: passing means that nothing is obviously broken and that it did no worse than doing nothing.', '',
  ].join('\n');
}

/** The last Friday before a day: the end of the newest week whose report was due by that day's evening. */
export const weekEndBefore = (londonDate: string): string => new Date(Date.parse(londonDate) - (((new Date(londonDate).getUTCDay() + 1) % 7) + 1) * 86_400_000).toISOString().slice(0, 10);

/** Writes the report of the week that ended on `to`, once: on Saturday morning, or when that failed after the next evening's run. Whoever comes later finds its row and does nothing. */
export async function writeWeekly(env: Pick<Env, 'DB' | 'RAW'>, to: string, now: () => string): Promise<string | null> {
  const db = env.DB, accountId = await theAccount(db), startedAt = now();
  if (accountId === null) return null;
  const id = `weekly:${accountId}:${to}`, key = `reports/weekly/${to}`;
  if (await db.prepare('SELECT 1 FROM job_runs WHERE id = ?').bind(id).first()) return `${key}.json`;
  const write = (rowId: string, ok: boolean, note: string): Promise<void> => recordJob(db, { id: rowId, runId: id, step: 'weekly report', startedAt, finishedAt: now(), ok, items: ok ? 1 : 0, dropped: 0, costMicroUsd: 0, note });
  try {
    const report = await weeklyReport(db, accountId, to);
    if (!report) return null;
    await env.RAW.put(`${key}.md`, inWords(report), { httpMetadata: { contentType: 'text/markdown; charset=utf-8' } });
    await env.RAW.put(`${key}.json`, JSON.stringify(report), { httpMetadata: { contentType: 'application/json' } });
    // In the app only, and without a figure (OPS-005). Before the row: once that is there, nobody tries again.
    await notify(db, { accountId, kind: 'weekly_report', category: 'research', title: 'The weekly report is written', body: `The week to ${new Date(to).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}. The Scorecard has the newest figures.`, link: '/scorecard', dedupeKey: id, silent: true }, now());
    const eight = (is: (c: Condition) => boolean): string => report.conditions.map(c => (is(c) ? '1' : '0')).join('');
    // Read by scripts/gate_data.mjs. In the database, which is private; a gate's public log never says which one is not met.
    await write(id, true, JSON.stringify({ report: `${key}.json`, to, segment: report.segment.started_on, measured: eight(c => c.measured), met: eight(c => c.met), limits: report.limits }));
    return `${key}.json`;
  } catch (error) {
    await write(`${id}:failed:${startedAt}`, false, `could not be written (${error instanceof Error ? error.name : 'unknown'})`);
    throw error;
  }
}
