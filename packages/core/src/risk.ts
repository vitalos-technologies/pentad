// The five risk checks the Owner sees (docs/33-risk-gate.md section 1). A pure function: no I/O, no clock.
// Agents cannot override these checks. A missing or invalid input fails the check that needs it; it never passes and it
// never throws, so a blocked proposal can always be stored with its reasons.
import { costCents, stopPrice as expectedStop, type PriceSteps, type Side } from './sizing.ts';

export interface RiskLimits {
  maxPositionBps: bigint; // 10% = 1000
  stopLossBps: bigint; // 8% = 800
  maxNewTradesPerDay: number; // 3
  dailyLossLimitBps: bigint; // 2% = 200
}

/** Anything the caller could not find out is null, never a guess. */
export interface RiskInput {
  side: Side;
  proposalId: string;
  /** Quantity already held in this name. The gate values it itself; it is never told a value. */
  heldQty: bigint | null;
  /** A buy's quantity. The gate works the order's maximum cost out itself; it is never told one. Not read for a sell. */
  qty: bigint | null;
  /** A buy's limit price: the most it may pay. Not read for a sell. */
  limitPrice: bigint | null;
  /** Cash and positions at the latest prices, in cents. */
  portfolioValueCents: bigint | null;
  /** Value at the last US close before the current London day began, in cents. */
  previousCloseValueCents: bigint | null;
  /** Deposits less withdrawals since that close, in cents. They are neither a loss nor a gain. */
  netFlowsCents: bigint | null;
  /**
   * True from when the daily loss limit was reached until the next day's evening run has completed its check, also when
   * the value has recovered.
   * It stops buys beside the live calculation: either one is enough. Not read for a sell.
   */
  buysStopped: boolean | null;
  /** The reference price stored on the proposal, also at approve and confirm: the stop was worked out from it. */
  referencePrice: bigint | null;
  /** The stop price the order carries. */
  stopPrice: bigint | null;
  priceSteps: PriceSteps | null;
  brokerCanRestStop: boolean | null;
  /** Ids of the buy proposals approved in this London day. This proposal counts once, whether or not it is listed. */
  approvedBuyIdsToday: readonly string[] | null;
  killSwitchOn: boolean | null;
}

export type CheckKey = 'position_limit' | 'stop_loss' | 'new_trades' | 'daily_loss' | 'kill_switch';
export interface CheckResult {
  key: CheckKey;
  label: string;
  ok: boolean;
  value: string;
  /** On a failed check: the heading and sentence of the Risk review screen (RSK-004). */
  title?: string;
  text?: string;
}
export interface RiskReview { passed: number; of: 5; ok: boolean; checks: CheckResult[] }

const UNKNOWN = 'Unknown';
/** Said under a heading of its own for each check: a limit that nobody could measure was not reached. */
const UNKNOWN_TEXT = 'A figure this check needs is missing, so the order is blocked.';

const pct = (bps: bigint, dp = 0): string => {
  const scale = 10n ** BigInt(2 - dp); // bps -> percent with dp decimals
  const v = (bps + scale / 2n) / scale;
  if (dp === 0) return `${v}%`;
  const s = v.toString().padStart(dp + 1, '0');
  return `${s.slice(0, -dp)}.${s.slice(-dp)}%`;
};
/** A limit as set, with no rounding: "10%", "2.5%". */
const limitPct = (bps: bigint): string => (bps % 100n === 0n ? pct(bps) : bps % 10n === 0n ? pct(bps, 1) : pct(bps, 2));

const isBig = (v: unknown): v is bigint => typeof v === 'bigint';
const isPositive = (v: unknown): v is bigint => isBig(v) && v > 0n;
const isLimitBps = (v: unknown): v is bigint => isPositive(v) && v <= 10_000n;

type Outcome = Omit<CheckResult, 'key' | 'label'>;
const failed = (value: string, title: string, text: string): Outcome => ({ ok: false, value, title, text });

/** The sentence under a blocked position (built by code, RSK-004). `overByPts` is whole points, rounded half up. */
export const blockText = (overByPts: bigint): string =>
  `This purchase would exceed the limit by ${overByPts === 0n ? 'less than 1 percentage point' : `${overByPts} percentage point${overByPts === 1n ? '' : 's'}`}.`;

function positionLimit(i: RiskInput, l: RiskLimits): Outcome {
  const title = 'Position too large', unknown = 'Position size not known';
  const sell = i.side === 'sell';
  const { heldQty: held, portfolioValueCents: value, qty, limitPrice } = i;
  if (!isLimitBps(l.maxPositionBps) || !isBig(held) || held < 0n) return failed(UNKNOWN, unknown, UNKNOWN_TEXT);
  if (sell) {
    // A sell closes the whole position (ENG-054), so the weight after it is nothing, whatever the portfolio is worth.
    return held > 0n ? { ok: true, value: `0% of ${limitPct(l.maxPositionBps)}` } : failed('Failed', 'Nothing to sell', 'This name is not held.');
  }
  if (i.side !== 'buy' || !isPositive(value) || !isPositive(qty) || !isPositive(limitPrice)) return failed(UNKNOWN, unknown, UNKNOWN_TEXT);
  // What is held is valued at the higher of the order's two prices: a low limit must not make a holding look small.
  const price = isPositive(i.referencePrice) && i.referencePrice > limitPrice ? i.referencePrice : limitPrice;
  const cost = costCents(held, price) + costCents(qty, limitPrice);
  // Compared exactly (cross-multiplied), never on a rounded percentage.
  const exposure = cost * 10_000n;
  const over = exposure - l.maxPositionBps * value;
  if (over <= 0n) return { ok: true, value: `${(exposure + 50n * value) / (100n * value)}% of ${limitPct(l.maxPositionBps)}` };
  return failed('Failed', title, blockText((over + 50n * value) / (100n * value)));
}

function stopLoss(i: RiskInput, l: RiskLimits): Outcome {
  if (i.side === 'sell') return { ok: true, value: 'n/a' };
  const title = 'No stop-loss', unknown = 'Stop-loss not known';
  const { referencePrice: reference, stopPrice: stop, priceSteps: steps } = i;
  if (!isBig(stop)) return failed('Missing', title, 'The order carries no stop price.');
  if (!isLimitBps(l.stopLossBps) || !isPositive(reference) || !steps || !isPositive(steps.high) || !isPositive(steps.low) || !isBig(steps.threshold)) {
    return failed(UNKNOWN, unknown, UNKNOWN_TEXT);
  }
  // Worked out again here, so a stop that was changed or lost on the way is caught.
  if (stop <= 0n || stop >= reference || stop !== expectedStop(reference, l.stopLossBps, steps)) {
    return failed('Failed', title, `The order's stop price is not ${limitPct(l.stopLossBps)} below its reference price.`);
  }
  if (i.brokerCanRestStop !== true) return failed('Failed', title, 'The broker cannot hold a stop for this order.');
  return { ok: true, value: `\u2212${limitPct(l.stopLossBps)}` };
}

function newTrades(i: RiskInput, l: RiskLimits): Outcome {
  if (i.side === 'sell') return { ok: true, value: 'n/a' };
  const title = 'Daily trade limit reached', unknown = 'Daily trades not known';
  const max = l.maxNewTradesPerDay;
  const ids = i.approvedBuyIdsToday;
  if (!Number.isInteger(max) || max < 0 || !Array.isArray(ids) || !i.proposalId || !ids.every(id => typeof id === 'string' && id !== '')) {
    return failed(UNKNOWN, unknown, UNKNOWN_TEXT);
  }
  const nth = new Set([...(ids as readonly string[]), i.proposalId]).size;
  const value = `${nth} of ${max}`;
  return nth <= max ? { ok: true, value } : failed(value, title, `This would be new trade ${nth} today. The limit is ${max}.`);
}

function dailyLoss(i: RiskInput, l: RiskLimits): Outcome {
  // A loss day stops buying, never getting out (ADR-016).
  if (i.side === 'sell') return { ok: true, value: 'n/a' };
  const title = 'Daily loss limit reached', unknown = 'Daily loss not known';
  const { portfolioValueCents: value, previousCloseValueCents: previous, netFlowsCents: flows } = i;
  if (!isLimitBps(l.dailyLossLimitBps) || !isPositive(value) || !isPositive(previous) || !isBig(flows)) return failed(UNKNOWN, unknown, UNKNOWN_TEXT);
  if (i.buysStopped === true) {
    return failed('Stopped', title, `The ${limitPct(l.dailyLossLimitBps)} daily loss limit was reached. Buys are stopped until the next day's evening run has finished.`);
  }
  if (i.buysStopped !== false) return failed(UNKNOWN, unknown, UNKNOWN_TEXT);
  // Measured against the smaller of the money before and after deposits and withdrawals, so neither loosens the limit.
  const base = flows < 0n ? previous + flows : previous;
  if (base <= 0n) return failed(UNKNOWN, unknown, UNKNOWN_TEXT);
  const change = previous + flows - value;
  const loss = change > 0n ? change : 0n;
  const lossPct = pct((loss * 10_000n) / base, 1);
  const shown = `${lossPct} of ${limitPct(l.dailyLossLimitBps)}`;
  return loss * 10_000n < l.dailyLossLimitBps * base
    ? { ok: true, value: shown }
    : failed(shown, title, `The portfolio is down ${lossPct} today. The limit is ${limitPct(l.dailyLossLimitBps)}.`);
}

function killSwitch(i: RiskInput): Outcome {
  const title = 'Trading is stopped', unknown = 'Kill switch not known';
  if (i.killSwitchOn === false) return { ok: true, value: 'Off' };
  return i.killSwitchOn === true ? failed('On', title, 'The kill switch is on.') : failed(UNKNOWN, unknown, UNKNOWN_TEXT);
}

export function reviewRisk(i: RiskInput, l: RiskLimits): RiskReview {
  const checks: CheckResult[] = [
    { key: 'position_limit', label: 'Position limit', ...positionLimit(i, l) },
    { key: 'stop_loss', label: 'Stop-loss attached', ...stopLoss(i, l) },
    { key: 'new_trades', label: 'New trades today', ...newTrades(i, l) },
    { key: 'daily_loss', label: 'Daily loss', ...dailyLoss(i, l) },
    { key: 'kill_switch', label: 'Kill switch', ...killSwitch(i) },
  ];
  const passed = checks.filter(c => c.ok).length;
  return { passed, of: 5, ok: passed === 5, checks };
}
