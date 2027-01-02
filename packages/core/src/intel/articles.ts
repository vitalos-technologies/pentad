// Alpaca's articles about one name, counted (INT-062). It is for the Owner's screen alone: no reading, sheet, alert or portfolio uses it.
// Pure: the time is handed in. The evening run asks for news once a day, so the count runs back from the last time it asked, and never from now.
import { eventOf, type EventType } from './events.ts';

/** One article, in its newest version. `names`: how many names of the list it is about. */
export interface Article { headline: string; publishedAt: string; names: number }
/** From when to when the news of the name was asked for. Outside of it nobody knows how many articles there were. */
export interface Asked { from: string; to: string }
/** Each figure is null where it isn't known, and 0 only where nothing came. */
export interface ArticleCount {
  /** In the 24 hours and the three days before `until`. `since`: from when on `threeDays` counts, where that is less than three days. */
  day: number | null; threeDays: number | null; since: string | null; until: string | null;
  /** The middle of the days before those 24 hours that are known. */
  usual: number | null; newestAt: string | null;
  /** The kinds of event in the headlines of the three days, the newest first. */
  events: EventType[];
}

const DAY = 86_400_000;
/** An article about more names than this is about the market, and what it tells is no event of one of them. */
const ONE_STORY = 5;

export function countArticles(articles: readonly Article[], asked: readonly Asked[], now: string, { baseline_days, min_days }: { baseline_days: number; min_days: number }): ArticleCount {
  // Stretches that touch are one.
  const known: [from: number, to: number][] = [];
  for (const { from, to } of [...asked].sort((a, b) => Date.parse(a.to) - Date.parse(b.to))) {
    let begin = Date.parse(from);
    while (known.length > 0 && known.at(-1)![1] >= begin) begin = Math.min(begin, known.pop()![0]);
    known.push([begin, Date.parse(to)]);
  }
  const last = known.at(-1), iso = (at: number): string => new Date(at).toISOString();
  // A whole day that nobody asked about: how many came in it isn't known, so neither is any count up to now.
  if (!last || Date.parse(now) - last[1] >= DAY) return { day: null, threeDays: null, since: null, until: last ? iso(last[1]) : null, usual: null, newestAt: null, events: [] };

  const [begin, end] = last, from = Math.max(begin, end - 3 * DAY), all = articles.map(a => ({ ...a, at: Date.parse(a.publishedAt) })).filter(a => a.at <= end).sort((a, b) => b.at - a.at);
  const between = (a: number, b: number): typeof all => all.filter(x => x.at > a && x.at <= b), few = between(from, end);
  const days = Array.from({ length: baseline_days }, (_, k) => [end - (k + 2) * DAY, end - (k + 1) * DAY] as const).filter(([a, b]) => known.some(k => k[0] <= a && b <= k[1])).map(([a, b]) => between(a, b).length).sort((a, b) => a - b), half = days.length >> 1;
  return {
    day: begin <= end - DAY ? between(end - DAY, end).length : null, threeDays: few.length, since: from > end - 3 * DAY ? iso(from) : null, until: iso(end),
    usual: days.length < min_days ? null : days.length % 2 ? days[half]! : (days[half - 1]! + days[half]!) / 2, newestAt: all[0]?.publishedAt ?? null,
    events: [...new Set(few.flatMap(a => (a.names > ONE_STORY ? [] : eventOf(a.headline, []).type ?? [])))],
  };
}
