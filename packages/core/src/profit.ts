// Where the change in an account's value came from, between two moments at which it was read (APP-226). Pure, in whole cents, and the
// parts always add up to the change. What a holding cost is the average cost of holding.ts, as on every other screen.
import { COIN_FEE_BPS, costOf, type Fill } from './holding.ts';

export interface AccountAt { at: string; cashCents: bigint; holdings: readonly { symbol: string; qty: bigint; valueCents: bigint }[] }
/** `ours` is false for a trade made in the broker's own app: its money is known, and what is held after it has no known cost. */
export interface Trade extends Fill { symbol: string; ours: boolean }
/**
 * What moved the account and was no trade. Both amounts have their sign: below zero is out of the account. A "split" moves shares and no
 * money, a "transfer" either. "other" is what the broker did not name.
 */
export interface Move { kind: 'dividend' | 'fee' | 'transfer' | 'split' | 'other'; symbol: string | null; cents: bigint | null; qty: bigint | null; at: string }

export interface NameProfit {
  symbol: string;
  /** Gains made by selling, and the change in what is still held against what it cost. Both null when a cost is not known. */ madeCents: bigint | null; openCents: bigint | null;
  /** The two together, which needs no cost. Null when the number held cannot be explained: then it is in `notExplainedCents`. */ gainCents: bigint | null;
}
export interface Profit {
  changeCents: bigint;
  madeCents: bigint | null; openCents: bigint | null; gainCents: bigint;
  incomeCents: bigint; feesCents: bigint; /** Money and shares paid in, less what was taken out: never a gain. */ paidCents: bigint; notExplainedCents: bigint;
  /** By symbol. */ names: NameProfit[];
  /** Why the gains are not told apart. */ costNotKnown: string[];
  /** What the last part is made of: names whose number held does not fit, and cash that no record explains. */ notExplained: { names: string[]; cashCents: bigint };
}

const sum = <T>(all: readonly T[], of: (x: T) => bigint): bigint => all.reduce((n, x) => n + of(x), 0n);

/** `trades` are all there have been, oldest first, those before `from` too: a cost begins with the buy that opened the holding. */
export function profitOf(from: AccountAt, to: AccountAt, trades: readonly Trade[], moves: readonly Move[]): Profit {
  if (!(from.at <= to.at)) throw new RangeError('the period ends before it begins');
  const during = (x: { at: string }): boolean => x.at > from.at && x.at <= to.at;
  const traded = trades.filter(during), moved = moves.filter(during);
  const symbols = [...new Set([...from.holdings, ...to.holdings, ...traded].map(x => x.symbol))].sort();
  const names: NameProfit[] = [], costNotKnown: string[] = [], strange: string[] = [];
  let made: bigint | null = 0n, open: bigint | null = 0n, gain = 0n, paid = 0n, notExplained = 0n;

  for (const symbol of symbols) {
    const isCoin = symbol.includes('/'), own = traded.filter(t => t.symbol === symbol), all = trades.filter(t => t.symbol === symbol && t.ours);
    const held = (a: AccountAt): { qty: bigint; valueCents: bigint } => a.holdings.find(h => h.symbol === symbol) ?? { qty: 0n, valueCents: 0n };
    const was = held(from), is = held(to), buys = own.filter(t => t.side === 'buy'), sells = own.filter(t => t.side === 'sell');
    const bought = sum(buys, t => t.cents), sold = sum(sells, t => t.cents);
    const came = moved.filter(m => m.symbol === symbol && m.qty !== null && m.kind === 'transfer'), qtyCame = sum(came, m => m.qty!);
    const split = sum(moved.filter(m => m.symbol === symbol && m.kind === 'split'), m => m.qty ?? 0n);
    const gap = is.qty - was.qty - sum(buys, t => t.qty) + sum(sells, t => t.qty) - qtyCame - split;
    // A coin's fee may be taken in the coin: then a little less is held, and its value is part of what the holding lost.
    const fits = gap === 0n || (isCoin && gap < 0n && -gap * 10_000n <= (was.qty + sum(buys, t => t.qty)) * COIN_FEE_BPS);
    // Shares that came in from elsewhere are worth what one of them is worth here.
    const [priced] = [is, was].filter(h => h.qty > 0n), worth = qtyCame === 0n ? 0n : priced ? (qtyCame * priced.valueCents) / priced.qty : null;
    const whole = is.valueCents - was.valueCents + sold - bought;
    if (!fits || worth === null) {
      strange.push(symbol); notExplained += whole;
      names.push({ symbol, madeCents: null, openCents: null, gainCents: null });
      continue;
    }
    paid += worth;
    const gainCents = whole - worth; gain += gainCents;
    const costAt = (a: AccountAt, qty: bigint): bigint | null => (qty === 0n ? 0n : costOf(all.filter(t => t.at <= a.at), qty, isCoin ? 'crypto' : 'us_equity')?.cents ?? null);
    const before = costAt(from, was.qty), after = came.length ? null : costAt(to, is.qty);
    if (before === null || after === null) {
      costNotKnown.push(symbol); made = open = null;
      names.push({ symbol, madeCents: null, openCents: null, gainCents });
      continue;
    }
    const madeCents = sold - (before + bought - after), openCents = is.valueCents - after - (was.valueCents - before);
    if (made !== null && open !== null) { made += madeCents; open += openCents; }
    names.push({ symbol, madeCents, openCents, gainCents });
  }

  const money = (kind: Move['kind']): bigint => sum(moved.filter(m => m.kind === kind), m => m.cents ?? 0n);
  const incomeCents = money('dividend'), feesCents = money('fee'), transfers = money('transfer');
  const cashGap = to.cashCents - from.cashCents - sum(traded, t => (t.side === 'sell' ? t.cents : -t.cents)) - incomeCents - feesCents - transfers;
  const value = (a: AccountAt): bigint => a.cashCents + sum(a.holdings, h => h.valueCents);
  return {
    changeCents: value(to) - value(from), madeCents: made, openCents: open, gainCents: gain, incomeCents, feesCents, paidCents: paid + transfers, notExplainedCents: notExplained + cashGap,
    names, costNotKnown, notExplained: { names: strange, cashCents: cashGap },
  };
}
