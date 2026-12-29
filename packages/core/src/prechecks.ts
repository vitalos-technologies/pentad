// Checks on a proposed action before a proposal exists (docs/33-risk-gate.md section 2, RSK-010). Pure. Every check is
// returned, passed or not, so the outcome can be stored. A missing or invalid input fails its check and never throws.
import { ONE } from './decimal.ts';
import type { AssetClass } from './indicators.ts';
import { costCents, isLeftover, isOnPriceStep, sellQty, type PriceSteps, type Side } from './sizing.ts';

/** Anything the caller could not find out is null, never a guess. */
export interface PrecheckInput {
  /** 'propose' when the run proposes it, 'send' when the order is about to go to the broker. */
  stage: 'propose' | 'send';
  side: Side;
  assetClass: AssetClass;
  /** True for a member of today's universe, and for a held name that has left it (ENG-005). */
  inUniverse: boolean | null;
  tradable: boolean | null;
  fractionable: boolean | null;
  /** The name's price is not stale (ENG-023). */
  priceFresh: boolean | null;
  /** A buy's limit price: every buy must have one (ADR-015). Null for a sell, which is a market order. */
  limitPrice: bigint | null;
  /** The last trade. Read only at 'send'. */
  lastTradePrice: bigint | null;
  priceSteps: PriceSteps | null;
  qty: bigint | null;
  qtyStep: bigint | null;
  /** Quantity held in this name now; zero when none. */
  heldQty: bigint | null;
  /** What Pentad's last buy of this name paid on average. Null when it made none. Read only for a coin's leftover. */
  paidPrice: bigint | null;
  /** A buy's maximum cost as shown to the Owner, in cents. It must be exactly what the quantity and limit price give. */
  maxCostCents: bigint | null;
  /** A sell's quantity at the last price, in cents. Not read for a buy. */
  sellValueCents: bigint | null;
  minOrderValueCents: bigint | null;
  /** Cash less what other open and approved buys have reserved, in cents. */
  availableCashCents: bigint | null;
  /** An open order for this name other than its resting protective stop. */
  hasOpenOrder: boolean | null;
  /** The kind of account the broker says this is. */
  accountMode: 'paper' | 'live' | null;
  tradingMode: 'paper' | 'live' | null;
}

export type PrecheckKey =
  | 'universe' | 'tradable' | 'fractionable' | 'fresh_price' | 'limit_near_last' | 'maximum_cost' | 'cash' | 'open_order' | 'holding'
  | 'quantity_step' | 'price_step' | 'minimum_value' | 'account';
export interface PrecheckResult { key: PrecheckKey; ok: boolean; reason?: string }
export interface PrecheckReview { ok: boolean; checks: PrecheckResult[]; /** The failed checks' reasons, for `rejected_actions`. */ reasons: string[] }

const isPositive = (v: unknown): v is bigint => typeof v === 'bigint' && v > 0n;
const abs = (v: bigint): bigint => (v < 0n ? -v : v);

/** `limitSanityBps` is LIMIT_SANITY_PCT in basis points (`tradingRules`). */
export function precheck(i: PrecheckInput, limitSanityBps: bigint): PrecheckReview {
  const sell = i.side === 'sell'; // anything else is held to a buy's rules
  const checks: PrecheckResult[] = [];
  const add = (key: PrecheckKey, ok: boolean, reason: string): void => {
    checks.push(ok ? { key, ok } : { key, ok, reason });
  };

  add('universe', i.inUniverse === true, "Not in today's universe.");
  add('tradable', i.tradable === true, 'Not tradable at the broker.');
  const wholeShares = isPositive(i.qty) && i.qty % ONE === 0n;
  add('fractionable', i.assetClass === 'crypto' || wholeShares || i.fractionable === true, 'The broker does not trade fractions of this name.');
  add('fresh_price', i.priceFresh === true, 'No fresh price.');

  // Every buy has a limit price. A sell is a market order and has none; one that carries a price is not what it says.
  const { limitPrice: limit, lastTradePrice: last, priceSteps: steps } = i;
  const near = isPositive(limit) && isPositive(last) && isPositive(limitSanityBps) && abs(limit - last) * 10_000n <= limitSanityBps * last;
  add('limit_near_last', sell || i.stage === 'propose' || near, 'The limit price is missing or too far from the last trade.');
  const stepsOk = steps !== null && typeof steps === 'object' && isPositive(steps.high) && isPositive(steps.low) && typeof steps.threshold === 'bigint';
  add('price_step', sell ? limit === null : isPositive(limit) && stepsOk && isOnPriceStep(limit, steps), sell ? 'A sell is a market order and has no limit price.' : 'The limit price is missing or not on the price step.');

  // Worked out here, never taken from the caller, so a wrong stated cost cannot slip an order past the cash check.
  const cost = isPositive(i.qty) && isPositive(limit) ? costCents(i.qty, limit) : null;
  add('maximum_cost', sell || (cost !== null && i.maxCostCents === cost), 'The maximum cost shown is not what the quantity and price give.');
  add('cash', sell || (cost !== null && typeof i.availableCashCents === 'bigint' && cost <= i.availableCashCents), 'Not enough cash for the maximum cost.');
  add('open_order', i.hasOpenOrder === false, 'An order for this name is already open.');
  if (sell) {
    // The whole position (ENG-054): a share exactly, so it need not be on the step; a coin down to its own step.
    const whole = !isPositive(i.heldQty) ? null : i.assetClass !== 'crypto' ? i.heldQty : isPositive(i.qtyStep) ? sellQty(i.heldQty, 'crypto', i.qtyStep) : null;
    add('holding', whole !== null && i.qty === whole, 'A sell must be for the whole position held.');
    add('quantity_step', isPositive(i.qty), 'The quantity is not above zero.');
  } else {
    // Small at the price it was bought for as well: that figure is in the journal, and no wrong price of today changes it.
    const least = isPositive(i.minOrderValueCents) ? i.minOrderValueCents : null;
    const leftover = isPositive(i.heldQty) && [limit, i.paidPrice].every(p => isLeftover(i.heldQty!, i.assetClass, isPositive(p) ? p : null, least));
    add('holding', i.heldQty === 0n || leftover, 'This name is already held.');
    add('quantity_step', isPositive(i.qty) && isPositive(i.qtyStep) && i.qty % i.qtyStep === 0n, 'The quantity is zero or not on its step.');
  }
  const value = sell ? i.sellValueCents : cost;
  add('minimum_value', isPositive(value) && isPositive(i.minOrderValueCents) && value >= i.minOrderValueCents, "Below the broker's minimum order value.");
  add('account', (i.tradingMode === 'paper' || i.tradingMode === 'live') && i.accountMode === i.tradingMode, 'The account is not the kind the trading mode says.');

  const reasons = checks.flatMap(c => (c.reason ? [c.reason] : []));
  return { ok: reasons.length === 0, checks, reasons };
}
