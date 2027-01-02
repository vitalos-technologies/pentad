// One proposal against the state of its account (RSK-003): the inputs of the risk gate and the pre-checks. The order's terms
// always come from the stored proposal.
import { splitSoon } from './splits.ts';
import { ONE } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import { eventStop } from '@pentad/core/events';
import { precheck, type PrecheckInput, type PrecheckReview } from '@pentad/core/prechecks';
import { reviewRisk, type RiskInput, type RiskReview } from '@pentad/core/risk';
import { CENT, singleStep } from '@pentad/core/sizing';
import type { BrokerClock } from './broker.ts';
import { newsStops } from '../pipeline/newsbrake.ts';
import { paidFor, type Proposal } from './ledger.ts';
import { FRESH_MS, MIN_ORDER_CENTS, accountFor, leastOfCoin, orNull, readGateState, type Desk } from './state.ts';

export interface Checked {
  risk: RiskReview;
  prechecks: PrecheckReview;
  /** Why not, beside the five risk checks: the pre-checks that failed, and a holding without a working stop. */
  reasons: string[];
  ok: boolean;
  availableCashCents: bigint | null;
  clock: BrokerClock | null;
  /** What the checks were given, for the journal. */
  inputs: { risk: RiskInput; prechecks: PrecheckInput };
}

export async function check(desk: Desk, p: Proposal): Promise<Checked> {
  const { rules } = desk;
  const [state, paid, known, quotes] = await Promise.all([readGateState(desk, p.accountId, p.id), orNull(paidFor(desk.db, p.accountId, p.symbol)), orNull(desk.broker.asset(p.symbol)), orNull(desk.prices.latest([p.symbol]))]);
  const { clock, positions } = state, last = quotes?.get(p.symbol) ?? null;
  const asset = known?.assetClass === p.assetClass ? known : null;
  const held = positions && (positions.find(x => x.symbol === p.symbol) ?? { qty: 0n });
  const coin = p.assetClass === 'crypto';
  const priceSteps = coin ? (asset?.priceStep ? singleStep(asset.priceStep) : null) : rules.sizing.sharePriceSteps;
  const availableCashCents = state.cashCents !== null && state.reservedCents !== null ? state.cashCents - state.reservedCents : null;

  const priceFor = p.side === 'buy' ? p.limitPrice : (last?.price ?? null);
  const terms = { side: p.side, qty: p.qty, limitPrice: p.limitPrice, priceSteps };
  const risk: RiskInput = {
    ...terms, proposalId: p.id, referencePrice: p.referencePrice, stopPrice: p.stopPrice,
    heldQty: held && held.qty, portfolioValueCents: state.portfolioValueCents, previousCloseValueCents: state.previousCloseValueCents, netFlowsCents: state.netFlowsCents, buysStopped: state.buysStopped,
    brokerCanRestStop: asset && asset.tradable, // Alpaca rests a stop for every share, whole or in part, and a stop-limit for every coin (docs/40-data-spec.md section 9)
    approvedBuyIdsToday: state.approvedBuyIdsToday, killSwitchOn: state.killSwitchOn,
  };
  const prechecks: PrecheckInput = {
    ...terms, stage: 'send', assetClass: p.assetClass ?? 'us_equity', // never in a universe: the universe check blocks it
    inUniverse: p.assetClass === null ? null : p.inUniverseNow || (held ? held.qty > 0n : null),
    tradable: asset && state.canTrade !== null ? asset.tradable && state.canTrade : null, fractionable: asset && asset.fractionable,
    priceFresh: isFresh(p, last?.at ?? null, clock, desk.now()), lastTradePrice: last?.price ?? null,
    qtyStep: coin ? (asset?.qtyStep ?? null) : rules.sizing.shareQtyStep, heldQty: held && held.qty, paidPrice: paid, maxCostCents: p.maxCostCents,
    sellValueCents: p.side === 'sell' && last ? (p.qty * last.price) / (ONE * CENT) : null,
    minOrderValueCents: coin ? leastOfCoin(asset, priceFor) : MIN_ORDER_CENTS.us_equity,
    availableCashCents, hasOpenOrder: state.busySymbols && state.stopSymbols && (state.busySymbols.has(p.symbol) || (p.side === 'buy' && state.stopSymbols.has(p.symbol))), accountMode: accountFor(state, p.side), tradingMode: desk.tradingMode,
  };
  const riskReview = reviewRisk(risk, rules.limits), precheckReview = precheck(prechecks, rules.limitSanityBps);
  const bare = p.side === 'sell' ? [] : state.withoutStop === null ? ['Whether every holding has a stop-loss could not be read.'] : state.withoutStop.map(symbol => `${symbol} has no working stop-loss, so buying waits.`);
  const open = p.side === 'sell' || state.unanswered === 0 ? [] : ['Something was done in the account outside Pentad. Say whether it was you; buying waits.'];
  const strange = p.side === 'sell' ? [] : state.strangers === null ? ['Whether everything held is a name Pentad knows could not be read.'] : state.strangers.map(symbol => `${symbol} is held or on order and Pentad does not know it, so buying waits.`);
  const split = p.side === 'sell' || p.assetClass !== 'us_equity' ? null : await splitSoon(desk.splits, p.symbol, p.sessionDate ?? p.createdAt.slice(0, 10), desk.now());
  // The company may have told the SEC something since the evening. A list that cannot be read now counts as old as it is.
  const event = p.side === 'sell' || p.assetClass !== 'us_equity' ? null : eventStop(await orNull(desk.filings.of(p.symbol)), rules.events, desk.now());
  // Headlines are read in the evening run and not again here, so this catches one stored since the proposal was made (ADR-023). Without one there is nothing to wait for.
  const news = p.side === 'sell' ? undefined : (await newsStops(desk.db, [p.symbol], rules, desk.now())).get(p.symbol);
  const mode = p.mode === desk.tradingMode ? [] : [p.mode === null ? 'This proposal is from an older version. Skip it; the next run makes a new one.' : 'This proposal was not made for the account in use.'];
  const reasons = [...precheckReview.reasons, ...mode, ...bare, ...open, ...strange, ...(split === null ? [] : [split]), ...(event === null ? [] : [event]), ...(news === undefined ? [] : [news])];
  return { risk: riskReview, prechecks: precheckReview, reasons, ok: riskReview.ok && reasons.length === 0, availableCashCents, clock, inputs: { risk, prechecks } };
}

/** While a name trades, its last trade is recent. While the US market is closed, it is from the session the proposal was made from, or later. */
export function isFresh(p: Pick<Proposal, 'assetClass' | 'sessionDate'>, tradedAt: string | null, clock: BrokerClock | null, now: string): boolean | null {
  if (tradedAt === null || p.assetClass === null || utcMillis(tradedAt) > utcMillis(now)) return null; // a trade that has not happened yet is no trade
  if (p.assetClass === 'us_equity') {
    if (!clock) return null;
    if (!clock.isOpen) return p.sessionDate === null ? null : tradedAt.slice(0, 10) >= p.sessionDate;
  }
  return utcMillis(now) - utcMillis(tradedAt) <= FRESH_MS;
}
