import type { Asset } from '@pentad/shared/schemas';
import { price, signedPct, ukClock, ukDay } from '@pentad/core/format';
import { tone } from './parts.tsx';
import { More } from './short.tsx';

/** Of when a price is: the moment it was made, or the day whose close it is. */
type Priced = Pick<Asset, 'priced_on' | 'priced_at' | 'as_of'>;
type Quote = Priced & Pick<Asset, 'price' | 'change_bps'>;
/** Noon, so that the day is the same one in London. */
const dayOf = ({ priced_on, priced_at, as_of }: Priced): string | null => (priced_at !== null ? `${ukDay(priced_at, as_of) === ukDay(as_of, as_of) ? 'at' : `on ${ukDay(priced_at, as_of)},`} ${ukClock(priced_at)} UK` : priced_on === null ? null : priced_on === as_of.slice(0, 10) ? 'today' : `on ${ukDay(`${priced_on}T12:00:00Z`, as_of)}`);

/** "$412.60, +1.8% today", or "+1.8% on 28 Dec" when the last close is of an earlier day, or "+1.8% at 18:43 UK" for a price of now. */
export const priceWords = (q: Quote): string => (q.price === null ? 'no price yet' : `${price(q.price)}${q.change_bps === null ? '' : `, ${signedPct(BigInt(q.change_bps), 1)}`} ${dayOf(q)}`);

export const LastPrice = ({ quote, look, tight = false }: { quote: Quote; look: 'small' | 'xs'; tight?: boolean }) => (
  <div className={`priceline${tight ? ' tight' : ''}`}>
    {quote.price === null ? <b className="muted">No price yet</b> : <span className={`hero ${look}`}>{price(quote.price)}</span>}
    {quote.price !== null && (quote.change_bps === null ? <b className="muted">{dayOf(quote)}</b> : <b className={tone(quote.change_bps)}>{`${signedPct(BigInt(quote.change_bps), 1)} ${dayOf(quote)}`}</b>)}
  </div>
);

const NEAR_MS = 15 * 60_000;
type Row = Partial<Priced>;
/** "18:43 UK", "29 Dec, 18:43" or "28 Dec close". */
const stampOf = ({ priced_on: day = null, priced_at: at = null }: Row, asOf: string): string | null => {
  if (at === null && day === null) return null; // also an answer that the version before this one saved
  const on = ukDay(at ?? `${day}T12:00:00Z`, asOf);
  return at === null ? `${on} close` : on === ukDay(asOf, asOf) ? `${ukClock(at)} UK` : `${on}, ${ukClock(at)}`;
};
/** A price of the last quarter of an hour. */
const isNow = ({ priced_at: at = null }: Row, asOf: string): boolean => at !== null && Date.parse(asOf) - Date.parse(at) < NEAR_MS;

/**
 * Of when the prices of a list are, said once in its heading: of the largest group that has it in common (APP-017). Prices of now differ by
 * a minute or two, so they are one group, and the oldest of them speaks for it: no price ever looks newer than it is.
 */
export function commonTime(rows: readonly Row[], asOf: string): { text: string; fresh: boolean; has: (row: Row) => boolean } | null {
  const groups = new Map<string, Row[]>();
  const key = (r: Row): string | null => (isNow(r, asOf) ? 'now' : stampOf(r, asOf));
  for (const r of rows) { const k = key(r); if (k !== null) groups.set(k, [...(groups.get(k) ?? []), r]); }
  const [first] = [...groups].sort((a, b) => b[1].length - a[1].length);
  if (!first) return null;
  const [k, own] = first, oldest = own.map(r => r.priced_at ?? '').sort()[0]!;
  return { fresh: isFresh(own[0]!, asOf), text: k === 'now' ? stampOf({ priced_at: oldest }, asOf)! : k, has: r => key(r) === k };
}
/** A price of the last quarter of an hour, and today's close: what everybody takes a price for. */
const isFresh = (row: Row, asOf: string): boolean => isNow(row, asOf) || (!row.priced_at && row.priced_on === asOf.slice(0, 10));
/** Beside the heading of such a list, unless they are fresh. */
export const ListTime = ({ of }: { of: ReturnType<typeof commonTime> }) => of && !of.fresh && <span className="at">{of.text}</span>;
/** Under a price in a list, where it is of another time than the list. */
export const PriceTime = ({ row, list, asOf }: { row: Row; list: ReturnType<typeof commonTime>; asOf: string }) => { const text = stampOf(row, asOf); return text !== null && !list?.has(row) && <div className="at">{text}</div>; };
/** Beside a price that stands alone. */
export const OldPrice = ({ row, asOf }: { row: Row; asOf: string }) => { const text = stampOf(row, asOf); return text !== null && !isFresh(row, asOf) && <div className="at">{text}</div>; };

/** For the figures of a holding. Alpaca gives no time for its own price, so what stands behind the "i" is when it was asked, and stored figures say so without a tap. */
export const ReadAt = ({ at, asOf }: { at: string; asOf: string }) => at === asOf && <More about="these figures"><p>{`Read at ${ukClock(at)} UK. Alpaca gives no time for its own prices.`}</p></More>;
