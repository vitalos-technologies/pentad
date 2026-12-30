// The newest price of a name for the app (DAT-014), or its last close where there is none newer.
import { changeBps } from '@pentad/core/discover';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { alpaca } from '../../../../config/providers.json';
import type { Env } from '../env.ts';
import { ProviderClient } from '../providers/client.ts';
import { LatestPrices, type LatestPrice } from '../providers/latest.ts';
import { newYorkClock } from '../providers/zones.ts';
import { usageOf } from '../storage/raw.ts';

/** `day` is the session it is of: New York's date for a share, UTC's for a coin. */
export interface Close { price: string; changeBps: number | null; day: string }
/** `priced_at` is when that price was made. Null: it is the close of `priced_on`. */
export interface Quote { price: string | null; change_bps: number | null; priced_on: string | null; priced_at: string | null }

/** Shared by the requests one Worker answers, so that screens opened one after another ask once a minute. */
const shared = new LatestPrices(() => { throw new Error('the client comes with each question'); });
/**
 * A screen asks only while less than half of Alpaca's day and a third of its minute are used, by whomever and for whatever: a page
 * that opens again and again must never use up what the evening run, the stops and the price alerts live on.
 */
async function roomNow(env: Env): Promise<'some' | 'later' | 'tomorrow'> {
  const { today, lastMinute } = await usageOf(env.DB, 'alpaca', Date.now());
  return today >= alpaca.per_day / 2 ? 'tomorrow' : lastMinute.length < alpaca.per_minute / 3 ? 'some' : 'later';
}
/** `held`: today's share is used up, so no newer price is asked for before tomorrow. */
export interface Newest { prices: ReadonlyMap<string, LatestPrice>; held: boolean }
/** For the screens. A few seconds at most: the closes stand in for what does not come. Only live data has prices of now. */
export async function newestOf(env: Env, symbols: readonly string[]): Promise<Newest> {
  if (env.DATA_SOURCE !== 'live' || !symbols.length) return { prices: new Map(), held: false };
  const room = shared.remembers(symbols) ? 'some' : await roomNow(env);
  if (room !== 'some') return { prices: shared.known(symbols), held: room === 'tomorrow' };
  return { prices: await shared.latest(symbols, () => new ProviderClient(env, { patienceMs: 3000 })), held: false };
}

const DAY = 86_400_000;
/**
 * Whether nothing but a weekend lies between the two days, and for a coin nothing at all. A weekday between them was a session that is
 * missing here, or a holiday: nothing stored tells which, so on the day after a holiday no move is said either.
 */
function isDayBefore(before: string, day: string, coin: boolean): boolean {
  for (let ms = Date.parse(before) + DAY; ms < Date.parse(day); ms += DAY) if (coin || ![0, 6].includes(new Date(ms).getUTCDay())) return false;
  return true;
}

/** `splits`: those listed. From the morning of one until the evening has fetched the past again, the close is of the old shares. */
export function quoteOf(symbol: string, close: Close | undefined, latest: LatestPrice | undefined, splits: readonly { symbol: string; exDate: string }[]): Quote {
  const last: Quote = { price: close?.price ?? null, change_bps: close?.changeBps ?? null, priced_on: close?.day ?? null, priced_at: null };
  if (!latest) return last;
  const coin = symbol.includes('/'), day = coin ? latest.at.slice(0, 10) : newYorkClock(Date.parse(latest.at)).slice(0, 10);
  // Of a day whose close is stored, the close is the last word: trades go on after it, at one small exchange.
  if (close && day <= close.day) return last;
  const near = close && isDayBefore(close.day, day, coin) && !splits.some(s => s.symbol === symbol && s.exDate > close.day && s.exDate <= day), move = near ? changeBps(latest.price, parseDecimal(close.price)) : null;
  return { price: formatDecimal(latest.price), change_bps: move === null ? null : Number(move), priced_on: day, priced_at: latest.at };
}
