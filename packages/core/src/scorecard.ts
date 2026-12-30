// Returns, drawdown and the buy-and-hold benchmark (docs/34-journal-and-scorecard.md section 2). Pure; money in cents.
import { ONE } from './decimal.ts';
import { changeBps } from './discover.ts';
import { CENT } from './sizing.ts';

/** "Since start" in basis points (SCR-002), rounded half away from zero. */
export function sinceStartBps(nowCents: bigint, startCents: bigint): bigint {
  const change = nowCents === 0n && startCents > 0n ? -10_000n : changeBps(nowCents, startCents);
  if (change === null) throw new RangeError('values must not be negative, and the start must be above zero');
  return change;
}

/** The largest fall from a peak over daily closing values, oldest first, as a fraction of that peak. */
export function worstFall(values: readonly bigint[]): { fall: bigint; peak: bigint } {
  if (values.some(v => v < 0n)) throw new RangeError('a closing value cannot be negative');
  let peak = 0n;
  let worst = { fall: 0n, peak: 1n };
  for (const value of values) {
    if (value > peak) peak = value;
    // Compared as fractions, so two falls that round alike are still told apart.
    if (peak > 0n && (peak - value) * worst.peak > worst.fall * peak) worst = { fall: peak - value, peak };
  }
  return worst;
}
/** The same in basis points: zero or below (SCR-003). */
export function maxDrawdownBps(values: readonly bigint[]): bigint {
  const worst = worstFall(values);
  return -((worst.fall * 10_000n + worst.peak / 2n) / worst.peak);
}

export interface BasketLine { symbol: string; qty: bigint }
export interface Basket { lines: BasketLine[]; /** What rounding down left over, so that the basket starts at exactly its cash. */ cashCents: bigint }

/** Equal parts of the cash in every member, once, at the day's prices (SCR-001). Quantities round down to 1e-9. */
export function equalBasket(cashCents: bigint, members: readonly { symbol: string; price: bigint }[]): Basket {
  if (cashCents <= 0n || members.length === 0) throw new RangeError('a basket needs cash and members');
  if (new Set(members.map(m => m.symbol)).size !== members.length) throw new RangeError('a symbol appears twice');
  const part = cashCents / BigInt(members.length);
  const lines = members.map(({ symbol, price }) => {
    if (price <= 0n) throw new RangeError(`no price for ${symbol}`);
    return { symbol, qty: (part * CENT * ONE) / price };
  });
  const price = new Map(members.map(m => [m.symbol, m.price]));
  return { lines, cashCents: cashCents - valueCents(lines, price) };
}

/** Holdings at these prices, in cents, summed exactly and rounded half up once. A missing price is an error. */
export function valueCents(lines: readonly BasketLine[], prices: ReadonlyMap<string, bigint>): bigint {
  let sum = 0n;
  for (const { symbol, qty } of lines) {
    const price = prices.get(symbol);
    if (price === undefined || price <= 0n) throw new RangeError(`no price for ${symbol}`);
    sum += qty * price;
  }
  return (sum + (ONE * CENT) / 2n) / (ONE * CENT);
}

export const basketValueCents = (basket: Basket, prices: ReadonlyMap<string, bigint>): bigint => valueCents(basket.lines, prices) + basket.cashCents;
