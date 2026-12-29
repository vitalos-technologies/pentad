// Checks on a proposed action before a proposal exists (docs/33-risk-gate.md section 2, RSK-010). Pure. Every check is
// returned, passed or not, so the outcome can be stored. A missing or invalid input fails its check and never throws.
import { ONE } from './decimal.ts';
import type { AssetClass } from './indicators.ts';
import { isOnPriceStep, type PriceSteps, type Side } from './sizing.ts';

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
  /** The order's limit price, or null for a market order. A share buy must have one. */
  limitPrice: bigint | null;
  /** The last trade. Read only at 'send'. */
  lastTradePrice: bigint | null;
  priceSteps: PriceSteps | null;
  qty: bigint | null;
  qtyStep: bigint | null;
  /** Quantity held in this name now; zero when none. */
  heldQty: bigint | null;
  /** A buy's maximum cost; a sell's quantity at the last price. In cents. */
  orderValueCents: bigint | null;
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
  | 'universe' | 'tradable' | 'fractionable' | 'fresh_price' | 'limit_near_last' | 'cash' | 'open_order' | 'holding'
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

  // Only a share buy needs a limit price; where there is one it is checked, whatever the order.
  const needsLimit = !sell && i.assetClass !== 'crypto';
  const market = i.limitPrice === null && !needsLimit;
  const { limitPrice: limit, lastTradePrice: last, priceSteps: steps } = i;
  const near = isPositive(limit) && isPositive(last) && isPositive(limitSanityBps) && abs(limit - last) * 10_000n <= limitSanityBps * last;
  add('limit_near_last', market || i.stage === 'propose' || near, 'The limit price is too far from the last trade.');
  const stepsOk = steps !== null && typeof steps === 'object' && isPositive(steps.high) && isPositive(steps.low) && typeof steps.threshold === 'bigint';
  add('price_step', market || (isPositive(limit) && stepsOk && isOnPriceStep(limit, steps)), 'The limit price is missing or not on the price step.');

  add('cash', sell || (isPositive(i.orderValueCents) && typeof i.availableCashCents === 'bigint' && i.orderValueCents <= i.availableCashCents), 'Not enough cash for the maximum cost.');
  add('open_order', i.hasOpenOrder === false, 'An order for this name is already open.');
  // A sell is the whole position, exactly (ENG-054), so its quantity need not be on the step.
  if (sell) {
    add('holding', isPositive(i.heldQty) && i.qty === i.heldQty, 'A sell must be for the whole position held.');
    add('quantity_step', isPositive(i.qty), 'The quantity is not above zero.');
  } else {
    add('holding', i.heldQty === 0n, 'This name is already held.');
    add('quantity_step', isPositive(i.qty) && isPositive(i.qtyStep) && i.qty % i.qtyStep === 0n, 'The quantity is zero or not on its step.');
  }
  add('minimum_value', isPositive(i.orderValueCents) && isPositive(i.minOrderValueCents) && i.orderValueCents >= i.minOrderValueCents, "Below the broker's minimum order value.");
  add('account', (i.tradingMode === 'paper' || i.tradingMode === 'live') && i.accountMode === i.tradingMode, 'The account is not the kind the trading mode says.');

  const reasons = checks.flatMap(c => (c.reason ? [c.reason] : []));
  return { ok: reasons.length === 0, checks, reasons };
}
