// The Phase 4 report: what the Owner decides from whether the paper account is connected (docs/50-phases.md). Written by code from
// what is stored, again after each practice evening, so the newest one has all. It holds results, so it goes to R2 and nowhere else
// (ADR-013). What the build wants the Owner to know beside it is added by hand, in the place left for it.
import config from '../../../../config/trading.json';
import { parseDecimal } from '@pentad/core/decimal';
import { practiceResult, type PracticeBuy, type PracticeFate, type PracticeResult } from '@pentad/core/practice';
import type { ReplayBar } from '@pentad/core/replay';
import type { ComparisonRow, ReplayReport } from '@pentad/core/replay-report';
import type { CheckResult } from '@pentad/core/risk';
import { tradingRules } from '@pentad/core/rules';
import { sinceStartBps } from '@pentad/core/scorecard';
import { singleStep } from '@pentad/core/sizing';
import type { Env } from '../env.ts';
import { COMPARED } from '../run/collect.ts';
import { barsAsOf } from '../storage/bars.ts';
import { membersOfVersion } from '../storage/members.ts';
import { isWholeDay } from './bars.ts';
import { buyAndHold } from './line.ts';
import { ITS_KIND, cells, notCounted, otherDays, percent, practiceReport, reportToPassOn, some } from './practice-report.ts';
import type { Run, StepResult } from './run.ts';
import { stricterNews, stricterWords } from './stricter-news.ts';

const RULES = tradingRules(config), CASH = BigInt(config.trial.STARTING_CASH_USD) * 100n;
const NAMES_A_QUERY = 50;
const dollars = (cents: bigint): string => `$${(cents / 100n).toLocaleString('en-US')}.${String(cents % 100n).padStart(2, '0')}`, usd = (micro: number): string => `$${(micro / 1_000_000).toFixed(4)}`;
const price = (p: bigint | null): string => (p === null ? '' : `$${(Number(p) / 1e9).toFixed(2)}`);

interface Evening { id: string; day: string; session: string | null; version: string; status: string | null; published: number }
interface Made { id: string; run: string; symbol: string; side: 'buy' | 'sell'; qty: string; limit: string | null; price: string; status: string; checks: string; reasons: string | null }
interface Agent { agent: string; calls: number; refused: number; failed: number; micro: number; most: number }

const FATES: Record<PracticeFate, string> = {
  held: 'still held', 'sold by its stop': 'sold by its stop-loss', 'not filled': 'not bought: the price was above the limit', 'no price that day': 'not bought: it had no price that day', 'still held from before': 'held already, so not bought again',
  'no cash left': 'not bought: no cash left', 'waits for its first price': 'too new to say',
};
const sharePct = (r: PracticeResult): bigint => ((r.valueCents - r.cashCents) * 100n + r.valueCents / 2n) / r.valueCents;
export interface Would { result: PracticeResult; /** The first proposal's evening, when it was before the close that all is compared from: a coin's at a weekend. */ early: string | null; from: string; to: string; basketBps: bigint | null; spyBps: bigint | null }

/** Null until a proposal that passed has had a session after it. */
async function wouldHaveHeld(db: D1Database, run: Run, evenings: readonly Evening[], made: readonly Made[]): Promise<Would | null> {
  const first = evenings.find(e => e.published && e.session !== null);
  if (!first) return null;
  const from = first.session!, byId = new Map(evenings.map(e => [e.id, e])), bought = made.filter(p => p.side === 'buy' && p.status !== 'blocked' && p.limit !== null), names = [...new Set(bought.map(p => p.symbol))];
  const early = bought.map(p => byId.get(p.run)!.day).filter(d => d < from).sort()[0] ?? null;
  const bars = new Map<string, ReplayBar[]>();
  for (let k = 0; k < names.length + 1; k += NAMES_A_QUERY) {
    for (const b of (await barsAsOf(db, [...names, COMPARED].slice(k, k + NAMES_A_QUERY), early ?? from, run.londonDate, run.asOf)).filter(b => isWholeDay(b))) {
      bars.set(b.symbol, [...bars.get(b.symbol) ?? [], { date: b.sessionDate, open: parseDecimal(b.open), high: parseDecimal(b.high), low: parseDecimal(b.low), close: parseDecimal(b.close) }]);
    }
  }
  const fund = bars.get(COMPARED) ?? [];
  bars.delete(COMPARED);
  // The evenings' own sessions, and those of the fund: an evening that never began had a session all the same.
  const sessions = [...new Set([...evenings.flatMap(e => e.session ?? []), ...fund.map(b => b.date)])].filter(d => d >= from).sort();
  if (sessions.length < 2) return null;
  const terms = new Map((await membersOfVersion(db, run.universeVersion, names)).map(m => [m.symbol, m]));
  const buys = bought.flatMap((p): PracticeBuy[] => {
    const e = byId.get(p.run)!, m = terms.get(p.symbol), coin = p.symbol.includes('/');
    // A share is proposed only on an evening after a session.
    if (!m || (!coin && e.session === null)) return [];
    return [{ symbol: p.symbol, assetClass: coin ? 'crypto' : 'us_equity', priceSteps: coin && m.priceStep !== null ? singleStep(parseDecimal(m.priceStep)) : RULES.sizing.sharePriceSteps, day: e.day, session: e.session ?? e.day, qty: parseDecimal(p.qty), limitPrice: parseDecimal(p.limit!), referencePrice: parseDecimal(p.price) }];
  });
  const members = (await membersOfVersion(db, first.version, [])).map(m => m.symbol), basket = (await buyAndHold(db, run, members, CASH, sessions)).values;
  const [start, end] = [sessions[0], sessions.at(-1)].map(day => fund.find(b => b.date === day)?.close);
  return {
    result: practiceResult({ startingCashCents: CASH, stopLossBps: RULES.limits.stopLossBps, costBps: RULES.costBps, buys, bars, sessions }), early, from, to: sessions.at(-1)!,
    basketBps: basket && sinceStartBps(basket.at(-1)!, CASH), spyBps: start && end ? sinceStartBps(end, start) : null,
  };
}

type Kept<T> = T extends bigint ? string : T extends object ? { [K in keyof T]: Kept<T[K]> } : T;
type StoredReplay = Kept<ReplayReport>;
/** The newest replay that worked, as it was written down: its figures are text there. */
async function newestReplay({ DB, RAW }: Pick<Env, 'DB' | 'RAW'>, asOf: string): Promise<StoredReplay | null> {
  const note = await DB.prepare("SELECT note FROM job_runs WHERE step = 'replay' AND ok = 1 AND created_at <= ? ORDER BY rowid DESC LIMIT 1").bind(asOf).first<string>('note');
  const key = /report: (\S+\.json)/.exec(note ?? '')?.[1], file = key === undefined ? null : await RAW.get(key);
  return file && await file.json<StoredReplay>();
}
const table = (what: string, unit: (setting: number) => string, rows: readonly Kept<ComparisonRow>[]): string[] => [
  cells(what, 'Result', 'Largest fall', 'Trades', 'Stop-losses hit', 'Days without new buys'), cells('---', '---', '---', '---', '---', '---'),
  ...rows.map(r => cells(`${unit(r.setting)}${r.current ? ' (the rule today)' : ''}`, percent(BigInt(r.sinceStartBps)), percent(BigInt(r.maxDrawdownBps)), r.trades, r.stopsHit, r.buysStoppedDays)), '',
];
const replayPart = (r: StoredReplay | null): string[] => (r === null
  ? ['No replay has been run yet. How to run one is in the runbook, "Replay the stored history".', '']
  : [
    `From ${r.from} to ${r.to}, ${r.sessions} sessions. ${r.coverage.judgedPct}% of the universe could be judged.${r.coverage.usable ? '' : ' That is too little: no figure of this part may be used.'}`, '',
    `Result ${percent(BigInt(r.result.sinceStartBps))} with a largest fall of ${percent(BigInt(r.result.maxDrawdownBps))}; buy and hold ${percent(BigInt(r.benchmark.sinceStartBps))} with ${percent(BigInt(r.benchmark.maxDrawdownBps))}.`, '',
    '**The daily loss limit**', '', ...table('Buys stop after a loss of', s => `${s / 100}%`, r.dailyLossLimits), '**The stop-loss**', '', ...table('Sold when it falls', s => `${s / 100}%`, r.stopLosses),
    '**The wait before a name is bought again after its stop-loss**', '', ...table('Sessions', String, r.stopWaits), '**What to know before reading these**', '', ...r.notes.map(n => `- ${n}`), '',
  ]);

export async function phase4Report(env: Pick<Env, 'DB' | 'RAW'>, run: Run): Promise<string> {
  const db = env.DB, mine = ITS_KIND, others = await otherDays(db, run);
  const [e, p, a, d] = await db.batch([
    db.prepare(`SELECT r.id, r.london_date AS day, r.us_session_date AS session, r.universe_version AS version, (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) AS status, EXISTS (SELECT 1 FROM publications b WHERE b.id = r.id) AS published
      FROM runs r WHERE r.id IN (${mine}) ORDER BY r.london_date, r.rowid`).bind(run.accountId, run.runId),
    db.prepare(`SELECT p.id, p.run_id AS run, p.symbol, p.side, p.qty, p.limit_price AS "limit", p.reference_price AS price, p.initial_status AS status, v.checks_json AS checks, v.portfolio_json -> 'reasons' AS reasons
      FROM proposals p JOIN risk_reviews v ON v.proposal_id = p.id AND v.stage = 'proposed' WHERE p.account_id = ?1 AND p.mode = 'dry' AND p.run_id IN (${mine}) ORDER BY p.created_at, p.rowid`).bind(run.accountId, run.runId),
    // One without a sheet was never asked: the market was closed, or no sheet could be made.
    db.prepare(`SELECT agent, SUM(calls) AS calls, SUM(refused) AS refused, SUM(failed) AS failed, SUM(micro) AS micro, MAX(micro) AS most FROM (SELECT agent, run_id, SUM(COALESCE(cost_micro_usd, 0) > 0) AS calls, SUM(outcome = 'rejected') AS refused, SUM(outcome = 'error' AND sheet_hash <> '') AS failed, COALESCE(SUM(cost_micro_usd), 0) AS micro
      FROM agent_calls WHERE run_id IN (${mine}) GROUP BY agent, run_id) GROUP BY agent ORDER BY agent`).bind(run.accountId, run.runId),
    db.prepare(`SELECT COUNT(*) AS n FROM rejected_actions WHERE run_id IN (${mine})`).bind(run.accountId, run.runId),
  ]);
  const evenings = e!.results as unknown as Evening[], made = p!.results as unknown as Made[], agents = a!.results as unknown as Agent[], refused = (d!.results[0] as { n: number }).n;
  const before = evenings.filter(x => x.id !== run.runId), count = (status: string): number => before.filter(x => x.status === status).length, blocked = made.filter(x => x.status === 'blocked');
  const why = new Map<string, number>();
  for (const x of blocked) {
    const own = [...(JSON.parse(x.checks) as CheckResult[]).filter(c => !c.ok).map(c => c.title ?? c.label), ...(x.reasons === null ? [] : JSON.parse(x.reasons) as string[])];
    for (const w of new Set(own)) why.set(w, (why.get(w) ?? 0) + 1);
  }
  const would = await wouldHaveHeld(db, run, evenings, made), replay = await newestReplay(env, run.asOf), total = agents.reduce((sum, x) => sum + x.micro, 0);
  const gain = would && sinceStartBps(would.result.valueCents, CASH);
  return [
    `# The Phase 4 report, up to ${run.londonDate}`, '',
    'Should the paper account at Alpaca be connected? Until the Owner says yes, no order goes anywhere. A yes is for paper money only: real money has its own gate, later.', '',
    'Code wrote this from what is stored, and no AI had a part in it. The reasons it quotes are sentences that code writes too: the manager picks them from a fixed list.', '', ...notCounted(others),
    '## In short', '',
    `- Evenings before this one: ${before.length}. Complete ${count('complete')}, incomplete ${count('degraded')}, failed ${count('failed')}. Published: ${before.filter(x => x.published).length}, and tonight's ${evenings.some(x => x.id === run.runId && x.published) ? 'as well' : 'not'}.`,
    `- Proposals: ${made.length}. The limits passed ${made.length - blocked.length} and blocked ${blocked.length}. Another ${refused} decisions of the manager became no proposal.`,
    `- The AI cost ${usd(total)} in all.`,
    would ? `- Had every proposal that passed been bought: ${percent(gain)} by ${would.to}, buy and hold ${percent(would.basketBps)}. A few days say nothing about how good the choices are.` : '- What the proposals would have come to cannot be said yet: none has had a session after it.',
    `- The replay of the past, without any AI: ${replay ? `${percent(BigInt(replay.result.sinceStartBps))} against ${percent(BigInt(replay.benchmark.sinceStartBps))} for buy and hold${replay.coverage.usable ? '' : ', on too few prices to be used'}` : 'not run yet'}.`, '',
    '## What the Owner should know before a yes', '', '_To be written by hand before this is sent._', '',
    '## What the limits said', '', ...some([...why].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)), ([w, n]) => `${w.replace(/\.$/, '')}: ${n}`, 'Nothing was blocked.'), '',
    '## What each agent cost', '', cells('Agent', 'Paid calls', 'Answers dropped', 'Calls that failed', 'Cost', 'Most in one evening'), cells('---', '---', '---', '---', '---', '---'), ...agents.map(x => cells(x.agent, x.calls, x.refused, x.failed, usd(x.micro), usd(x.most))), '',
    'Technicals and the risk gate are code and cost nothing.', '',
    '## If every proposal that passed had been bought', '',
    ...(would ? [
      `Starting with ${dollars(CASH)} at the close of ${would.from}: ${dollars(would.result.valueCents)} at the close of ${would.to}, ${percent(gain)}, after ${dollars(would.result.costCents)} for the cost of trading. ${sharePct(would.result)}% of the money was in names at the end, and the rest was cash. The same money in equal parts of every name on the list of the first evening, which pays no cost: ${percent(would.basketBps)}. In ${COMPARED}: ${percent(would.spyBps)}.${would.early === null ? '' : ` Coins proposed from ${would.early} on, before that close, are in it from the opening they were bought at.`}`, '',
      'Each is bought at the next opening within its limit, once, and sold only by its stop-loss. A practice evening holds nothing, so the manager was never asked whether to sell, and the limits were never tried on a full portfolio.', '',
      cells('Proposed', 'Name', 'What became of it', 'Bought at', 'Last or sold at'), cells('---', '---', '---', '---', '---'), ...would.result.buys.map(x => cells(x.day, x.symbol, FATES[x.fate], price(x.paid), price(x.last))), '',
    ] : ['It cannot be said yet: no proposal that passed has had a session after it.', '']),
    '## If stories told together counted for less', '', ...stricterWords(await stricterNews(env, run)),
    '## The replay of the past', '', ...replayPart(replay),
    (await practiceReport(db, run)).replace(/^# /, '## ').replace(/^## (?=The evenings$|The proposals$|What was )/gm, '### ').replace(/^### (?=\d{4}-)/gm, '#### '),
  ].join('\n');
}

/** After each practice evening: the evenings alone, the whole report with them in it, and the evenings in a version without prices, to be passed on. */
export async function practiceReportStep(env: Pick<Env, 'DB' | 'RAW'>, run: Run): Promise<StepResult> {
  const key = `reports/practice/${run.londonDate}.md`;
  await env.RAW.put(key, await practiceReport(env.DB, run), { httpMetadata: { contentType: 'text/markdown; charset=utf-8' } });
  const whole = `reports/phase-4/${run.londonDate}.md`;
  await env.RAW.put(whole, await phase4Report(env, run), { httpMetadata: { contentType: 'text/markdown; charset=utf-8' } });
  const toPassOn = `reports/practice/${run.londonDate}-for-review.md`;
  await env.RAW.put(toPassOn, await reportToPassOn(env.DB, run), { httpMetadata: { contentType: 'text/markdown; charset=utf-8' } });
  return { items: 3, dropped: 0, costMicroUsd: 0, note: `report: ${key}; ${whole}; ${toPassOn}` };
}
