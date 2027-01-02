// Bars within the day, for the lines on the screens and for nothing else (DAT-061). No rule, no agent and no order reads them, and Alpaca
// has them for years: so the call is counted and nothing of its answer is stored, neither in R2 nor in a table.
import { lines as may } from '../../../../config/intelligence.json';
import { BadRow, decimal, isObject, object, rowsOf, time } from './check.ts';
import type { ProviderClient } from './client.ts';

const MINUTE = 60_000;
/** As many names of one question are left out one by one as for the daily bars. */
const MAX_UNKNOWN = 5;

/** `at`: when it began, in ms. */
export interface InnerBar { at: number; open: string; high: string; low: string; close: string; volume: number }
/** `step` in minutes. Only bars that began at `from` or later and were over by `to`. */
export interface Asked { symbols: readonly string[]; coins: boolean; step: number; from: number; to: number }

function bar(item: unknown, { step, from, to }: Asked): InnerBar {
  const b = object(item), at = Date.parse(time(b.t));
  if (at < from || at + step * MINUTE > to) throw new BadRow('not in the time asked for');
  const row = { at, open: decimal(b.o, 'above zero'), high: decimal(b.h, 'above zero'), low: decimal(b.l, 'above zero'), close: decimal(b.c, 'above zero'), volume: Number(decimal(b.v, 'zero or more')) };
  const [open, high, low, close] = [b.o, b.h, b.l, b.c].map(Number) as [number, number, number, number];
  if (high < Math.max(open, close) || low > Math.min(open, close)) throw new BadRow('high and low do not hold the others');
  return row;
}

/** An answer of more than one page would end in the middle of a name: it is none. */
async function read(body: ReadableStream<Uint8Array>, asked: Asked): Promise<Map<string, InnerBar[]>> {
  const text = await new Response(body).text();
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new BadRow('not JSON'); }
  if (!isObject(json) || !isObject(json.bars) || json.next_page_token) throw new BadRow('not the whole answer');
  const known = new Set(asked.symbols), all = new Map<string, InnerBar[]>();
  for (const [symbol, items] of Object.entries(json.bars)) if (known.has(symbol) && Array.isArray(items)) all.set(symbol, rowsOf(items, item => bar(item, asked)).rows.sort((a, b) => a.at - b.at));
  return all;
}

/**
 * One question for all the names, or null when nothing came. Shares come from the full feed, which the free plan gives up to 15 minutes ago, so
 * `to` has to be older than that: of the one exchange that it gives at once many names have only a handful of trades in ten minutes.
 */
export async function innerBars(client: ProviderClient, asked: Asked): Promise<Map<string, InnerBar[]> | null> {
  const { coins, step, from, to } = asked;
  const params = { timeframe: step < 60 ? `${step}Min` : `${step / 60}Hour`, start: new Date(from).toISOString(), end: new Date(to - 1000).toISOString(), limit: '10000', ...(coins ? {} : { feed: 'sip', adjustment: 'all' }) };
  let names = [...asked.symbols];
  for (;;) {
    const got = await client.stream(coins ? 'alpaca.day_coin_bars' : 'alpaca.day_stock_bars', { ...params, symbols: names.join(',') }, body => read(body, asked), { onlyWithin: coins ? may.coin_bars_per_day : may.share_bars_per_day });
    if (got.ok) return got.value;
    const { unknown } = got.drop; // one name that Alpaca does not know must not cost the others their lines
    if (unknown === undefined || names.length === 1 || asked.symbols.length - names.length >= MAX_UNKNOWN) return null;
    names = names.filter(s => s !== unknown);
  }
}
