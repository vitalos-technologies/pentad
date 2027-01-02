import { useState } from 'react';
import type { Asset } from '@pentad/shared/schemas';
import { price, signedPct, ukClock, ukDay, ukWhen } from '@pentad/core/format';
import { useLive } from '../live.ts';
import { tone } from './parts.tsx';

/** Of when a price is: the moment it was made, or the day whose close it is. */
type Priced = Pick<Asset, 'priced_on' | 'priced_at' | 'as_of'>;
type Quote = Priced & Pick<Asset, 'price' | 'change_bps'>;
/** Noon, so that the day is the same one in London. */
const dayOf = ({ priced_on, priced_at, as_of }: Priced, seconds = false): string | null => (priced_at !== null ? `${ukDay(priced_at, as_of) === ukDay(as_of, as_of) ? 'at' : `on ${ukDay(priced_at, as_of)},`} ${ukClock(priced_at)}${seconds ? priced_at.slice(16, 19) : ' UK'}` : priced_on === null ? null : priced_on === as_of.slice(0, 10) ? 'today' : `on ${ukDay(`${priced_on}T12:00:00Z`, as_of)}`);

/** "$412.60, +1.8% today", or "+1.8% on 28 Dec" when the last close is of an earlier day, or "+1.8% at 18:43 UK" for a price of now. */
export const priceWords = (q: Quote): string => (q.price === null ? 'no price yet' : `${price(q.price)}${q.change_bps === null ? '' : `, ${signedPct(BigInt(q.change_bps), 1)}`} ${dayOf(q)}`);

/** A price that comes by itself lights up when it changes while it is on the screen: green when it rose, red when it fell (APP-311). Its digits are of one width, so nothing beside it moves. */
export function NowPrice({ symbol, value }: { symbol: string; value: string }) {
  const now = useLive(symbol), [found] = useState(now);
  if (now === undefined) return price(value);
  const lit = now !== null && now.rose !== null && now.changes !== found?.changes;
  return <span className={`ticks${lit ? ` lit ${now.rose ? 'rose' : 'fell'}${now.changes % 2 ? ' again' : ''}` : ''}`}>{price(value)}</span>; // `again`: the same light under another name, so that it starts anew
}

/** Where the price comes by itself its time has seconds in place of "UK", so that the line stays as long as it was. */
export const LastPrice = ({ quote, look, tight = false }: { quote: Quote & { symbol: string }; look: 'small' | 'xs'; tight?: boolean }) => {
  const comes = useLive(quote.symbol) !== undefined, of = dayOf(quote, comes);
  return (
    <div className={`priceline${tight ? ' tight' : ''}${comes ? ' ticks' : ''}${Number(quote.price) >= 10_000 ? ' long' : ''}`}>
      {quote.price === null ? <b className="muted">No price yet</b> : <span className={`hero ${look}`}><NowPrice symbol={quote.symbol} value={quote.price} /></span>}
      {quote.price !== null && (quote.change_bps === null ? <b className="muted">{of}</b> : <b className={tone(quote.change_bps)}>{`${signedPct(BigInt(quote.change_bps), 1)} ${of}`}</b>)}
    </div>
  );
};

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
export function commonTime(rows: readonly Row[], asOf: string): { text: string; has: (row: Row) => boolean } | null {
  const groups = new Map<string, Row[]>();
  const key = (r: Row): string | null => (isNow(r, asOf) ? 'now' : stampOf(r, asOf));
  for (const r of rows) { const k = key(r); if (k !== null) groups.set(k, [...(groups.get(k) ?? []), r]); }
  const [first] = [...groups].sort((a, b) => b[1].length - a[1].length);
  if (!first) return null;
  const [k, own] = first, oldest = own.map(r => r.priced_at ?? '').sort()[0]!;
  return { text: k === 'now' ? stampOf({ priced_at: oldest }, asOf)! : k, has: r => key(r) === k };
}
/** Beside the heading of such a list. */
export const ListTime = ({ of }: { of: ReturnType<typeof commonTime> }) => of && <span className="at">{of.text}</span>;
/** Under a price in a list, where it is of another time than the list. */
export const PriceTime = ({ row, list, asOf }: { row: Row; list: ReturnType<typeof commonTime>; asOf: string }) => { const text = stampOf(row, asOf); return text !== null && !list?.has(row) && <div className="at">{text}</div>; };
/** Under a price that stands alone. */
export const OnePrice = ({ row, asOf }: { row: Row; asOf: string }) => { const text = stampOf(row, asOf); return text !== null && <div className="at">{text}</div>; };

/** For the figures of a holding. Alpaca gives no time for its own price, so what stands here is when it was asked, and an old price never looks new. */
export const ReadAt = ({ at, asOf }: { at: string; asOf: string }) => at === asOf && <span className="muted at">{`Read at ${ukClock(at)} UK`}</span>;

/** Over figures of an earlier time, when Alpaca didn't answer: of when they are. */
export const FiguresOf = ({ at, asOf }: { at: string; asOf: string }) => at !== asOf && <p className="plain">{`Figures of ${ukWhen(at, asOf).replace('Today', 'today')} UK`}</p>;
