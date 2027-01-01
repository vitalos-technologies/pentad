// Alpaca's newest headlines between two evenings, for the news page alone (DAT-062, ADR-040): one question about all names, counted under a name of its own, and
// its answer is stored nowhere by the client. What the evening run asks and keeps is in alpaca.ts and knows nothing of this.
import { newsItem, newsSymbol } from './alpaca.ts';
import { BadRow, isObject, orNull, rowsOf } from './check.ts';
import type { ProviderClient } from './client.ts';
import type { NewsItem } from './types.ts';

const MOST_BYTES = 1024 * 1024;
/** The beginning of it, up to a megabyte; the rest isn't fetched. */
export async function beginning(body: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = '', size = 0;
  for await (const piece of body) {
    text += decoder.decode(piece.subarray(0, MOST_BYTES - size), { stream: true });
    size += piece.length;
    if (size >= MOST_BYTES) break; // leaving the loop ends the download
  }
  return text;
}

/** One name that Alpaca doesn't know costs the whole answer. So many are left out, one by one; more than that is not a name's fault. */
const MOST_UNKNOWN = 3;

/** Null when nothing came. `most`: so many such questions in a day. */
export async function newsNow(client: ProviderClient, symbols: readonly string[], start: string, end: string, most: number): Promise<NewsItem[] | null> {
  const ours = new Map(symbols.map(s => [newsSymbol(s), s]));
  let left = [...ours.keys()];
  for (let tries = 0; left.length > 0 && tries <= MOST_UNKNOWN; tries++) {
    const got = await client.stream('alpaca.news_now', { symbols: left.join(','), start, end, sort: 'desc', limit: '50', include_content: 'false' }, async body => {
      const text = await beginning(body), json = orNull(() => { try { return JSON.parse(text) as unknown; } catch { throw new BadRow('not JSON'); } });
      if (!isObject(json) || !Array.isArray(json.news)) throw new BadRow('no news in it');
      return rowsOf(json.news, item => newsItem(item, ours, end)).rows;
    }, { onlyWithin: most });
    if (got.ok) return got.value;
    const { unknown } = got.drop;
    if (unknown === undefined) return null;
    left = left.filter(s => s !== unknown);
  }
  return null;
}
