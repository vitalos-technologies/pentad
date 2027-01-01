// The news brake (ADR-023): which names may not be bought for a few days because of a headline about them. Code reads the headlines and no
// model does. Stories of every outlet count, also those of none of the trusted newsrooms: this can only stop a buy.
import { londonDate } from '@pentad/core/days';
import { newsStop } from '@pentad/core/newsstop';
import type { TradingRules } from '@pentad/core/rules';
import { poses } from '../agents/build.ts';
import { OURS, named, namesOf } from '../agents/themes.ts';
import { newsAsOf, type StoredNews } from '../storage/news.ts';
import { companyNames } from '../storage/universe.ts';

/** A story is filed under many names, and ours are only some of them, so it is about those its headline names. */
const about = (n: StoredNews, name: string): boolean => named(n.headline, namesOf({ name, symbol: n.symbol })).includes(OURS);

/** Why each of these names may not be bought now; a name that isn't in the answer may. Filings at the SEC have a stop of their own (ADR-024). */
export async function newsStops(db: D1Database, symbols: readonly string[], rules: Pick<TradingRules, 'newsStop'>, now: string): Promise<Map<string, string>> {
  const since = new Date(Date.parse(now) - (Math.max(...Object.values(rules.newsStop.days)) + 1) * 86_400_000).toISOString();
  const [stories, names] = await Promise.all([newsAsOf(db, symbols, since, now), companyNames(db, symbols, londonDate(now))]);
  return new Map(symbols.flatMap(symbol => {
    const own = stories.filter(n => n.symbol === symbol && n.provider !== 'sec' && !poses(n) && about(n, names.get(symbol) ?? symbol));
    const why = newsStop(own.map(n => ({ text: n.headline, publishedAt: n.publishedAt })), rules.newsStop, now);
    return why === null ? [] : [[symbol, why] as const];
  }));
}
