// config/trading.json, handed in as parsed JSON, to the exact integers the rules use. A missing or out-of-range value is
// an error: no limit ever falls back to a default.
import type { CandidateRules } from './candidates.ts';
import { ONE, parseDecimal } from './decimal.ts';
import type { EventRules } from './events.ts';
import { NEWS_TOPICS, type NewsStopRules } from './newsstop.ts';
import type { AssetClass } from './indicators.ts';
import type { RiskLimits } from './risk.ts';
import type { SignalRules } from './signals.ts';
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
  /** MIN_ORDER_VALUE_USD, in cents. */
  minOrderValueCents: Record<AssetClass, bigint>;
}

/** CHASE_GUARD_PCT and CHASE_GUARD_SESSIONS. */
export interface ChaseGuardRules { limitBps: Record<AssetClass, bigint>; sessions: number }

/** GRADE_BAND_PCT and GRADE_HORIZON_DAYS. */
export interface GradingRules { bandBps: Record<AssetClass, bigint>; horizonSessions: number }

export interface TradingRules {
  limits: RiskLimits;
  limitSanityBps: bigint;
  /** SPLIT_PRICE_WIDTH_PCT: how near a price must lie to a listed split's price, or to the old one, to tell them apart (RSK-033). */
  splitPriceWidthBps: bigint;
  sizing: SizingRules;
  signals: SignalRules;
  candidates: CandidateRules;
  chaseGuard: ChaseGuardRules;
  /** NO_BUY_DAYS_AFTER_8K and FILINGS_READ_WITHIN_DAYS (ADR-024). */
  events: EventRules;
  /** NO_BUY_DAYS_AFTER_NEWS (ADR-023). */
  newsStop: NewsStopRules;
  grading: GradingRules;
  /** COST_MODEL_BPS: what a trade is charged a side, because paper fills cost nothing (EVL-004). */
  costBps: Record<AssetClass, bigint>;
}

const whole = (value: unknown, name: string, min = 0): number => {
  if (!Number.isInteger(value) || (value as number) < min) throw new RangeError(`${name} must be a whole number from ${min}`);
  return value as number;
};

/** Parsed JSON: any part may be missing or of the wrong kind, and every value is checked before it is used. */
type Unchecked = Partial<Record<string, unknown>>;
const part = (of: unknown, key: string): Unchecked => ((of as Unchecked | null | undefined)?.[key] ?? {});

export function tradingRules(config: unknown): TradingRules {
  // Every order needs the Owner's tap (ADR-012). There is no other mode, so any other word stops the run.
  if (part(config, 'approval').APPROVAL_MODE !== 'manual') throw new RangeError('APPROVAL_MODE must be "manual"');
  const risk = part(config, 'risk');
  const sizing = part(config, 'sizing');
  const signals = part(config, 'signals');
  const grading = part(config, 'grading');
  const priceStep = part(sizing, 'PRICE_STEP');
  const minOrder = part(sizing, 'MIN_ORDER_VALUE_USD');
  const chaseGuard = part(signals, 'CHASE_GUARD_PCT');
  const gradeBand = part(grading, 'GRADE_BAND_PCT');
  const costModel = part(grading, 'COST_MODEL_BPS');
  const filings = part(config, 'filings'), eventDays = Object.entries(part(filings, 'NO_BUY_DAYS_AFTER_8K'));
  if (!eventDays.length || eventDays.some(([item]) => !/^\d\.\d\d$/.test(item))) throw new RangeError('NO_BUY_DAYS_AFTER_8K must name item numbers of Form 8-K');
  const newsDays = part(part(config, 'news'), 'NO_BUY_DAYS_AFTER_NEWS');
  if (Object.keys(newsDays).sort().join() !== [...NEWS_TOPICS].sort().join()) throw new RangeError(`NO_BUY_DAYS_AFTER_NEWS must name each of ${NEWS_TOPICS.join(', ')}, and nothing else`);
  return {
    limits: {
      maxPositionBps: percentToBps(risk.MAX_POSITION_PCT),
      stopLossBps: percentToBps(risk.STOP_LOSS_PCT),
      maxNewTradesPerDay: whole(risk.MAX_NEW_TRADES_PER_DAY, 'MAX_NEW_TRADES_PER_DAY'),
      dailyLossLimitBps: percentToBps(risk.DAILY_LOSS_LIMIT_PCT),
    },
    limitSanityBps: percentToBps(risk.LIMIT_SANITY_PCT),
    splitPriceWidthBps: percentToBps(part(config, 'splits').SPLIT_PRICE_WIDTH_PCT),
    sizing: {
      defaultWeightBps: percentToBps(sizing.DEFAULT_POSITION_PCT),
      minWeightBps: percentToBps(sizing.MIN_POSITION_PCT),
      maxWeightBps: percentToBps(sizing.MAX_PROPOSED_POSITION_PCT),
      limitBufferBps: {
        us_equity: BigInt(whole(sizing.LIMIT_BUFFER_BPS, 'LIMIT_BUFFER_BPS')),
        crypto: BigInt(whole(sizing.COIN_LIMIT_BUFFER_BPS, 'COIN_LIMIT_BUFFER_BPS')),
      },
      sharePriceSteps: {
        high: units(priceStep.at_or_above, 'PRICE_STEP.at_or_above'),
        low: units(priceStep.below, 'PRICE_STEP.below'),
        threshold: units(priceStep.threshold_usd, 'PRICE_STEP.threshold_usd'),
      },
      shareQtyStep: units(sizing.QTY_STEP_SHARES, 'QTY_STEP_SHARES'),
      minOrderValueCents: {
        us_equity: units(minOrder.us_equity, 'MIN_ORDER_VALUE_USD.us_equity') / 10_000_000n,
        crypto: units(minOrder.crypto, 'MIN_ORDER_VALUE_USD.crypto') / 10_000_000n,
      },
    },
    signals: {
      scorePlusMin: whole(signals.FUNDAMENTALS_PLUS_MIN, 'FUNDAMENTALS_PLUS_MIN'),
      scoreMinusMax: whole(signals.FUNDAMENTALS_MINUS_MAX, 'FUNDAMENTALS_MINUS_MAX'),
      bullishPlusMinPct: whole(signals.SENTIMENT_PLUS_MIN_PCT, 'SENTIMENT_PLUS_MIN_PCT'),
      bullishMinusMaxPct: whole(signals.SENTIMENT_MINUS_MAX_PCT, 'SENTIMENT_MINUS_MAX_PCT'),
      minLabelled: whole(signals.SENTIMENT_MIN_LABELLED, 'SENTIMENT_MIN_LABELLED', 1),
      burstHours: whole(signals.SENTIMENT_BURST_HOURS, 'SENTIMENT_BURST_HOURS', 1),
      burstMax: whole(signals.SENTIMENT_BURST_MAX, 'SENTIMENT_BURST_MAX', 1),
      minSided: whole(signals.SENTIMENT_MIN_SIDED, 'SENTIMENT_MIN_SIDED', 1),
    },
    candidates: {
      minPluses: whole(signals.BUY_MIN_PLUSES, 'BUY_MIN_PLUSES', 1),
      maxMinuses: whole(signals.BUY_MAX_MINUSES, 'BUY_MAX_MINUSES'),
      shortlistSize: whole(part(config, 'run').MANAGER_SHORTLIST, 'MANAGER_SHORTLIST', 1),
    },
    chaseGuard: {
      limitBps: { us_equity: percentToBps(chaseGuard.us_equity), crypto: percentToBps(chaseGuard.crypto) },
      sessions: whole(signals.CHASE_GUARD_SESSIONS, 'CHASE_GUARD_SESSIONS', 1),
    },
    events: {
      days: Object.fromEntries(eventDays.map(([item, days]) => [item, whole(days, `NO_BUY_DAYS_AFTER_8K.${item}`, 1)])),
      readWithinDays: whole(filings.FILINGS_READ_WITHIN_DAYS, 'FILINGS_READ_WITHIN_DAYS', 1),
    },
    newsStop: { days: Object.fromEntries(NEWS_TOPICS.map(t => [t, whole(newsDays[t], `NO_BUY_DAYS_AFTER_NEWS.${t}`, 1)])) as NewsStopRules['days'] },
    grading: {
      bandBps: { us_equity: percentToBps(gradeBand.us_equity), crypto: percentToBps(gradeBand.crypto) },
      horizonSessions: whole(grading.GRADE_HORIZON_DAYS, 'GRADE_HORIZON_DAYS', 1),
    },
    costBps: {
      us_equity: BigInt(whole(costModel.us_equity, 'COST_MODEL_BPS.us_equity')),
      crypto: BigInt(whole(costModel.crypto, 'COST_MODEL_BPS.crypto')),
    },
  };
}
