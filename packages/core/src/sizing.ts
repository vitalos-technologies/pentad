// Sizing and prices for a buy (docs/30-engine-spec.md section 7). Integer arithmetic only:
// money in cents, prices in micro-dollars (1e-6), quantities in micro-units (1e-6 of a share or coin).
// These are worked examples for the build: the tests reproduce every figure in the Owner's mockup.

const CENT_IN_MICROS = 10_000n;
const UNIT = 1_000_000n;

export interface PriceSteps {
  /** Price step in micro-dollars at or above `thresholdMicros`. Default $0.10. */
  highStepMicros: bigint;
  /** Price step in micro-dollars below `thresholdMicros`. Default $0.01. */
  lowStepMicros: bigint;
  /** Default $100. */
  thresholdMicros: bigint;
}

export const DEFAULT_STEPS: PriceSteps = { highStepMicros: 100_000n, lowStepMicros: 10_000n, thresholdMicros: 100_000_000n };

/** Round a price to its step, half up. */
export function roundPrice(priceMicros: bigint, steps: PriceSteps = DEFAULT_STEPS): bigint {
  const step = priceMicros >= steps.thresholdMicros ? steps.highStepMicros : steps.lowStepMicros;
  return ((priceMicros + step / 2n) / step) * step;
}

export interface BuyInput {
  portfolioValueCents: bigint;
  /** Target weight in basis points of portfolio value (4% = 400). */
  weightBps: bigint;
  lastPriceMicros: bigint;
  /** Limit price above the last close, in basis points (default 35). */
  limitBufferBps: bigint;
  /** Stop distance below the reference price, in basis points (8% = 800). */
  stopLossBps: bigint;
  /** Quantity step in micro-units (0.001 share = 1000). */
  qtyStepMicros: bigint;
  steps?: PriceSteps;
}

export interface BuyPlan {
  notionalCents: bigint;
  limitPriceMicros: bigint;
  qtyMicros: bigint;
  maxCostCents: bigint;
  stopPriceMicros: bigint;
}

export function planBuy(i: BuyInput): BuyPlan {
  const steps = i.steps ?? DEFAULT_STEPS;
  const notionalCents = (i.portfolioValueCents * i.weightBps) / 10_000n; // rounded down to the cent
  const limitPriceMicros = roundPrice((i.lastPriceMicros * (10_000n + i.limitBufferBps)) / 10_000n, steps);
  const rawQty = (notionalCents * CENT_IN_MICROS * UNIT) / limitPriceMicros;
  const qtyMicros = (rawQty / i.qtyStepMicros) * i.qtyStepMicros; // rounded down to the step
  const maxCostCents = ((qtyMicros * limitPriceMicros) / UNIT + CENT_IN_MICROS / 2n) / CENT_IN_MICROS;
  return { notionalCents, limitPriceMicros, qtyMicros, maxCostCents, stopPriceMicros: stopPrice(i.lastPriceMicros, i.stopLossBps, steps) };
}

/** Stop price a given distance below a reference price (the last close before a fill, the average fill price after). */
export function stopPrice(referenceMicros: bigint, stopLossBps: bigint, steps: PriceSteps = DEFAULT_STEPS): bigint {
  return roundPrice((referenceMicros * (10_000n - stopLossBps)) / 10_000n, steps);
}
