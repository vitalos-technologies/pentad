// Wording that several trading screens share (design/states.md), so one change changes them all.
import type { Against, Agents, Order, Proposal, Verdict } from '@pentad/shared/schemas';
import { money, plainPct, price, signedPct, ukClock, ukDay, ukDaysAhead } from '@pentad/core/format';
import type { Mode } from './api.ts';
import { assetPath, positionPath } from './routes.ts';

/** No line ends in the middle of "stop-loss": the joiner after its hyphen is not seen, and nothing breaks there. */
export const whole = (text: string): string => text.replaceAll('top-loss', 'top-\u2060loss');
export const SIDES = { buy: 'Buy', sell: 'Sell' } as const;
export const TYPES = { limit: 'Limit', market: 'Market', stop: 'Stop-loss' } as const;
export const what = (o: Pick<Order, 'side' | 'symbol'>): string => `${SIDES[o.side]} ${o.symbol}`;
export const account = (mode: Mode): string => (mode === 'paper' ? 'Alpaca paper' : 'Alpaca');
/** A buy is of a name that may not be held, a sale of one that is. */
export const nameLink = (p: Pick<Proposal, 'side' | 'symbol'>): string => (p.side === 'sell' ? positionPath(p.symbol) : assetPath(p.symbol));

/** When something ends, seen from now: "tomorrow, 21:15 UK". */
export const ends = (at: string, asOf: string): string => `${['today', 'tomorrow'][ukDaysAhead(at, asOf)] ?? ukDay(at, asOf)}, ${ukClock(at)} UK`;
/** Basis points to a tenth of a percent: "0.3%". */
export const tenthPct = (bps: number): string => plainPct(BigInt(Math.round(bps / 10) * 10));
/** What a buy loses at its stop-loss: "−$340 (0.3%)". Null for a sale, and when it is not known. */
export const atStop = ({ loss_at_stop_cents: cents, loss_at_stop_bps: bps }: Pick<Proposal, 'loss_at_stop_cents' | 'loss_at_stop_bps'>): string | null => (cents == null ? null : `\u2212${money(BigInt(cents), true)}${bps == null ? '' : ` (${tenthPct(bps)})`}`); // an answer kept from before these fields has neither

const EXPIRED = { newer_run: 'a newer run replaced it', stopped: 'trading was stopped', daily_loss: 'the daily loss limit was reached', too_old: 'the next evening run was due', own_lapsed: 'not confirmed within ten minutes' } as const;
/** Why a proposal ended without an order. Where that is not known, or an older answer does not say it, no cause is named. */
export const expired = ({ expired_because: why }: Partial<Pick<Proposal, 'expired_because'>>): string => (why ? `Expired: ${EXPIRED[why]}` : 'Expired');

/** Order states as the Owner reads them, with the class that colours each. */
const ORDER_STATES: Record<Order['status'], readonly [label: string, look: string]> = {
  checking: ['Checking', 'queued'], queued: ['Queued', 'queued'], cancelling: ['Cancelling', 'queued'], partly_filled: ['Partly filled', 'queued'], filled: ['Filled', 'filled'], cancelled: ['Cancelled', 'cancelled'], expired: ['Expired', 'cancelled'], rejected: ['Rejected', 'rejected'],
};
/** An order that ended with a part filled did not simply end: what was filled is held, or sold. */
export const isPart = (o: Pick<Order, 'status' | 'filled_qty'>): boolean => o.filled_qty !== '0' && ['cancelled', 'expired', 'rejected'].includes(o.status);
export const orderState = (o: Pick<Order, 'status' | 'filled_qty'>): readonly [label: string, look: string] => { const [label, look] = ORDER_STATES[o.status]; return isPart(o) ? [`Rest ${label.toLowerCase()}`, look] : [label, look]; };
/** "9.895 shares", or "4 of 9.895 shares" while or after only a part was filled. */
export const orderQty = (o: Order): string => `${o.filled_qty !== '0' && o.filled_qty !== o.qty ? `${o.filled_qty} of ` : ''}${o.qty} ${o.unit}`;
/** When the evening run is next due, on a screen that is not told the time itself: after 21:15 it is no longer "tonight". */
export const nextEvening = (asOf: string): string => `${ukClock(asOf) < '21:15' ? 'tonight' : 'tomorrow'} at 21:15 UK`;
/** A check's sign in a sentence, and the colour of its verdict. */
export const SIGN_WORDS = { '+': 'positive', '=': 'neutral', '-': 'negative', none: 'without a verdict' } as const;
/** Before what speaks against a trade. A check in the middle is for neither side. */
export const AGAINST = (a: Against): string => (a.undecided ? 'Undecided: ' : 'Against it: ');
/** "Against it: Sentiment, 38% bullish", or the figure itself. */
export const againstWords = (a: Against): string => `${AGAINST(a)}${a.fact ?? `${a.check[0]!.toUpperCase()}${a.check.slice(1)}, ${a.label}`}`;
export const againstLook = (a: Against): string => (a.undecided ? 'muted' : 'c-amber');
export const VERDICT_TONES: Record<Verdict['state'], string> = { positive: 'c-mint', neutral: 'muted', negative: 'c-coral', none: 'muted' };
/** What the AI cost, from millionths of a dollar: a call is a fraction of a cent, so four decimals. */
export const aiCost = (micro: number): string => {
  if (micro === 0) return price('0');
  const parts = String(Math.round(micro / 100)).padStart(5, '0');
  return micro < 50 ? 'Under $0.0001' : price(`${parts.slice(0, -4)}.${parts.slice(-4)}`);
};
/** How far a price went, with a minus never beside "fell". */
export const priceMove = (bps: number): string => (bps === 0 ? 'no change' : `${bps < 0 ? 'fell' : 'rose'} ${signedPct(BigInt(Math.abs(bps)), 1).slice(1)}`);

/** Behind "Practice evening: nothing to approve" (ADR-020). */
export const PRACTICE = 'A rehearsal: Pentad does all its evening work on real prices, but with a pretend account. Nothing is bought or sold.';

/** Why trading is stopped, on Agents and in the line under the top bar. */
export const CAUSES: Record<NonNullable<Agents['switch']['cause']>, string> = {
  owner: 'You stopped it', reconciliation: 'The account did not match Alpaca', broker: 'Alpaca rejected two orders in a row', overspend: 'An order cost more than its maximum', no_stop: 'A position had no working stop-loss', journal: "Pentad's records did not add up",
};
