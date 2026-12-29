// config/trading.json, handed in as parsed JSON, to the exact integers the rules use. A missing or out-of-range value is
// an error: no limit ever falls back to a default.
import { ONE, parseDecimal } from './decimal.ts';
import type { AssetClass } from './indicators.ts';
import type { RiskLimits } from './risk.ts';
import type { PriceSteps } from './sizing.ts';

/** A percentage from the config to basis points: 8 is 800n, 0.5 is 50n. */
export function percentToBps(percent: unknown): bigint {
  if (typeof percent !== 'number' || !Number.isFinite(percent)) throw new RangeError(`not a percentage: ${JSON.stringify(percent)}`);
  const units = parseDecimal(String(percent)) * 100n;
  if (units <= 0n || units > 10_000n * ONE || units % ONE !== 0n) throw new RangeError(`percentage out of range: ${percent}`);
  return units / ONE;
}

const units = (value: unknown, name: string): bigint => {
  const parsed = typeof value === 'number' ? parseDecimal(String(value)) : 0n;
  if (parsed <= 0n) throw new RangeError(`${name} must be a number above zero`);
  return parsed;
};

export interface SizingRules {
  defaultWeightBps: bigint;
  minWeightBps: bigint;
  maxWeightBps: bigint;
  /** LIMIT_BUFFER_BPS and COIN_LIMIT_BUFFER_BPS. */
  limitBufferBps: Record<AssetClass, bigint>;
  sharePriceSteps: PriceSteps;
  shareQtyStep: bigint;
}

export interface TradingRules { limits: RiskLimits; limitSanityBps: bigint; sizing: SizingRules }

export function tradingRules(config: any): TradingRules {
  const risk = config?.risk ?? {};
  const sizing = config?.sizing ?? {};
  const maxNew = risk.MAX_NEW_TRADES_PER_DAY;
  if (!Number.isInteger(maxNew) || maxNew < 0) throw new RangeError('MAX_NEW_TRADES_PER_DAY must be a whole number');
  const bufferBps = (key: 'LIMIT_BUFFER_BPS' | 'COIN_LIMIT_BUFFER_BPS'): bigint => {
    const value = sizing[key];
    if (!Number.isInteger(value) || value < 0) throw new RangeError(`${key} must be a whole number`);
    return BigInt(value);
  };
  return {
    limits: {
      maxPositionBps: percentToBps(risk.MAX_POSITION_PCT),
      stopLossBps: percentToBps(risk.STOP_LOSS_PCT),
      maxNewTradesPerDay: maxNew,
      dailyLossLimitBps: percentToBps(risk.DAILY_LOSS_LIMIT_PCT),
    },
    limitSanityBps: percentToBps(risk.LIMIT_SANITY_PCT),
    sizing: {
      defaultWeightBps: percentToBps(sizing.DEFAULT_POSITION_PCT),
      minWeightBps: percentToBps(sizing.MIN_POSITION_PCT),
      maxWeightBps: percentToBps(sizing.MAX_PROPOSED_POSITION_PCT),
      limitBufferBps: { us_equity: bufferBps('LIMIT_BUFFER_BPS'), crypto: bufferBps('COIN_LIMIT_BUFFER_BPS') },
      sharePriceSteps: {
        high: units(sizing.PRICE_STEP?.at_or_above, 'PRICE_STEP.at_or_above'),
        low: units(sizing.PRICE_STEP?.below, 'PRICE_STEP.below'),
        threshold: units(sizing.PRICE_STEP?.threshold_usd, 'PRICE_STEP.threshold_usd'),
      },
      shareQtyStep: units(sizing.QTY_STEP_SHARES, 'QTY_STEP_SHARES'),
    },
  };
}
