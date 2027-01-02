// What the evening runs stored of Alpaca's news about one name, for the count on that name's Intelligence screen and nothing else (INT-062).
import type { Article, Asked } from '@pentad/core/intel/articles';
import { LONGEST_STOP_MS, NEWS_LEFT, NEWS_READ } from '../run/record.ts';
import { instant } from './asof.ts';
import { noteSlow } from './write.ts';

/** Benzinga's articles that name it, each once, in the newest version that was fetched at or before `asOf`. */
export async function articlesAsOf(db: D1Database, symbol: string, since: string, asOf: string): Promise<(Article & { fetchedAt: string })[]> {
  const sql = `SELECT n.headline, n.published_at AS publishedAt, n.fetched_at AS fetchedAt, (SELECT COUNT(*) FROM news_symbols o WHERE o.news_id = n.id) AS names
    FROM news_symbols s JOIN news_items n ON n.id = s.news_id
    WHERE s.symbol = ?1 AND n.provider = 'alpaca' AND lower(trim(n.source)) = 'benzinga' AND n.published_at >= ?2 AND n.published_at <= ?3 AND n.fetched_at <= ?3
      AND NOT EXISTS (SELECT 1 FROM news_items v WHERE v.provider = n.provider AND v.provider_id = n.provider_id AND v.fetched_at <= ?3 AND v.fetched_at > n.fetched_at)
    ORDER BY n.published_at DESC, n.id`;
  const { results, meta } = await db.prepare(sql).bind(symbol, instant(since), instant(asOf)).all<Article & { fetchedAt: string }>();
  noteSlow(sql, meta.duration);
  return results;
}

const HOUR = 3_600_000, DAY = 24 * HOUR;
interface Evening { at: string; whole: boolean; left: boolean; listed: boolean; noCoins: boolean; older: boolean }
/**
 * The stretches of time of which an evening run that had ended at `asOf` stored all the news about this name: each from where `newsSince` (run/record.ts)
 * let it begin. An evening that left the name's news out, or that didn't ask about it, is none. Nor is one without a word of any coin, for a coin.
 */
export async function newsAskedAsOf(db: D1Database, accountId: string, symbol: string, asOf: string): Promise<Asked[]> {
  const sql = `SELECT r.id AS run, j.step, j.ok, j.started_at AS at, COALESCE(j.note, '') AS note, (EXISTS (SELECT 1 FROM universe_members m WHERE m.symbol = ?2 AND m.universe_version = r.universe_version)
      OR EXISTS (SELECT 1 FROM verdicts v WHERE v.run_id = r.id AND v.symbol = ?2)) AS listed
    FROM runs r JOIN job_runs j ON j.run_id = r.id WHERE r.account_id = ?1 AND j.step IN ('news', 'news again', ?4, ?5) AND j.finished_at <= ?3`;
  const { results, meta } = await db.prepare(sql).bind(accountId, symbol, instant(asOf), NEWS_READ, NEWS_LEFT).all<{ run: string; step: string; ok: number; at: string; note: string; listed: number }>();
  noteSlow(sql, meta.duration);
  const evenings: Evening[] = [];
  for (const run of new Set(results.map(r => r.run))) {
    const rows = results.filter(r => r.run === run);
    // An evening from before RULES 8 has only the row of its step, and news that wasn't whole was then whole for nobody.
    const read = rows.find(r => r.step === NEWS_READ), step = rows.find(r => r.step === 'news' && r.ok === 1), own = read ?? step;
    if (own) evenings.push({
      at: own.at, older: !read, listed: own.listed === 1, whole: read !== undefined || !own.note.includes('not whole'), noCoins: rows.some(r => r.note.includes('NO NEWS OF ANY COIN')),
      left: rows.some(r => (r.step === NEWS_READ || r.step === NEWS_LEFT) && r.note.split(' ').includes(symbol)),
    });
  }
  evenings.sort((a, b) => (a.at < b.at ? -1 : 1));
  return evenings.flatMap((e, k) => {
    if (!e.listed || !e.whole || e.left || (e.noCoins && symbol.includes('/'))) return [];
    const at = Date.parse(e.at), before = evenings.slice(0, k).filter(x => Date.parse(x.at) >= at - LONGEST_STOP_MS), last = before.filter(x => !x.left).at(-1);
    const from = last ? Math.max(Date.parse(last.at) - HOUR, at - (e.older ? 7 * DAY : LONGEST_STOP_MS)) : at - (before.length ? LONGEST_STOP_MS : 3 * DAY);
    return [{ from: new Date(from).toISOString(), to: e.at }];
  });
}
