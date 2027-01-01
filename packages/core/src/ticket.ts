// An order that the Owner types: what an amount buys at the highest price it may cost, and the most that the limits leave.
import { formatDecimal, parseDecimal } from './decimal.ts';
import { costCents } from './sizing.ts';

export interface TicketInput { limit_price: string; qty_step: string; value_cents: number; cash_cents: number; max_position_bps: number }
export interface TicketOrder { qty: string; limit: string; costCents: bigint; weightBps: bigint }

/** What was typed, in cents: "4096.5" is 409650. What is no amount, such as "." alone, is nothing. */
export function centsOf(typed: string): bigint {
  const [, whole, part = ''] = /^(\d*)(?:\.(\d{0,2}))?$/.exec(typed) ?? [];
  return BigInt(whole || '0') * 100n + BigInt(part.padEnd(2, '0'));
}

/** `most`: the smaller of the cash and of what one name may be. A name that is held isn't bought again (docs/33-risk-gate.md). `order` is null while the amount buys nothing, and while the account is worth nothing. */
export function ticket(t: TicketInput, cents: bigint): { most: bigint; order: TicketOrder | null } {
  const value = BigInt(t.value_cents), cash = BigInt(t.cash_cents), room = (value * BigInt(t.max_position_bps)) / 10_000n;
  const least = room < cash ? room : cash, most = least > 0n ? least : 0n;
  const limit = parseDecimal(t.limit_price), step = parseDecimal(t.qty_step);
  // Rounded down to the step, so that it never costs more than was typed.
  const qty = ((cents * 10_000_000n * 1_000_000_000n) / limit / step) * step;
  if (qty <= 0n || value <= 0n) return { most, order: null };
  const cost = costCents(qty, limit);
  return { most, order: { qty: formatDecimal(qty), limit: t.limit_price, costCents: cost, weightBps: (cost * 10_000n) / value } };
}
