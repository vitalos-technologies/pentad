// The run's last deciding step: what the manager's answer becomes (ENG-050 to ENG-054, ENG-060, ENG-061, ENG-071 to
// ENG-073, RSK-002, RSK-010, RSK-040). Everything is worked out first and written in one database batch, so a run
// publishes whole or not at all. Nothing here places an order: a proposal waits for the Owner.
import config from '../../../../config/trading.json';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { opensCall, type Action } from '@pentad/core/grading';
import type { AssetClass } from '@pentad/core/indicators';
import { applyDecisions, type ManagerCall, type ManagerDecision } from '@pentad/core/manager';
import { precheck, type PrecheckInput } from '@pentad/core/prechecks';
import { reviewRisk, type RiskInput, type RiskReview } from '@pentad/core/risk';
import { tradingRules } from '@pentad/core/rules';
import { costCents, orderTerms, planBuy, sellQty, singleStep, type PriceSteps } from '@pentad/core/sizing';
import type { Broker, BrokerAsset, BrokerPosition } from '../broker/broker.ts';
import type { Env } from '../env.ts';
import { barsAsOf } from '../storage/bars.ts';
import { isWholeDay } from './bars.ts';
import { membersOf, type Run, type StepResult } from './run.ts';
import { heldSymbols, orderedSymbols, positionSymbols, type GateState } from './state.ts';

const RULES = tradingRules(config);

export interface PublishInput {
  /**
   * The validated decisions, and those whose text failed its check. Null when the manager's call failed: then every held
   * name holds and nothing is bought.
   */
  answer: { decisions: readonly ManagerDecision[]; refused: readonly { symbol: string; action: string; reason: string }[] } | null;
  state: GateState;
  broker: Pick<Broker, 'asset'>;
}

interface Proposal {
  id: string; symbol: string; side: 'buy' | 'sell'; weightBps: number | null; notionalCents: number | null; qty: string; orderType: string;
  limitPrice: string | null; stopPrice: string | null; maxCostCents: number | null; referencePrice: string; status: 'awaiting_approval' | 'blocked';
  passed: number; checks: RiskReview['checks'];
}

export async function publishStep(env: Pick<Env, 'DB' | 'TRADING_MODE'>, run: Run, input: PublishInput): Promise<StepResult> {
  const db = env.DB;
  if (!(await db.prepare('SELECT 1 FROM calls WHERE run_id = ? LIMIT 1').bind(run.runId).first())) await publish(env, run, input);
  const made = await db.prepare("SELECT (SELECT COUNT(*) FROM calls WHERE run_id = ?1) AS calls, COUNT(*) FILTER (WHERE initial_status = 'awaiting_approval') AS waiting, COUNT(*) FILTER (WHERE initial_status = 'blocked') AS blocked FROM proposals WHERE run_id = ?1")
    .bind(run.runId).first<{ calls: number; waiting: number; blocked: number }>();
  const refused = await db.prepare('SELECT COUNT(*) AS n FROM rejected_actions WHERE run_id = ?').bind(run.runId).first<number>('n');
  const notes = [`${made!.waiting} waiting for approval`, `${made!.blocked} blocked`, ...(input.state.killSwitchOn === false ? [] : [input.state.killSwitchOn ? 'trading is stopped: no proposals' : 'the kill switch could not be read: no proposals']), ...(input.answer ? [] : ['no answer from the manager'])];
  return { items: made!.calls, dropped: refused ?? 0, costMicroUsd: 0, note: notes.join('; ') };
}

async function publish(env: Pick<Env, 'DB' | 'TRADING_MODE'>, run: Run, { answer, state, broker }: PublishInput): Promise<void> {
  const db = env.DB;
  const positions = new Map(state.positions.map(p => [p.symbol, p]));
  const held = heldSymbols(state.positions, RULES.sizing.minOrderValueCents);

  // Judged on what is held now, not on what the manager was shown: a stop may have sold a name since.
  const shown = (await db.prepare('SELECT symbol, eligible FROM candidates WHERE run_id = ? AND shortlisted = 1 ORDER BY symbol').bind(run.runId).all<{ symbol: string; eligible: number }>()).results;
  const list = [...shown.map(c => ({ symbol: c.symbol, held: held.has(c.symbol), eligible: c.eligible === 1 })), ...[...held].filter(s => !shown.some(c => c.symbol === s)).map(symbol => ({ symbol, held: true, eligible: false }))];
  // A name with one decision that failed its check and one that did not was decided twice, and code does not choose.
  const refused = answer?.refused ?? [];
  const failed = new Set(refused.map(r => r.symbol));
  const { calls, rejected } = applyDecisions(answer?.decisions.filter(d => !failed.has(d.symbol)) ?? [], list, { ...RULES.sizing, maxNewTradesPerDay: RULES.limits.maxNewTradesPerDay });
  // The Owner must see that a sale was asked for, and why it is a Hold.
  for (const { symbol } of refused.filter(r => r.action === 'sell')) {
    const call = calls.find(c => c.symbol === symbol);
    if (call) call.note = "asked to sell, but the manager's reason failed its check";
  }
  rejected.push(...refused, ...(answer?.decisions.filter(d => failed.has(d.symbol)) ?? []).map(d => ({ symbol: d.symbol, action: d.action, reason: 'more than one decision for this name' })));

  const last = new Map((await db.prepare('SELECT symbol, action FROM calls AS c WHERE account_id = ?1 AND rowid = (SELECT MAX(rowid) FROM calls WHERE account_id = ?1 AND symbol = c.symbol)').bind(run.accountId).all<{ symbol: string; action: Action }>())
    .results.map(c => [c.symbol, c.action]));

  // A holding or an open order under a name Pentad cannot place may be one it is about to buy, written another way: a
  // second full position. No buys until it is gone.
  const strange = (await membersOf(db, run, [...new Set([...positionSymbols(state.positions), ...orderedSymbols(state.openOrders)])])).outside;

  const proposals: Proposal[] = [];
  if (state.killSwitchOn === false) {
    for (const call of calls.filter(c => c.forward)) {
      const made = call.action === 'buy' && strange.length ? { refused: `Held or on order under a name Pentad does not know: ${strange.join(', ')}.` } : await propose(env, run, call, positions.get(call.symbol), state, await broker.asset(call.symbol));
      if ('refused' in made) rejected.push({ symbol: call.symbol, action: call.action, reason: made.refused });
      else proposals.push(made);
    }
  }

  const now = new Date().toISOString();
  const json = (rows: unknown): string => JSON.stringify(rows, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
  const first = 'NOT EXISTS (SELECT 1 FROM calls WHERE run_id = ?1)'; // the calls are written last, so this holds for the whole batch
  await db.batch([
    // Yesterday's proposals that nobody ended can no longer be approved (ENG-072).
    db.prepare(`INSERT INTO proposal_events (id, proposal_id, status, note, created_at) SELECT proposal_id || ':expired', proposal_id, 'expired', 'a new run was published', ?3 FROM v_proposal_status
      WHERE account_id = ?2 AND status IN ('awaiting_approval', 'approved', 'failed_recheck') AND proposal_id NOT IN (SELECT id FROM proposals WHERE run_id = ?1) AND ${first}`).bind(run.runId, run.accountId, now),
    db.prepare(`INSERT INTO rejected_actions (id, run_id, symbol, action, reason, created_at) SELECT ?1 || ':' || key, ?1, value ->> 'symbol', value ->> 'action', value ->> 'reason', ?3 FROM json_each(?2)
      WHERE ${first} AND NOT EXISTS (SELECT 1 FROM rejected_actions WHERE run_id = ?1)`).bind(run.runId, json(rejected), now),
    db.prepare(`INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, weight_bps, notional_cents, qty, order_type, limit_price, stop_price, max_cost_cents, reference_price, initial_status, created_at)
      SELECT value ->> 'id', ?1, ?3, ?1 || ':' || (value ->> 'symbol'), value ->> 'symbol', value ->> 'side', value ->> 'weightBps', value ->> 'notionalCents', value ->> 'qty', value ->> 'orderType', value ->> 'limitPrice', value ->> 'stopPrice',
        value ->> 'maxCostCents', value ->> 'referencePrice', value ->> 'status', ?4 FROM json_each(?2) WHERE ${first}`).bind(run.runId, json(proposals), run.accountId, now),
    // The limits and the portfolio of the day, so that the decision can always be explained (RSK-040).
    db.prepare(`INSERT INTO risk_reviews (id, proposal_id, stage, passed, checks_json, limits_json, portfolio_json, created_at)
      SELECT (value ->> 'id') || ':proposed', value ->> 'id', 'proposed', value ->> 'passed', value -> 'checks', ?3, ?4, ?5 FROM json_each(?2) WHERE ${first}`).bind(run.runId, json(proposals), json(RULES.limits), json(state), now),
    db.prepare(`INSERT INTO calls (id, run_id, account_id, symbol, action, weight_bps, reason, cited, held, opened, note, created_at)
      SELECT ?1 || ':' || (value ->> 'symbol'), ?1, ?3, value ->> 'symbol', value ->> 'action', value ->> 'weightBps', value ->> 'reason', value -> 'cited', value ->> 'held', value ->> 'opened', value ->> 'note', ?4 FROM json_each(?2) WHERE ${first}`)
      .bind(run.runId, json(calls.map(c => ({ ...c, weightBps: c.weightBps === null ? null : Number(c.weightBps), opened: opensCall(last.get(c.symbol) ?? null, c.action) }))), run.accountId, now),
  ]);
}

/** One forwarded call, sized, pre-checked and put to the gate. `refused` never becomes a proposal (RSK-010). */
async function propose(env: Pick<Env, 'DB' | 'TRADING_MODE'>, run: Run, call: ManagerCall, position: BrokerPosition | undefined, state: GateState, asset: BrokerAsset | null): Promise<Proposal | { refused: string }> {
  const assetClass = asset?.assetClass;
  if (!asset || !assetClass || assetClass === 'other') return { refused: 'Not known to the broker.' };
  const { symbol } = call;
  const coin = assetClass === 'crypto';
  // A step of zero is as good as none: that name is refused, and the others go on.
  const qtyStep = coin ? asset.qtyStep || null : RULES.sizing.shareQtyStep;
  const priceSteps: PriceSteps | null = !coin ? RULES.sizing.sharePriceSteps : asset.priceStep ? singleStep(asset.priceStep) : null;
  const price = await latestPrice(env.DB, run, symbol, assetClass);
  const id = `${run.runId}:${symbol}:proposal`;
  const heldQty = position?.qty ?? 0n;
  const type = orderTerms(call.action === 'buy' ? 'buy' : 'sell', assetClass).type;

  const common = {
    stage: 'propose', assetClass, inUniverse: true, tradable: asset.tradable, fractionable: asset.fractionable, lastTradePrice: null, priceSteps, qtyStep, heldQty,
    minOrderValueCents: RULES.sizing.minOrderValueCents[assetClass], availableCashCents: state.cashCents - state.reservedCents, hasOpenOrder: orderedSymbols(state.openOrders).has(symbol),
    accountMode: state.mode, tradingMode: env.TRADING_MODE,
  } as const satisfies Partial<PrecheckInput>;
  const gate = {
    proposalId: id, heldQty, portfolioValueCents: state.portfolioValueCents, previousCloseValueCents: state.previousCloseValueCents, netFlowsCents: state.netFlowsCents,
    buysStopped: state.buysStopped, approvedBuyIdsToday: state.approvedBuyIdsToday, killSwitchOn: state.killSwitchOn, priceSteps,
    brokerCanRestStop: true, // shares: a stop placed each session; coins: a stop-limit (docs/45-broker-spec.md section 2)
  } as const satisfies Partial<RiskInput>;
  const finish = (pre: PrecheckInput, risk: RiskInput, row: Omit<Proposal, 'id' | 'symbol' | 'orderType' | 'status' | 'passed' | 'checks'>): Proposal | { refused: string } => {
    const checked = precheck(pre, RULES.limitSanityBps);
    if (!checked.ok) return { refused: checked.reasons.join(' ') };
    const review = reviewRisk(risk, RULES.limits);
    return { id, symbol, orderType: type, ...row, status: review.ok ? 'awaiting_approval' : 'blocked', passed: review.passed, checks: review.checks };
  };

  if (call.action === 'sell') {
    if (!position?.price || position.price <= 0n || qtyStep === null) return { refused: 'The position or its price could not be read.' };
    const qty = sellQty(heldQty, assetClass, qtyStep);
    return finish(
      { ...common, side: 'sell', priceFresh: price !== null, limitPrice: null, qty, maxCostCents: null, sellValueCents: costCents(qty, position.price) },
      { ...gate, side: 'sell', qty: null, limitPrice: null, referencePrice: null, stopPrice: null },
      { side: 'sell', weightBps: null, notionalCents: null, qty: formatDecimal(qty), limitPrice: null, stopPrice: null, maxCostCents: null, referencePrice: formatDecimal(position.price) },
    );
  }

  if (price === null || qtyStep === null || priceSteps === null) return { refused: price === null ? 'No fresh price.' : 'The size of an order could not be worked out.' };
  let plan;
  try {
    plan = planBuy({ portfolioValueCents: state.portfolioValueCents, weightBps: call.weightBps!, referencePrice: price, limitBufferBps: RULES.sizing.limitBufferBps[assetClass], stopLossBps: RULES.limits.stopLossBps, qtyStep, priceSteps });
  } catch {
    return { refused: 'The size of an order could not be worked out.' };
  }
  return finish(
    { ...common, side: 'buy', priceFresh: true, limitPrice: plan.limitPrice, qty: plan.qty, maxCostCents: plan.maxCostCents, sellValueCents: null },
    { ...gate, side: 'buy', qty: plan.qty, limitPrice: plan.limitPrice, referencePrice: price, stopPrice: plan.stopPrice },
    { side: 'buy', weightBps: Number(call.weightBps), notionalCents: Number(plan.notionalCents), qty: formatDecimal(plan.qty), limitPrice: formatDecimal(plan.limitPrice), stopPrice: formatDecimal(plan.stopPrice), maxCostCents: Number(plan.maxCostCents), referencePrice: formatDecimal(price) },
  );
}

/** A share's close for today's session; a coin's price in the UTC day still running. Null when there is none: not fresh. */
async function latestPrice(db: D1Database, run: Run, symbol: string, assetClass: AssetClass): Promise<bigint | null> {
  const day = assetClass === 'crypto' ? run.asOf.slice(0, 10) : run.usSession;
  if (!day) return null;
  const [bar] = await barsAsOf(db, [symbol], day, day, run.asOf);
  try {
    // A share's bar from before the close is not today's close. A coin trades on, and its running day is what is wanted.
    const price = bar && (assetClass === 'crypto' || isWholeDay(bar, assetClass)) ? parseDecimal(bar.close) : 0n;
    return price > 0n ? price : null;
  } catch {
    return null;
  }
}
