// The five risk checks the Owner sees (docs/33-risk-gate.md section 1). A pure function: no I/O, no clock.
// Agents cannot override these checks.

export interface RiskLimits {
  maxPositionBps: bigint; // 10% = 1000
  stopLossBps: bigint; // 8% = 800
  maxNewTradesPerDay: number; // 3
  dailyLossLimitBps: bigint; // 2% = 200
}

export interface RiskInput {
  side: 'buy' | 'sell';
  /** Value already held in this name, in cents. */
  heldValueCents: bigint;
  /** The order's maximum cost in cents (buys). */
  maxCostCents: bigint;
  portfolioValueCents: bigint;
  /** Value at the previous US close, in cents. */
  previousCloseValueCents: bigint;
  /** Stop distance carried by the order in basis points, or null when none. */
  stopBps: bigint | null;
  brokerCanRestStop: boolean;
  /** Approved buys so far in this London day, not counting this one. */
  approvedBuysToday: number;
  killSwitchOn: boolean;
}

export type CheckKey = 'position_limit' | 'stop_loss' | 'new_trades' | 'daily_loss' | 'kill_switch';
export interface CheckResult { key: CheckKey; label: string; ok: boolean; value: string }
export interface RiskReview { passed: number; of: 5; ok: boolean; checks: CheckResult[]; overByPts?: string }

const pct = (bps: bigint, dp = 0): string => {
  const scale = 10n ** BigInt(2 - dp); // bps -> percent with dp decimals
  const v = (bps + scale / 2n) / scale;
  if (dp === 0) return `${v}%`;
  const s = v.toString().padStart(dp + 1, '0');
  return `${s.slice(0, -dp)}.${s.slice(-dp)}%`;
};

export function reviewRisk(i: RiskInput, l: RiskLimits): RiskReview {
  const buy = i.side === 'buy';
  // Limits are compared exactly (cross-multiplied), never on a rounded percentage.
  const exposureCents = i.heldValueCents + (buy ? i.maxCostCents : 0n);
  const weightRounded = (exposureCents * 10_000n + i.portfolioValueCents / 2n) / (i.portfolioValueCents || 1n);
  const positionOk = !buy || (i.portfolioValueCents > 0n && exposureCents * 10_000n <= l.maxPositionBps * i.portfolioValueCents);

  const lossCents = i.previousCloseValueCents > i.portfolioValueCents ? i.previousCloseValueCents - i.portfolioValueCents : 0n;
  const lossBps = i.previousCloseValueCents > 0n ? (lossCents * 10_000n) / i.previousCloseValueCents : 0n;
  const lossOk = lossCents * 10_000n < l.dailyLossLimitBps * i.previousCloseValueCents;
  const nth = i.approvedBuysToday + 1;

  const checks: CheckResult[] = [
    { key: 'position_limit', label: 'Position limit', ok: positionOk, value: positionOk ? `${pct(weightRounded)} of ${pct(l.maxPositionBps)}` : 'Failed' },
    buy
      ? { key: 'stop_loss', label: 'Stop-loss attached', ok: i.stopBps === l.stopLossBps && i.brokerCanRestStop, value: i.stopBps === null ? 'Missing' : `\u2212${pct(i.stopBps)}` }
      : { key: 'stop_loss', label: 'Stop-loss attached', ok: true, value: 'n/a' },
    buy
      ? { key: 'new_trades', label: 'New trades today', ok: nth <= l.maxNewTradesPerDay, value: `${nth} of ${l.maxNewTradesPerDay}` }
      : { key: 'new_trades', label: 'New trades today', ok: true, value: 'n/a' },
    { key: 'daily_loss', label: 'Daily loss', ok: !buy || lossOk, value: `${pct(lossBps, 1)} of ${pct(l.dailyLossLimitBps)}` },
    { key: 'kill_switch', label: 'Kill switch', ok: !i.killSwitchOn, value: i.killSwitchOn ? 'On' : 'Off' },
  ];
  const passed = checks.filter(c => c.ok).length;
  const review: RiskReview = { passed, of: 5, ok: passed === 5, checks };
  if (!positionOk) review.overByPts = ((weightRounded - l.maxPositionBps + 50n) / 100n).toString();
  return review;
}

/** The sentence under a blocked position (built by code, RSK-004). */
export const blockText = (overByPts: string): string =>
  `This purchase would exceed the limit by ${overByPts} percentage point${overByPts === '1' ? '' : 's'}.`;
