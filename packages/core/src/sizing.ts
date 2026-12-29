// Sizing, prices and order terms (docs/30-engine-spec.md section 7). Integer arithmetic only: money in cents, prices and
// quantities in units of 1e-9 (src/decimal.ts), percentages in basis points.
import { ONE } from './decimal.ts';
import type { AssetClass } from './indicators.ts';

export const CENT = ONE / 100n;
export type Side = 'buy' | 'sell';

export interface PriceSteps {
  /** Price step at or above `threshold`. */
  high: bigint;
  /** Price step below `threshold`. */
  low: bigint;
  threshold: bigint;
}

/** PRICE_STEP in config/trading.json, for shares: $0.10 at $100 or more, $0.01 below. */
export const SHARE_PRICE_STEPS: PriceSteps = { high: ONE / 10n, low: CENT, threshold: 100n * ONE };

/** A coin has one step at every price: the asset's own price increment. */
export const singleStep = (step: bigint): PriceSteps => ({ high: step, low: step, threshold: 0n });

const stepAt = (price: bigint, steps: PriceSteps): bigint => {
  const step = price >= steps.threshold ? steps.high : steps.low;
  if (step <= 0n) throw new RangeError('a price step must be above zero');
  return step;
};

/**
 * Round a price to its step, half up. A price under half a step becomes zero: the risk gate blocks that. An exact
 * product is passed as `price` over `per`, so that it is rounded once and never cut first.
 */
export function roundPrice(price: bigint, steps: PriceSteps, per = 1n): bigint {
  const step = stepAt(price / per, steps);
  return ((2n * price + step * per) / (2n * step * per)) * step;
}

export const isOnPriceStep = (price: bigint, steps: PriceSteps): boolean => price > 0n && price % stepAt(price, steps) === 0n;

/** Stop price a given distance below a reference price (the reference before a fill, the average fill price after). */
export function stopPrice(reference: bigint, stopLossBps: bigint, steps: PriceSteps): bigint {
  return roundPrice(reference * (10_000n - stopLossBps), steps, 10_000n);
}

/** What a quantity costs at a price, in cents, rounded up so that it is never understated. */
export const costCents = (qty: bigint, price: bigint): bigint => (qty * price + ONE * CENT - 1n) / (ONE * CENT);

export interface BuyInput {
  portfolioValueCents: bigint;
  /** Target weight in basis points of portfolio value (4% = 400). */
  weightBps: bigint;
  /** The last close for shares; a fresh price for coins, whose last close can be most of a day old. */
  referencePrice: bigint;
  /** Limit price above the reference, in basis points: LIMIT_BUFFER_BPS for shares, COIN_LIMIT_BUFFER_BPS for coins. */
  limitBufferBps: bigint;
  /** Stop distance below the reference, in basis points (8% = 800). */
  stopLossBps: bigint;
  /** 0.001 for shares; the asset's own increment for coins. */
  qtyStep: bigint;
  /** `SHARE_PRICE_STEPS` for shares, `singleStep(increment)` for coins. */
  priceSteps: PriceSteps;
}

export interface BuyPlan {
  notionalCents: bigint;
  /** Every buy is a limit order, so it can never cost more than `maxCostCents`. */
  limitPrice: bigint;
  /** Zero when the notional does not buy one step: the pre-checks reject that. */
  qty: bigint;
  maxCostCents: bigint;
  stopPrice: bigint;
}

export function planBuy(i: BuyInput): BuyPlan {
  if (i.portfolioValueCents <= 0n || i.weightBps <= 0n || i.referencePrice <= 0n || i.qtyStep <= 0n) {
    throw new RangeError('portfolio value, weight, reference price and quantity step must be above zero');
  }
  if (i.limitBufferBps < 0n || i.stopLossBps <= 0n || i.stopLossBps >= 10_000n) throw new RangeError('buffer or stop distance out of range');
  const notionalCents = (i.portfolioValueCents * i.weightBps) / 10_000n; // rounded down to the cent
  const limitPrice = roundPrice(i.referencePrice * (10_000n + i.limitBufferBps), i.priceSteps, 10_000n);
  if (limitPrice === 0n) throw new RangeError('the price step is too large for this price');
  const rawQty = (notionalCents * CENT * ONE) / limitPrice;
  const qty = (rawQty / i.qtyStep) * i.qtyStep; // rounded down to the step
  return { notionalCents, limitPrice, qty, maxCostCents: costCents(qty, limitPrice), stopPrice: stopPrice(i.referencePrice, i.stopLossBps, i.priceSteps) };
}

/**
 * What a sale of a holding must be: all of it for a share, and for a coin all of it down to the coin's own step, because a
 * fee taken in the coin can leave a quantity the broker will not take (docs/33-risk-gate.md section 2).
 */
export const sellQty = (heldQty: bigint, assetClass: AssetClass, qtyStep: bigint): bigint =>
  assetClass === 'crypto' ? (heldQty / qtyStep) * qtyStep : heldQty;

/** No leftover is worth more, whatever smallest order it is compared with: a wrong one must not hide a real holding. */
const LEFTOVER_MAX_CENTS = 1_000n;

/**
 * Whether what is held of a coin is only a crumb that no sale can take: worth less than the broker's smallest order. The
 * value is worked out here, from the quantity and a fresh price. Without a price or a smallest order it is a holding, and
 * so is any bit of a share, which can always be sold.
 */
export const isLeftover = (heldQty: bigint, assetClass: AssetClass, freshPrice: bigint | null, minOrderValueCents: bigint | null): boolean =>
  assetClass === 'crypto' && heldQty > 0n && freshPrice !== null && freshPrice > 0n && minOrderValueCents !== null && minOrderValueCents <= LEFTOVER_MAX_CENTS
  && costCents(heldQty, freshPrice) < minOrderValueCents;

export interface OrderTerms { type: 'limit' | 'market'; timeInForce: 'day' | 'gtc' }

/** ENG-061, ADR-015: buys are limit orders and sells are market orders; for the day for shares, until cancelled for coins. */
export const orderTerms = (side: Side, assetClass: AssetClass): OrderTerms => ({
  type: side === 'buy' ? 'limit' : 'market',
  timeInForce: assetClass === 'us_equity' ? 'day' : 'gtc',
});
