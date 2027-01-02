// The run's last deciding step: what the manager's answer becomes (ENG-050 to ENG-054, ENG-060, ENG-061, ENG-071 to
// ENG-073, RSK-002, RSK-010, RSK-040). Everything is read and worked out first and written in one database batch, so a run
// publishes whole or not at all, and once. Nothing here places an order: a proposal waits for the Owner.
import config from '../../../../config/trading.json';
import { formatDecimal } from '@pentad/core/decimal';
import { eventStop } from '@pentad/core/events';
import { opensCall, type Action } from '@pentad/core/grading';
import { applyDecisions, type ManagerCall, type ManagerDecision } from '@pentad/core/manager';
import { precheck, type PrecheckInput, type PrecheckReview } from '@pentad/core/prechecks';
import { reviewRisk, type RiskInput, type RiskReview } from '@pentad/core/risk';
import { tradingRules } from '@pentad/core/rules';
import { costCents, orderTerms, planBuy, sellQty, singleStep, type PriceSteps } from '@pentad/core/sizing';
import type { BrokerAsset, BrokerPosition } from '../broker/broker.ts';
import { splitSoon } from '../broker/splits.ts';
import { EXPIRED, VERSION, journalJson as json, journalVersion, newId, paidFor } from '../broker/ledger.ts';
import { accountFor, orNull, type Desk, type GateState } from '../broker/state.ts';
import { latestPrice } from './bars.ts';
import { saleWarning, unexplainedMoves } from '../run/moves.ts';
import { membersOf, type Run, type StepResult } from './run.ts';
import { newsNotRead, newsStops } from './newsbrake.ts';
import { heldSymbols, positionSymbols } from './state.ts';

const RULES = tradingRules(config);

export interface PublishInput {
  /**
   * The validated decisions, and those whose text failed its check. Null when the manager's call failed: then every held
   * name holds and nothing is bought.
   */
  answer: { decisions: readonly ManagerDecision[]; refused: readonly { symbol: string; action: string; reason: string }[] } | null;
  /** Why no buy may be proposed with the settings as they are, or null. Asked anew at each try. */
  whyNoBuys: () => Promise<string | null>;
  /** Asked when something about the account could not be read: true while the whole step will still be tried again later. */
  mayTryLater?: () => Promise<boolean>;
  /**
   * "dry" for an evening on the pretend account (run/dry-run.ts): the proposals carry that mode, which no order can have, and no call
   * of it is opened, so none is ever graded.
   */
  storedAs?: 'dry';
}
/** What publishing works with. It has no way to an order. */
export type PublishDesk = Pick<Desk, 'db' | 'tradingMode' | 'now' | 'splits' | 'filings'> & { broker: Pick<Desk['broker'], 'asset'> };

/** How often it starts over when the journal moves while it works. After that the step fails, and is tried again later. */
const TRIES = 5;
/** In the note of a run that was published although something about the account was not known. Such a run is not whole. */
export const UNREAD = 'the account could not be read whole';

/** An account that is not safe to trade has no mode, which was read and does not change by waiting. Publish makes no use of the other two. */
const NOT_ASKED = ['mode', 'clock', 'withoutStop'];

type Published = StepResult & { whole: boolean };

interface Proposal {
  id: string; symbol: string; side: 'buy' | 'sell'; weightBps: number | null; notionalCents: number | null; qty: string; orderType: string;
  limitPrice: string | null; stopPrice: string | null; maxCostCents: number | null; referencePrice: string; status: 'awaiting_approval' | 'blocked';
  passed: number; checks: RiskReview['checks']; prechecks: PrecheckReview['checks'];
  /** What the Owner has to know before approving, beside the checks. */
  reasons?: string[];
}

/**
 * Reads the account, decides, and writes only if nothing in the journal changed in between: a switch turned on, an order
 * that filled or a tap of the Owner's starts it over, as at approve and confirm.
 */
export async function publishStep(desk: PublishDesk, run: Run, input: PublishInput, read: () => Promise<GateState>): Promise<Published> {
  for (let i = 0; i < TRIES; i++) {
    const done = await published(desk.db, run);
    if (done) return done;
    const version = await journalVersion(desk.db); // read first: whatever is read after it is at least this new
    const state = await read();
    // The evening is published once. A broker away for a minute must not cost it its proposals.
    const unread = Object.entries(state).filter(([what, value]) => value === null && !NOT_ASKED.includes(what)).map(([what]) => what);
    if (unread.length && await input.mayTryLater?.()) throw new Error(`could not be read: ${unread.join(', ')}`);
    await publish(desk, run, input, state, unread.length > 0, await input.whyNoBuys(), version);
  }
  const done = await published(desk.db, run);
  if (done) return done;
  throw new Error('the journal kept changing while the run was being published');
}

/** What the run published, or that a newer run came first: this one is then too old to say anything. Null when it is still to do. */
async function published(db: D1Database, run: Run): Promise<Published | null> {
  const note = await db.prepare('SELECT note FROM publications WHERE id = ?').bind(run.runId).first<string>('note');
  if (note === null) {
    const newer = await db.prepare(NEWER).bind(run.accountId, run.londonDate).first();
    return newer ? { items: 0, dropped: 0, costMicroUsd: 0, note: 'a newer run is already published: nothing was', whole: true } : null;
  }
  const made = await db.prepare(`SELECT (SELECT COUNT(*) FROM calls WHERE run_id = ?1) AS calls, (SELECT COUNT(*) FROM rejected_actions WHERE run_id = ?1) AS refused`).bind(run.runId).first<{ calls: number; refused: number }>();
  return { items: made!.calls, dropped: made!.refused, costMicroUsd: 0, note, whole: !note.includes(UNREAD) };
}
const NEWER = 'SELECT 1 FROM publications WHERE account_id = ?1 AND london_date > ?2';

async function publish(desk: PublishDesk, run: Run, { answer, storedAs }: PublishInput, state: GateState, unread: boolean, noBuys: string | null, version: string): Promise<void> {
  const { db } = desk;
  // Without the positions nobody can say what is held, and a guess would be stored for good.
  if (!state.positions) throw new Error('the positions could not be read');
  const positions = new Map(state.positions.map(p => [p.symbol, p]));
  const held = await heldSymbols(db, run, state.positions, RULES.sizing.minOrderValueCents.crypto);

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
  for (const call of calls) if (call.action === 'sell' && !call.held && positions.get(call.symbol)?.qty) call.note = 'what is held is less than the smallest order: it cannot be sold';
  rejected.push(...refused, ...(answer?.decisions.filter(d => failed.has(d.symbol)) ?? []).map(d => ({ symbol: d.symbol, action: d.action, reason: 'more than one decision for this name' })));

  // The last opened call says what the last one said, because every change opens one. Those of the practice evenings never do.
  const last = new Map((await db.prepare('SELECT symbol, action FROM calls AS c WHERE account_id = ?1 AND rowid = (SELECT MAX(rowid) FROM calls WHERE account_id = ?1 AND symbol = c.symbol AND opened = 1)').bind(run.accountId).all<{ symbol: string; action: Action }>())
    .results.map(c => [c.symbol, c.action]));

  // A holding or an open order under a name Pentad cannot place may be one it is about to buy, written another way: a
  // second full position. No buys until it is gone.
  const strange = (await membersOf(db, run, [...new Set([...positionSymbols(state.positions), ...state.busySymbols ?? []])])).outside;
  const stop = noBuys !== null ? `Buying is off. ${noBuys}` : strange.length ? `Held or on order under a name Pentad does not know: ${strange.join(', ')}.` : null;

  // A price that only looks halved is no reason to sell: the Owner is told of the move beside the sale (DAT-013).
  const moves = await unexplainedMoves(db, calls.filter(c => c.forward && c.action === 'sell').map(c => c.symbol), run.usSession ?? run.londonDate, run.asOf);
  const proposals: Proposal[] = [];
  if (state.killSwitchOn === false) {
    for (const call of calls.filter(c => c.forward)) {
      const made = call.action === 'buy' && stop !== null ? { refused: stop } : await propose(desk, run, call, positions.get(call.symbol), state, await desk.broker.asset(call.symbol));
      if ('refused' in made) rejected.push({ symbol: call.symbol, action: call.action, reason: made.refused });
      else { const move = moves.get(call.symbol); proposals.push(move ? { ...made, reasons: [saleWarning(move)] } : made); }
    }
  }

  const count = (status: Proposal['status']): number => proposals.filter(p => p.status === status).length;
  const note = [
    `${count('awaiting_approval')} waiting for approval`, `${count('blocked')} blocked`, ...(answer || list.length === 0 ? [] : ['no answer from the manager']), ...(stop === null ? [] : [`no buys: ${stop}`]),
    ...(state.killSwitchOn === false ? [] : [state.killSwitchOn ? 'trading is stopped: no proposals' : 'the kill switch could not be read: no proposals']),
    ...(unread ? [UNREAD] : []),
  ].join('; ');

  const now = desk.now(), attempt = newId(now);
  const mine = 'EXISTS (SELECT 1 FROM publications WHERE id = ?1 AND attempt = ?2)';
  await db.batch([
    db.prepare(`INSERT INTO publications (id, account_id, london_date, attempt, note, created_at) SELECT ?3, ?1, ?2, ?4, ?5, ?6
      WHERE ${VERSION} = ?7 AND NOT EXISTS (SELECT 1 FROM publications WHERE id = ?3) AND NOT EXISTS (${NEWER})`).bind(run.accountId, run.londonDate, run.runId, attempt, note, now, version),
    // Proposals of earlier runs that nobody ended can no longer be approved (ENG-072). This run's own come after this.
    db.prepare(`INSERT INTO proposal_events (id, proposal_id, status, note, created_at) SELECT proposal_id || ':expired', proposal_id, 'expired', '${EXPIRED.newer_run}', ?4 FROM v_proposal_status
      WHERE account_id = ?3 AND status IN ('awaiting_approval', 'approved', 'failed_recheck') AND ${mine}`).bind(run.runId, attempt, run.accountId, now),
    db.prepare(`INSERT INTO rejected_actions (id, run_id, symbol, action, reason, created_at) SELECT ?1 || ':' || key, ?1, value ->> 'symbol', value ->> 'action', value ->> 'reason', ?4 FROM json_each(?3) WHERE ${mine}`).bind(run.runId, attempt, json(rejected), now),
    db.prepare(`INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, weight_bps, notional_cents, qty, order_type, limit_price, stop_price, max_cost_cents, reference_price, initial_status, mode, created_at)
      SELECT value ->> 'id', ?1, ?4, ?1 || ':' || (value ->> 'symbol'), value ->> 'symbol', value ->> 'side', value ->> 'weightBps', value ->> 'notionalCents', value ->> 'qty', value ->> 'orderType', value ->> 'limitPrice', value ->> 'stopPrice',
        value ->> 'maxCostCents', value ->> 'referencePrice', value ->> 'status', ?6, ?5 FROM json_each(?3) WHERE ${mine}`).bind(run.runId, attempt, json(proposals), run.accountId, now, storedAs ?? desk.tradingMode),
    // The limits, the portfolio and the pre-checks' outcome of the day, so that the decision can always be explained (RSK-010, RSK-040).
    db.prepare(`INSERT INTO risk_reviews (id, proposal_id, stage, passed, checks_json, limits_json, portfolio_json, created_at)
      SELECT (value ->> 'id') || ':proposed', value ->> 'id', 'proposed', value ->> 'passed', value -> 'checks', ?4, json_set(IIF(value -> 'reasons' IS NULL, ?5, json_set(?5, '$.reasons', json(value -> 'reasons'))), '$.prechecks_result', json(value -> 'prechecks')), ?6 FROM json_each(?3) WHERE ${mine}`).bind(run.runId, attempt, json(proposals), json(RULES.limits), json({ ...state, busySymbols: state.busySymbols && [...state.busySymbols], stopSymbols: state.stopSymbols && [...state.stopSymbols] }), now),
    db.prepare(`INSERT INTO calls (id, run_id, account_id, symbol, action, weight_bps, reason, cited, held, opened, note, created_at)
      SELECT ?1 || ':' || (value ->> 'symbol'), ?1, ?4, value ->> 'symbol', value ->> 'action', value ->> 'weightBps', value ->> 'reason', value -> 'cited', value ->> 'held', value ->> 'opened', value ->> 'note', ?5 FROM json_each(?3) WHERE ${mine}`)
      .bind(run.runId, attempt, json(calls.map(c => ({ ...c, weightBps: c.weightBps === null ? null : Number(c.weightBps), opened: storedAs !== 'dry' && opensCall(last.get(c.symbol) ?? null, c.action) }))), run.accountId, now),
  ]);
}

/** One forwarded call, sized, pre-checked and put to the gate. `refused` never becomes a proposal (RSK-010). */
async function propose(desk: PublishDesk, run: Run, call: ManagerCall, position: BrokerPosition | undefined, state: GateState, asset: BrokerAsset | null): Promise<Proposal | { refused: string }> {
  const assetClass = asset?.assetClass;
  if (!asset || !assetClass || assetClass === 'other') return { refused: 'Not known to the broker.' };
  // The true reason, where a check would only say that there is not enough cash or that an order is open.
  if (state.openOrders === null) return { refused: 'The open orders could not be read.' };
  if (call.action === 'buy' && state.cashCents === null) return { refused: 'The cash could not be read.' };
  const { symbol } = call;
  const coin = assetClass === 'crypto';
  // A step of zero is as good as none: that name is refused, and the others go on.
  const qtyStep = coin ? asset.qtyStep || null : RULES.sizing.shareQtyStep;
  const priceSteps: PriceSteps | null = !coin ? RULES.sizing.sharePriceSteps : asset.priceStep ? singleStep(asset.priceStep) : null;
  const price = await latestPrice(desk.db, run, symbol, assetClass);
  const id = `${run.runId}:${symbol}:proposal`;
  const heldQty = position?.qty ?? 0n;
  const type = orderTerms(call.action === 'buy' ? 'buy' : 'sell', assetClass).type;

  const common = {
    stage: 'propose', assetClass, inUniverse: true, tradable: state.canTrade === null ? null : asset.tradable && state.canTrade, fractionable: asset.fractionable, lastTradePrice: null, priceSteps, qtyStep, heldQty, paidPrice: heldQty > 0n ? await paidFor(desk.db, run.accountId, symbol) : null,
    minOrderValueCents: RULES.sizing.minOrderValueCents[assetClass], availableCashCents: state.cashCents === null || state.reservedCents === null ? null : state.cashCents - state.reservedCents, 
    // An old stop still open could sell what a buy brings in.
    hasOpenOrder: state.busySymbols && state.stopSymbols && (state.busySymbols.has(symbol) || (call.action === 'buy' && state.stopSymbols.has(symbol))),
    accountMode: accountFor(state, call.action === 'buy' ? 'buy' : 'sell'), tradingMode: desk.tradingMode,
  } as const satisfies Partial<PrecheckInput>;
  const gate = {
    proposalId: id, heldQty, portfolioValueCents: state.portfolioValueCents, previousCloseValueCents: state.previousCloseValueCents, netFlowsCents: state.netFlowsCents,
    buysStopped: state.buysStopped, approvedBuyIdsToday: state.approvedBuyIdsToday, killSwitchOn: state.killSwitchOn, priceSteps,
    brokerCanRestStop: true, // shares: a stop placed each session; coins: a stop-limit (docs/45-broker-spec.md section 2)
  } as const satisfies Partial<RiskInput>;
  const finish = (pre: PrecheckInput, risk: RiskInput, row: Omit<Proposal, 'id' | 'symbol' | 'orderType' | 'status' | 'passed' | 'checks' | 'prechecks'>): Proposal | { refused: string } => {
    const checked = precheck(pre, RULES.limitSanityBps);
    if (!checked.ok) return { refused: checked.reasons.join(' ') };
    const review = reviewRisk(risk, RULES.limits);
    return { id, symbol, orderType: type, ...row, status: review.ok ? 'awaiting_approval' : 'blocked', passed: review.passed, checks: review.checks, prechecks: checked.checks };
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
  // Approve and confirm would refuse it as well; the Owner need not be asked for nothing (docs/33-risk-gate.md section 2).
  const split = coin ? null : await splitSoon(desk.splits, symbol, run.usSession ?? run.londonDate, desk.now());
  if (split !== null) return { refused: split };
  const event = (coin ? null : eventStop(await orNull(desk.filings.of(symbol)), RULES.events, desk.now())) ?? (await newsStops(desk.db, [symbol], RULES, desk.now())).get(symbol) ?? (await newsNotRead(desk.db, run, [symbol])).get(symbol) ?? null;
  if (event !== null) return { refused: event };

  if (price === null || qtyStep === null || priceSteps === null) return { refused: price === null ? 'No fresh price.' : 'The size of an order could not be worked out.' };
  if (state.portfolioValueCents === null) return { refused: "The portfolio's value could not be worked out." };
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
