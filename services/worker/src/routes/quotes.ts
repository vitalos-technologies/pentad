// The newest price of a name for the app (DAT-014), or its last close where there is none newer.
import type { Context } from 'hono';
import { newYorkEnds, newYorkTrades } from '@pentad/shared/new-york';
import { changeBps } from '@pentad/core/discover';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import market from '../../../../config/market-days.json';
import { alpaca } from '../../../../config/providers.json';
import type { Env } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import { ProviderClient } from '../providers/client.ts';
import { LatestPrices, type Keep, type LatestPrice } from '../providers/latest.ts';
import { fromNewYork, newYorkClock } from '../providers/zones.ts';
import { usageOf } from '../storage/raw.ts';

/** `day` is the session it is of: New York's date for a share, UTC's for a coin. */
export interface Close { price: string; changeBps: number | null; day: string }
/** `priced_at` is when that price was made. Null: it is the close of `priced_on`. */
export interface Quote { price: string | null; change_bps: number | null; priced_on: string | null; priced_at: string | null }

const DAY = 86_400_000;
/** Shared by the requests one Worker answers, so that screens opened one after another ask once a minute. */
const shared = new LatestPrices(() => { throw new Error('the client comes with each question'); });
/** Calls kept for the evening run, the stops and the price alerts over a whole day, and for the last minutes of one (the sum is in docs/60). */
const OTHERS = 3500, LAST = 200;
/** How much of Alpaca's day may be used, by whomever, for a screen to ask still. It grows with the day, so that what the others need for the rest of it always stays. */
export const screensMay = (now: number): number => alpaca.per_day - Math.max(LAST, OTHERS * (1 - (now % DAY) / DAY));
/**
 * Whether a screen may ask: within that, and while a third of the minute is unused. A page that opens again and again must never use
 * up what the others live on.
 */
export async function room(env: Env): Promise<{ now: boolean; day: boolean }> {
  const now = Date.now(), { today, lastMinute } = await usageOf(env.DB, 'alpaca', now), day = today < screensMay(now);
  return { day, now: day && lastMinute.length < alpaca.per_minute / 3 };
}
const MINUTE_MS = 60_000;
/** The moment New York last closed. */
function lastClose(now: number): number {
  for (let ms = Date.parse(newYorkClock(now).slice(0, 10)); ; ms -= DAY) {
    const day = new Date(ms).toISOString().slice(0, 10), ends = newYorkEnds(day), at = ends === null ? Infinity : Date.parse(fromNewYork(day, ends));
    if (at <= now) return at;
  }
}
/**
 * What the app's timer reads by itself, all day long, is asked for only where prices move: coins every five minutes, and shares by the minute from
 * New York's opening to its close, and once more after it, for the day's last price (APP-018). A share that is not known here at all is asked for once.
 */
export const byItself = (now: number): Keep => { const shares = newYorkTrades(now) ? MINUTE_MS : now - lastClose(now); return s => (s.includes('/') ? 5 * MINUTE_MS : shares); };

/** What was asked for a screen within a quarter of an hour. Nothing is asked here. */
export const knownOf = (symbols: readonly string[]): ReadonlyMap<string, LatestPrice> => shared.known(symbols, () => 15 * MINUTE_MS);

/** `asked` goes into the answer: it says so when no newer price may be asked for. */
export interface Newest { prices: ReadonlyMap<string, LatestPrice>; asked: { no_newer_prices?: true } }
/** As long as the evening has its time to itself, and a little more. */
const EVENING_MS = 3 * 3_600_000;
/**
 * For the screens. A few seconds at most: the closes stand in for what does not come. Only live data has prices of now. `wholeList`: Discover and All
 * stocks ask for every name, so in the evening run's time they make do with what was last known. Nothing that an order, an approval or a stop rests on is read here.
 */
export async function newestOf(c: Context<{ Bindings: Env }>, symbols: readonly string[], { wholeList = false } = {}): Promise<Newest> {
  const { env, req } = c;
  if (env.DATA_SOURCE !== 'live' || !symbols.length) return { prices: new Map(), asked: {} };
  // Only the app's own reads say 0. What the Owner does, and an older app, gets prices of this minute.
  const keep = req.header('pentad-visible') === '0' ? byItself(Date.now()) : () => MINUTE_MS;
  if (!shared.remembers(symbols, keep)) {
    if (wholeList && await mustWait(env.DB, Date.now())) return { prices: shared.known(symbols, () => EVENING_MS), asked: {} };
    const has = await room(env);
    if (!has.now) return { prices: shared.known(symbols, keep), asked: has.day ? {} : { no_newer_prices: true } };
  }
  return { prices: await shared.latest(symbols, () => new ProviderClient(env, { patienceMs: 3000 }), keep), asked: {} };
}

/**
 * Whether nothing but a weekend or a holiday of the exchange (config/market-days.json) lies between the two days, and for a coin nothing at all. Any
 * other weekday between them was a session that is missing here, and then no move is said.
 */
function isDayBefore(before: string, day: string, coin: boolean): boolean {
  for (let ms = Date.parse(before) + DAY; ms < Date.parse(day); ms += DAY) if (coin || (![0, 6].includes(new Date(ms).getUTCDay()) && !Object.hasOwn(market.closed, new Date(ms).toISOString().slice(0, 10)))) return false;
  return true;
}

/** New York's day for a share, UTC's for a coin. */
const dayOf = (symbol: string, at: string): string => (symbol.includes('/') ? at : newYorkClock(Date.parse(at))).slice(0, 10);
type Splits = readonly { symbol: string; exDate: string }[];
const splitBetween = (symbol: string, from: string, to: string, splits: Splits): boolean => splits.some(s => s.symbol === symbol && s.exDate > from && s.exDate <= to);
/** The newest price as one more day after the last close, for a list that is ranked by it (APP-303). Null: there is none of a later day, or the close is of the shares before a split. `next`: no day is missing between. */
export function newerThan(symbol: string, day: string, latest: LatestPrice | undefined, splits: Splits): { price: bigint; day: string; at: string; next: boolean } | null {
  const of = latest && dayOf(symbol, latest.at);
  return !of || of <= day || splitBetween(symbol, day, of, splits) ? null : { price: latest.price, day: of, at: latest.at, next: isDayBefore(day, of, symbol.includes('/')) };
}

/** `splits`: those listed. From the morning of one until the evening has fetched the past again, the close is of the old shares. */
export function quoteOf(symbol: string, close: Close | undefined, latest: LatestPrice | undefined, splits: Splits): Quote {
  const last: Quote = { price: close?.price ?? null, change_bps: close?.changeBps ?? null, priced_on: close?.day ?? null, priced_at: null };
  if (!latest) return last;
  const day = dayOf(symbol, latest.at);
  // Of a day whose close is stored, the close is the last word: trades go on after it, at one small exchange.
  if (close && day <= close.day) return last;
  const near = close && isDayBefore(close.day, day, symbol.includes('/')) && !splitBetween(symbol, close.day, day, splits), move = near ? changeBps(latest.price, parseDecimal(close.price)) : null;
  return { price: formatDecimal(latest.price), change_bps: move === null ? null : Number(move), priced_on: day, priced_at: latest.at };
}
