// Alpaca's headlines by day (DAT-062, ADR-040): the evening run stores what it finds once a day, and between two evenings the news page asks for the newest itself,
// when somebody opens it and no more than once in a quarter of an hour. They are kept in one file that the next answer overwrites, and in no table: the evening's
// news brake and its checks read the tables. A switch of its own: config/news-by-day.json.
import setting from '../../../../config/news-by-day.json';
import type { Env } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import { ProviderClient, type ClientOptions } from '../providers/client.ts';
import { newsNow } from '../providers/news-now.ts';
import type { NewsItem } from '../providers/types.ts';
import { room } from '../routes/quotes.ts';
import { askOnce, screenFile } from '../storage/screen-files.ts';

export const KEPT_BY_DAY = 'news/alpaca.json';
const MINUTE = 60_000, AGAIN = setting.every_minutes * MINUTE;
/** By then the evening run has stored it. */
const OLDEST = 24 * 60 * MINUTE, MOST = 300, PATIENCE_MS = 6000;

/** `at`: when `stories` came. `tried`: when Alpaca was asked last. */
interface Copy { at: string | null; tried: string; stories: NewsItem[] }
export interface ByDay { waits: boolean; at: string | null; state: 'ok' | 'old' | 'silent'; stories: NewsItem[] }

/** No more of a story than the page shows. */
const shown = (n: NewsItem): NewsItem => ({ ...n, summary: null, author: null, imageUrl: null, updatedAt: null });

/** Null while it is switched off. */
export async function byDay(env: Env, symbols: readonly string[], now: number, { client = {}, alpaca: on = setting.on }: { client?: ClientOptions; alpaca?: boolean } = {}): Promise<ByDay | null> {
  if (!on) return null;
  const at = new Date(now).toISOString(), from = new Date(now - OLDEST).toISOString();
  let kept = await screenFile<Copy>(env.RAW, KEPT_BY_DAY);
  const asks = symbols.length > 0 && (!kept || now - Date.parse(kept.tried) >= AGAIN) && (env.DATA_SOURCE === 'live' || client.transport !== undefined), waits = asks && await mustWait(env.DB, now);
  // What Alpaca allows is the evening run's first, and the stops' and the prices'.
  if (asks && !waits && (await room(env)).now) {
    const before = kept;
    kept = await askOnce<Copy>(env.RAW, KEPT_BY_DAY, now, before, f => f.at !== null, async () => {
      const got = await newsNow(new ProviderClient(env, { patienceMs: PATIENCE_MS, ...client }), symbols, from, at, setting.calls_per_day), seen = new Set(got?.map(n => n.providerId)), old = (before?.stories ?? []).filter(n => n.publishedAt >= from);
      return got ? { at, tried: at, stories: [...got.map(shown), ...old.filter(n => !seen.has(n.providerId))].slice(0, MOST) } : { at: before?.at ?? null, tried: at, stories: old };
    });
  }
  if (!kept || kept.at === null || kept.at < from) return { waits, at: null, state: 'silent', stories: [] };
  // No room, or no answer: what there is, with its time.
  return { waits, at: kept.at, state: now - Date.parse(kept.at) < AGAIN ? 'ok' : 'old', stories: kept.stories.filter(n => n.publishedAt >= from) };
}
