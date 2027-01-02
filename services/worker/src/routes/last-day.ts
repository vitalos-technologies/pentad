// How the last day went, for the line under the value on Today, Portfolio and Position (APP-263). Which two moments, and the account's
// change between them, are core's, the same that the daily loss limit measures (@pentad/core/last-day). One name's part is that of Profit
// and loss (APP-226).
import { londonDate } from '@pentad/core/days';
import { changeBps } from '@pentad/core/discover';
import { largestChange, lastDay, sinceClose } from '@pentad/core/last-day';
import { profitOf, type AccountAt } from '@pentad/core/profit';
import type { LastDay } from '@pentad/shared/schemas';
import { isInClose } from '../broker/state.ts';
import { closesOf } from '../pipeline/line.ts';
import { fromNewYork } from '../providers/zones.ts';
import { COMPARED } from '../run/collect.ts';
import { barsAsOf } from '../storage/bars.ts';
import { accountAt, movedUntil, type Moved } from './money.ts';

/** When New York opens on this London day, or null on a day without a session. What the broker's round has kept of Alpaca's calendar counts; without it a weekday has one. */
async function opensOn(db: D1Database, account: string, now: string): Promise<string | null> {
  const day = londonDate(now), about = await db.prepare('SELECT about FROM signals WHERE name = ?').bind(`market_day:${account}`).first<string>('about');
  const known = about === null ? null : JSON.parse(about) as { day: string; session?: { opensAt: string } | null };
  if (known?.day === day && known.session !== undefined) return known.session?.opensAt ?? null;
  return [0, 6].includes(new Date(day).getUTCDay()) ? null : fromNewYork(day, '09:30');
}

/**
 * Whether New York traded on a day between two closes that are next to each other here: an evening worked on it, or the comparison fund has a
 * price for it. Then the change is of several days, and no single one can be named.
 */
async function missesOne(db: D1Database, account: string, from: string, to: string, now: string): Promise<boolean> {
  const between = (day: string): boolean => day > from && day < to;
  const [run, fund] = await Promise.all([db.prepare("SELECT 1 AS found FROM runs WHERE account_id = ? AND kind = 'daily' AND us_session_date > ? AND us_session_date < ? LIMIT 1").bind(account, from, to).first(), barsAsOf(db, [COMPARED], from, to, now)]);
  return run !== null || fund.some(b => between(b.sessionDate));
}

/** Of `base`, in whole basis points. */
const bpsOf = (change: bigint, base: bigint): number | null => { const bps = changeBps(base + change, base); return bps === null ? null : Number(bps); };

/** `when`: the time the shown value is for, and when it was read. `shown` is the account as the screen shows it, and null where a holding has no price. With a `symbol`, that name's part alone: null when it was not held then. */
export async function lastDayOf(db: D1Database, account: string, mode: string, when: { at: string; written: string }, shown: AccountAt | null, now: string, symbol?: string): Promise<LastDay | null> {
  const closes = (await closesOf(db, account, '', londonDate(now))).map(c => ({ ...c, at: new Date(c.at).toISOString() })), readAt = new Date(when.written).toISOString(), two = lastDay(closes, readAt, await opensOn(db, account, now), now);
  if (!two) return null;
  const days = { from: two.from.date, to: two.to?.date ?? null }, from = accountAt(two.from), to = two.to ? accountAt(two.to) : shown && { ...shown, at: readAt }, unknown = { ...days, change_cents: null, change_bps: null, largest: null };
  if (!to || (two.to && await missesOne(db, account, two.from.date, two.to.date, now))) return unknown;
  // Money paid in or out falls between the two by the loss limit's own rule, at both ends: what is shown can be a stored value, older than a payment.
  const holds = (value: { at: string; written: string }, m: Moved): boolean => isInClose({ at: m.at, dated: m.seen !== null, seenAt: m.seen }, value), written = (c: (typeof closes)[number]) => ({ at: c.closed_at, written: c.at });
  const start = written(two.from), end = two.to ? written(two.to) : when;
  const { trades, moves: all } = await movedUntil(db, account, mode, to.at), moves = all.flatMap(m => (m.kind !== 'transfer' ? [m] : holds(start, m) || !holds(end, m) ? [] : [{ ...m, at: to.at }])), profit = profitOf(from, to, trades, moves);
  if (symbol === undefined) {
    const value = (a: AccountAt): bigint => a.holdings.reduce((sum, h) => sum + h.valueCents, a.cashCents), day = sinceClose(value(to), value(from), profit.paidCents);
    const most = largestChange(profit.names), largest = most && { symbol: most.symbol, change_cents: Number(most.gainCents) };
    return day ? { ...days, change_cents: Number(day.changeCents), change_bps: bpsOf(day.changeCents, day.baseCents), largest } : unknown;
  }
  const own = profit.names.find(n => n.symbol === symbol);
  if (!own) return null;
  // Of what it was worth then and what was put in since.
  const base = trades.filter(t => t.symbol === symbol && t.side === 'buy' && t.at > from.at).reduce((sum, t) => sum + t.cents, from.holdings.find(h => h.symbol === symbol)?.valueCents ?? 0n);
  return own.gainCents === null || base <= 0n ? unknown : { ...days, change_cents: Number(own.gainCents), change_bps: bpsOf(own.gainCents, base), largest: null };
}

/** What a screen shows of the holdings, for the line: null as soon as one of them has no price. */
export const shownAs = (all: { at: string; cashCents: bigint; held: readonly { symbol: string; qty: bigint; valueCents: bigint | null }[] }): AccountAt | null =>
  (all.held.some(h => h.valueCents === null) ? null : { at: new Date(all.at).toISOString(), cashCents: all.cashCents, holdings: all.held.map(({ symbol, qty, valueCents }) => ({ symbol, qty, valueCents: valueCents! })) });
