// The Portfolio manager's side of a run: its sheet, the checks on its words, and its one call (ENG-050, AGT-024, AGT-044).
// The sheet is built from validated verdicts and from numbers code worked out. No headline, filing title or company name
// is read here, so nothing a provider wrote can reach it raw. What each decision may become is packages/core/manager's.
import prices from '../../../../config/ai-prices.json' with { type: 'json' };
import trading from '../../../../config/trading.json' with { type: 'json' };
import { money, plainPct, weightPct } from '@pentad/core/format';
import type { ManagerDecision } from '@pentad/core/manager';
import { tradingRules } from '@pentad/core/rules';
import type { Broker } from '../broker/broker.ts';
import type { Env } from '../env.ts';
import type { Run, StepResult } from '../pipeline/run.ts';
import { appendOnce, appendTogether } from '../storage/journal.ts';
import { ask } from './ask.ts';
import { hashOf } from './build.ts';
import { d1Ledger } from './ledger.ts';
import { Meter } from './meter.ts';
import { CARRIED, type ResearchDeps } from './research.ts';
import { ManagerAnswer } from './schemas.ts';
import { agentSetups } from './setups.ts';
import { mayGoToTheModel } from './sources.ts';
import type { FactItem } from './sheet.ts';
import { checkText, parseAnswer, type RejectReason, type TextRules, type Validated } from './validate.ts';

const RULES = tradingRules(trading);

export interface ManagerCheck { id: string; check: string; result: string; /** Set when it is an earlier day's verdict carried forward. */ from?: string }
export interface ManagerName { symbol: string; held: boolean; eligible: boolean; why_not_eligible?: string; weight?: string; agree: string; checks: ManagerCheck[] }
export interface ManagerSheet {
  as_of: string;
  portfolio: { value: string; cash: string; positions: number };
  limits: { size_of_a_buy: string; new_buys_a_day: number };
  names: ManagerName[];
}

export interface VerdictRow { symbol: string; check_name: 'fundamentals' | 'sentiment' | 'technicals'; label: string; text: string | null; carried_from: string | null }
export interface CandidateRow { symbol: string; agree: number; eligible: number; ineligible_reason: string | null; score: number }
export interface Holdings { valueCents: bigint; cashCents: bigint; positions: readonly { symbol: string; /** Null when the broker gave no price: then no weight is shown. */ valueCents: bigint | null }[] }

const CHECKS = [['fundamentals', 'F', 'Fundamentals'], ['sentiment', 'S', 'Sentiment'], ['technicals', 'T', 'Technicals']] as const;

/** Held names first, then the rest by score. */
export function managerSheet(asOf: string, candidates: readonly CandidateRow[], verdicts: readonly VerdictRow[], holdings: Holdings): ManagerSheet {
  const held = (c: CandidateRow): boolean => c.ineligible_reason === 'Already held';
  const order = [...candidates].sort((a, b) => Number(held(b)) - Number(held(a)) || b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
  const names = order.map((c): ManagerName => {
    const position = holdings.positions.find(p => p.symbol === c.symbol);
    const checks = CHECKS.map(([check, letter, name]): ManagerCheck => {
      const v = verdicts.find(x => x.symbol === c.symbol && x.check_name === check);
      return { id: `${c.symbol}.${letter}`, check: name, result: v ? [v.label, v.text].filter(Boolean).join('. ') : 'No verdict', ...(v?.carried_from ? { from: v.carried_from } : {}) };
    });
    return {
      symbol: c.symbol, held: held(c), eligible: c.eligible === 1, ...(c.ineligible_reason && !held(c) ? { why_not_eligible: c.ineligible_reason } : {}),
      ...(position && position.valueCents !== null && holdings.valueCents > 0n ? { weight: weightPct(position.valueCents, holdings.valueCents) } : held(c) ? { weight: 'not known' } : {}), agree: `${c.agree} of 3 checks agree`, checks,
    };
  });
  const { minWeightBps, maxWeightBps } = RULES.sizing;
  return {
    as_of: asOf,
    portfolio: { value: money(holdings.valueCents), cash: money(holdings.cashCents), positions: holdings.positions.length },
    limits: { size_of_a_buy: `${plainPct(minWeightBps)} to ${plainPct(maxWeightBps)} of the portfolio`, new_buys_a_day: RULES.limits.maxNewTradesPerDay },
    names,
  };
}

export interface ManagerDecisions {
  /** In the manager's order, for `applyDecisions`. */
  decisions: ManagerDecision[];
  /** Decisions dropped for what they said, for `rejected_actions`. A held name among them becomes Hold (ENG-051). */
  refused: { symbol: string; action: string; reason: string }[];
}

/**
 * A decision whose reason breaks a text rule is dropped alone and never repaired. The whole answer is refused when it does
 * not match the schema, or when more than half of its decisions are dropped: that is not a slip.
 */
export function validateManager(raw: string, sheet: ManagerSheet, rules: TextRules): Validated<ManagerDecisions> {
  const got = parseAnswer(raw, ManagerAnswer);
  if (!got.ok) return got;
  const out: ManagerDecisions = { decisions: [], refused: [] };
  let first: { reason: RejectReason; detail: string } | null = null;
  for (const d of got.answer.decisions) {
    const name = sheet.names.find(n => n.symbol === d.symbol);
    if (!name) { out.refused.push({ symbol: d.symbol.slice(0, 20), action: d.action, reason: 'not on the shortlist' }); first ??= { reason: 'another ticker', detail: d.symbol }; continue; }
    const item = (id: string, label: string, value: string): FactItem => ({ id, kind: 'check', label, value, source: 'Pentad', date: sheet.as_of });
    const checks = name.checks.map(c => ({ ...item(c.id, c.check, c.result), ...(c.from ? { date: c.from } : {}) }));
    const agree = item(`${name.symbol}.A`, 'Agreement', name.agree);
    const stranger = d.cited.find(id => !checks.some(c => c.id === id));
    const failure = stranger !== undefined || !d.cited.length
      ? { reason: 'cites an item that is not on the sheet' as const, detail: stranger ?? 'nothing cited' }
      : checkText(d.reason, { symbol: name.symbol, name: name.symbol, asset_class: 'us_equity', as_of: sheet.as_of, items: [...checks, agree] }, [...checks.filter(c => d.cited.includes(c.id)), agree], rules, { manager: true });
    if (failure) { out.refused.push({ symbol: d.symbol, action: d.action, reason: failure.detail ? `${failure.reason}: ${failure.detail}` : failure.reason }); first ??= failure; continue; }
    out.decisions.push({ ...d, weight_pct: d.weight_pct ?? null });
  }
  if (first && out.refused.length * 2 > got.answer.decisions.length) return { ok: false, reason: first.reason, detail: `${out.refused.length} of ${got.answer.decisions.length} decisions; ${first.detail}` };
  return { ok: true, answer: out };
}

/** `answer` is null when there was no usable one: every held name then holds, nothing is bought, and the run is not whole. */
export interface ManagerResult extends StepResult { answer: ManagerDecisions | null; whole: boolean }

const folderOf = (run: Run): string => `sheets/${run.londonDate}/${run.runId}/manager`;
/** An answer is kept under its call's id, and counts once that call is on record as good. */
const answerKey = (run: Run, callId: string): string => `${folderOf(run)}/answer-${callId.split(':').at(-1)!}.json`;

/** What came of asking the manager in this run: its answer, null when there was no usable one, undefined when it was not asked. */
export async function storedAnswer(env: Pick<Env, 'DB' | 'RAW'>, run: Run): Promise<ManagerDecisions | null | undefined> {
  const { results } = await env.DB.prepare("SELECT id, outcome, sheet_hash FROM agent_calls WHERE run_id = ? AND agent = 'manager'").bind(run.runId).all<{ id: string; outcome: string; sheet_hash: string }>();
  const good = results.find(c => c.outcome === 'ok');
  if (!good) return results.length ? null : undefined;
  const kept = await (await env.RAW.get(answerKey(run, good.id)))?.json<{ sheet_hash: string; answer: ManagerDecisions }>();
  if (kept?.sheet_hash !== good.sheet_hash) throw new Error("the manager's stored answer is missing or belongs to another sheet");
  return kept.answer;
}

export async function managerStep(env: Pick<Env, 'DB' | 'RAW' | 'DATA_SOURCE'>, run: Run, broker: Pick<Broker, 'account' | 'positions'>, getDeps: () => ResearchDeps): Promise<ManagerResult> {
  const db = env.DB, base = `${run.runId}:manager`, folder = folderOf(run);
  const result = (answer: ManagerDecisions | null, costMicroUsd: number, note: string | null): ManagerResult => ({
    answer, items: answer?.decisions.length ?? 0, dropped: answer?.refused.length ?? 0, costMicroUsd, note, whole: answer !== null,
  });
  const wording = (answer: ManagerDecisions): string | null => (answer.refused.length ? `dropped for its wording: ${answer.refused.map(r => `${r.symbol} ${r.action}`).join(', ')}` : null);
  // Technicals, eligibility, the portfolio's value and every weight are worked out from Alpaca's prices. Without them there is
  // nothing to decide on, so while Alpaca is not confirmed for the model the manager is not asked at all. Read strictly on
  // purpose: NYSE's agreement counts "all information that derives from any such information" as market data. Whether it
  // applies to Alpaca's free plan, and to a processor that works only for the Owner, is what the Owner is asking Alpaca.
  if (!mayGoToTheModel(env.DATA_SOURCE).has('alpaca')) return { ...result(null, 0, "the manager was not asked: its sheet rests on Alpaca's prices, and those are not confirmed for the model"), lasting: "The manager is not asked: Alpaca's data is not confirmed for the model." };
  // What came of the first go stands, a good answer and none alike: a second go neither asks nor pays again.
  const before = await storedAnswer(env, run);
  if (before !== undefined) return result(before, 0, before ? wording(before) : 'the manager was asked and gave no usable answer');

  const [candidates, verdicts, account, positions] = await Promise.all([
    db.prepare('SELECT symbol, agree, eligible, ineligible_reason, score FROM candidates WHERE run_id = ? AND shortlisted = 1').bind(run.runId).all<CandidateRow>(),
    db.prepare(
      `SELECT v.symbol, v.check_name, v.label, v.text, CASE WHEN c.reject_reason LIKE '${CARRIED}%' THEN (SELECT o.london_date FROM verdicts w JOIN runs o ON o.id = w.run_id WHERE w.id = v.reused_from) END AS carried_from
       FROM verdicts v JOIN candidates k ON k.run_id = v.run_id AND k.symbol = v.symbol AND k.shortlisted = 1 LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.run_id = ?`,
    ).bind(run.runId).all<VerdictRow>(),
    broker.account(), broker.positions(),
  ]);
  if (!candidates.results.length) {
    // Nobody on the list is an answer; no list at all means the step before failed.
    const listed = await db.prepare('SELECT 1 FROM candidates WHERE run_id = ? LIMIT 1').bind(run.runId).first();
    return listed ? result({ decisions: [], refused: [] }, 0, 'no name to decide on') : result(null, 0, 'the manager was not asked: there is no list of candidates');
  }
  const sheet = managerSheet(run.asOf, candidates.results, verdicts.results, { valueCents: account.equityCents, cashCents: account.cashCents, positions: positions.filter(p => p.qty !== 0n) });
  const hash = await hashOf([sheet.portfolio, sheet.limits, sheet.names]);
  // A second go after a cut can see other prices, so the sheet is stored under its own hash and only the first is journalled.
  const key = `${folder}/${hash}.json`;
  await env.RAW.put(key, JSON.stringify(sheet), { httpMetadata: { contentType: 'application/json' } });
  await appendOnce(db, 'fact_sheets', { id: `${base}:${hash.slice(0, 12)}`, run_id: run.runId, symbol: '*', agent: 'manager', as_of: run.asOf, sheet_hash: hash, item_count: sheet.names.length, r2_key: key, created_at: new Date().toISOString() });

  const deps = getDeps();
  const members = await db.prepare('SELECT DISTINCT symbol FROM candidates WHERE run_id = ?').bind(run.runId).all<{ symbol: string }>();
  const rules: TextRules = { ...deps.rules, tickers: new Set(members.results.map(m => m.symbol)) };
  const meter = new Meter(trading.budgets.AI_DAILY_BUDGET_USD, d1Ledger(db, run.londonDate), prices);
  const clock = deps.clock ?? { now: () => Date.now(), sleep: (ms: number) => new Promise<void>(done => { setTimeout(done, ms); }) };
  const asked = await ask(agentSetups(deps.models).manager, base, sheet, hash, raw => validateManager(raw, sheet, rules), { model: deps.model, meter, clock });
  // The answer first, then its calls: until they are on record it counts for nothing, and a cut in between asks again.
  const last = asked.calls.at(-1);
  if (asked.answer && last) await env.RAW.put(answerKey(run, last.id), JSON.stringify({ sheet_hash: hash, answer: asked.answer }), { httpMetadata: { contentType: 'application/json' } });
  // All or none: a refused answer alone on record would read as "asked, and nothing usable came".
  await appendTogether(db, asked.calls.map(c => ['agent_calls', { run_id: run.runId, symbol: null, ...c, created_at: new Date().toISOString() }]));
  const cost = asked.calls.reduce((sum, c) => sum + (c.cost_micro_usd ?? 0), 0);
  if (!asked.answer) return result(null, cost, `the manager gave no usable answer: ${asked.why}`);
  return result(asked.answer, cost, wording(asked.answer));
}
