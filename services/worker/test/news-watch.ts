// What no evening may do with what the news page fetches for itself (CMP-015, ADR-040): ask Alpaca for its headlines by day, read the copy of what it said, or hold a word of it.
// A copy with a word that stands nowhere else is put where the page keeps it, and whatever goes to a provider or to R2 passes here.
import { KEPT_BY_DAY } from '../src/news/by-day.ts';

export const WORD = 'Zebrafinch';
export class Watch {
  readonly seen: string[] = [];
  readonly RAW: R2Bucket;
  constructor(bucket: R2Bucket) {
    this.RAW = new Proxy(bucket, { get: (t, k) => {
      const own: unknown = Reflect.get(t, k);
      return typeof own !== 'function' ? own : (...a: unknown[]): unknown => { if ([a[0]].flat().some(key => typeof key === 'string' && key.startsWith('news/'))) this.seen.push(`${String(k)} ${String(a[0])}`); return Reflect.apply(own, t, a); };
    } });
  }
  static async plant(bucket: R2Bucket, at: string): Promise<void> {
    await bucket.put(KEPT_BY_DAY, JSON.stringify({ at, tried: at, stories: [{ provider: 'alpaca', providerId: '900000001', kind: 'news', headline: `${WORD} shares fall in one day`, summary: null, source: 'Benzinga', author: null, url: 'https://news.example/x', imageUrl: null, publishedAt: at, updatedAt: null, symbols: ['NOVA'] }] }));
  }
  /** Every text that goes to a model. */
  reads(text: string): void { if (text.includes(WORD)) this.seen.push('a model was told of it'); }
  /** What was seen, the page's own calls, and the tables that hold a word of it. */
  async found(db: D1Database): Promise<string[]> {
    const { results } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>();
    const held = await Promise.all(results.map(async ({ name }) => (JSON.stringify((await db.prepare(`SELECT * FROM "${name}"`).all()).results).includes(WORD) ? [name] : [])));
    const calls = await db.prepare("SELECT DISTINCT endpoint FROM raw_fetches WHERE endpoint = 'alpaca.news_now'").all<{ endpoint: string }>();
    return [...this.seen, ...calls.results.map(c => `called ${c.endpoint}`), ...held.flat()];
  }
}
