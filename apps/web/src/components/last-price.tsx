import type { Asset } from '@pentad/shared/schemas';
import { price, signedPct, ukClock, ukDay } from '@pentad/core/format';
import { tone } from './parts.tsx';

type Quote = Pick<Asset, 'price' | 'change_bps' | 'priced_on' | 'priced_at' | 'as_of'>;
/** Noon, so that the day is the same one in London. */
const dayOf = ({ priced_on, priced_at, as_of }: Quote): string | null => (priced_at !== null ? `${ukDay(priced_at, as_of) === ukDay(as_of, as_of) ? 'at' : `on ${ukDay(priced_at, as_of)},`} ${ukClock(priced_at)} UK` : priced_on === null ? null : priced_on === as_of.slice(0, 10) ? 'today' : `on ${ukDay(`${priced_on}T12:00:00Z`, as_of)}`);

/** "$412.60, +1.8% today", or "+1.8% on 28 Dec" when the last close is of an earlier day, or "+1.8% at 18:43 UK" for a price of now. */
export const priceWords = (q: Quote): string => (q.price === null ? 'no price yet' : `${price(q.price)}${q.change_bps === null ? '' : `, ${signedPct(BigInt(q.change_bps), 1)} ${dayOf(q)}`}`);

export const LastPrice = ({ quote, look, tight = false }: { quote: Quote; look: 'small' | 'xs'; tight?: boolean }) => (
  <div className={`priceline${tight ? ' tight' : ''}`}>
    {quote.price === null ? <b className="muted">No price yet</b> : <span className={`hero ${look}`}>{price(quote.price)}</span>}
    {quote.price !== null && (quote.change_bps === null ? <b className="muted">{dayOf(quote)}</b> : <b className={tone(quote.change_bps)}>{`${signedPct(BigInt(quote.change_bps), 1)} ${dayOf(quote)}`}</b>)}
  </div>
);
