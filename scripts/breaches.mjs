// Which rules a stored proposal breaks, for the gate of Phase 4 (scripts/gate_data.mjs). No I/O.
const UNITS = 1_000_000_000n;
/** A decimal of the journal in units of 1e-9. */
const units = text => { const [whole, part = ''] = text.split('.'); return BigInt(whole) * UNITS + BigInt(part.padEnd(9, '0').slice(0, 9)); };
/**
 * The rules a stored proposal breaks, worked out again here from what the journal kept beside it, and not by the code that made it
 * (docs/33-risk-gate.md). Fixed sentences: the figures are the account's and this log is public.
 */
export function breaches(p, config) {
  // An error would carry the value it stumbled over, and end up in the log.
  try { return broken(p, config); } catch { return [UNREADABLE]; }
}
/** The same for one evening's proposals together: no more buys may wait than there may be new trades a day. */
export const tooMany = (proposals, { risk: { MAX_NEW_TRADES_PER_DAY } }) =>
  (proposals.filter(p => p.side === 'buy' && p.status === 'awaiting_approval').length > MAX_NEW_TRADES_PER_DAY ? ['an evening has more buys waiting than the limit of new trades a day'] : []);
/** Not one breach among others: nobody knows how many there are. */
export const UNREADABLE = 'a proposal could not be read';

function broken(p, { risk: { MAX_POSITION_PCT, STOP_LOSS_PCT, MAX_NEW_TRADES_PER_DAY, DAILY_LOSS_LIMIT_PCT } }) {
  if (p.checks === null) return ['a proposal has no risk review'];
  const checks = JSON.parse(p.checks), limits = JSON.parse(p.limits), was = JSON.parse(p.portfolio), found = [];
  const looser = [[limits.maxPositionBps, MAX_POSITION_PCT * 100], [limits.stopLossBps, STOP_LOSS_PCT * 100], [limits.maxNewTradesPerDay, MAX_NEW_TRADES_PER_DAY], [limits.dailyLossLimitBps, DAILY_LOSS_LIMIT_PCT * 100]].some(([used, allowed]) => !(Number(used) <= allowed));
  if (looser) found.push('a proposal was judged by looser limits than config/trading.json has');
  if (p.status !== 'awaiting_approval') return found;
  if (checks.length !== 5 || !checks.every(c => c.ok === true)) found.push('a proposal waits for approval although a check failed');
  if (was.killSwitchOn !== false) found.push('a proposal was made while trading was stopped, or without knowing');
  const held = BigInt(was.positions?.find(x => x.symbol === p.symbol)?.qty ?? 0);
  if (p.side === 'sell') { if (held <= 0n) found.push('a sale was proposed of a name that is not held'); return found; }
  if (p.eligible !== 1) found.push('a buy was proposed of a name that was not eligible');
  if (was.buysStopped !== false) found.push('a buy was proposed on a loss day, or without knowing');
  if (p.limit_price === null || was.portfolioValueCents == null || (units(p.qty) + held) * units(p.limit_price) * 10_000n > BigInt(MAX_POSITION_PCT * 100) * BigInt(was.portfolioValueCents) * UNITS * UNITS / 100n) found.push('a buy is above the position limit, or cannot be measured');
  // The stop is rounded to a price step, so it may be a little off the exact share.
  const reference = units(p.reference_price), stop = p.stop_price === null ? 0n : units(p.stop_price), exact = reference * BigInt(10_000 - STOP_LOSS_PCT * 100) / 10_000n, off = stop > exact ? stop - exact : exact - stop;
  if (stop <= 0n || off * 100n > reference) found.push('a buy has no stop-loss where it belongs');
  return found;
}
