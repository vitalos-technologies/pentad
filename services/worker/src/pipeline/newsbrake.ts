// The news brake (ADR-023): which names may not be bought for a few days because of a headline about them. Code reads the headlines and no
// model does. Stories of every outlet count, also those of none of the trusted newsrooms: this can only stop a buy.
import entities from '../../../../config/entities.json';
import { londonDate } from '@pentad/core/days';
import { NEWS_NOT_READ, OLDER_NEWS_NOT_READ } from '@pentad/core/events';
import { newsStop } from '@pentad/core/newsstop';
import type { TradingRules } from '@pentad/core/rules';
import { poses } from '../agents/build.ts';
import { OURS, named, namesOf } from '../agents/themes.ts';
import { newsLeft, unreadBack } from '../run/record.ts';
import { newsAsOf, type StoredNews } from '../storage/news.ts';
import { companyNames } from '../storage/universe.ts';
import type { Run } from './run.ts';

const everyday = new Map(entities.names.flatMap(e => [...new Set([e.symbol, ...e.tickers])].map(ticker => [ticker, e] as const)));
const anyOf = (words: readonly string[], flags: string): RegExp => new RegExp(`(?<![\\w-])(?:${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`, flags);
/** By the name everybody uses, which is often not the one on the list. One that is a word as well ("strict") counts as a name is written, and not where the list of its other meanings fits. */
function called(headline: string, symbol: string): boolean {
  const e = everyday.get(symbol);
  if (!e) return false;
  return anyOf([e.name, ...e.names, ...e.unclear, ...e.legal], e.strict ? '' : 'i').test(headline) && !(e.strict && e.never.length > 0 && anyOf(e.never, 'i').test(headline));
}
/** A story is filed under many names, and ours are only some of them, so it is about those its headline names. */
const about = (n: StoredNews, name: string): boolean => named(n.headline, namesOf({ name, symbol: n.symbol })).includes(OURS) || called(n.headline, n.symbol);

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

/**
 * Why these names may not be bought this evening although no headline says so: a name whose own news did not all come, or every name when nobody's
 * came; and a share that came to the list and whose older headlines are not read since. The very first list waits for no older ones.
 */
export async function newsNotRead(db: D1Database, run: Pick<Run, 'runId' | 'asOf' | 'londonDate'>, symbols: readonly string[]): Promise<Map<string, string>> {
  const [left, older] = await Promise.all([newsLeft(db, run.runId), unreadBack(db, symbols.filter(s => !s.includes('/')), run.londonDate, run.asOf)]), unread = new Set(older.unread.filter(s => older.later.has(s)));
  return new Map(symbols.flatMap(s => {
    const why = left === null || left.has(s) ? NEWS_NOT_READ : unread.has(s) ? OLDER_NEWS_NOT_READ : null;
    return why === null ? [] : [[s, why] as const];
  }));
}
