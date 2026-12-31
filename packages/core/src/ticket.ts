// An order that the Owner types: what an amount buys at the highest price it may cost, and the most that the limits leave.
import { formatDecimal, parseDecimal } from './decimal.ts';
import { costCents } from './sizing.ts';

export interface TicketInput { limit_price: string; qty_step: string; value_cents: number; cash_cents: number; max_position_bps: number }
export interface TicketOrder { qty: string; limit: string; costCents: bigint; weightBps: bigint }

/** `most`: the smaller of the cash and of what one name may be. A name that is held isn't bought again (docs/33-risk-gate.md). `order` is null while the amount buys nothing. */
export function ticket(t: TicketInput, cents: bigint): { most: bigint; order: TicketOrder | null } {
  const value = BigInt(t.value_cents), cash = BigInt(t.cash_cents), room = (value * BigInt(t.max_position_bps)) / 10_000n;
  const most = room < cash ? room : cash;
  const limit = parseDecimal(t.limit_price), step = parseDecimal(t.qty_step);
  // Rounded down to the step, so that it never costs more than was typed.
  const qty = ((cents * 10_000_000n * 1_000_000_000n) / limit / step) * step;
  if (qty <= 0n) return { most, order: null };
  const cost = costCents(qty, limit);
  return { most, order: { qty: formatDecimal(qty), limit: t.limit_price, costCents: cost, weightBps: (cost * 10_000n) / value } };
}
