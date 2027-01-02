// Screens 07, 08, 12, 14 and 20 from the mockup's sample data.
import charts from './fixtures/charts.json' with { type: 'json' };
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Calendar, CalendarEvent, Marked, News, NewsItem, NewsTab, Notification, Notifications, ReadAll, Run, Schedule, Scorecard, ScoreRange } from './schemas/index.ts';
import { bps, callOf, envelope, named, type Mode } from './demo-common.ts';

const DAY = 86_400_000;
const NOW = Date.parse(demo.meta.as_of);
const held = new Set(demo.portfolio.holdings.map(h => h.symbol));
/** A time on 28 Dec, the day of the sample's run. London is on UTC then, and in January. */
const today = (clock: string): string => `2026-12-28T${clock}:00Z`;
const december = (label: string): string => `2026-12-${Number.parseInt(label, 10)}T21:00:00Z`;

/** Screen 14, by "latest" or its own id. */
export function demoRun(mode: Mode, id: string): Run | null {
  if (id !== 'latest' && id !== 'demo') return null;
  const r = demo.run;
  return {
    ...envelope(mode), credit: null, next_run_at: '2026-12-29T21:15:00Z',
    run: {
      id: 'demo', status: r.status as 'complete', started_at: today('21:15'), finished_at: demo.meta.as_of, done: r.researched.done, total: r.researched.total,
      coins_only: false, missing: [], last_good_id: null, no_trade: null,
      timeline: r.timeline.map(t => ({ agent: t.agent as 'risk', note: t.note, at: today(t.time), well: true })),
      proposals: demo.proposals.filter(p => p.status === 'awaiting_approval').map(p => ({ id: p.id, ...named(p.symbol), side: p.side as 'buy', weight_bps: bps(p.weight_pct), status: 'awaiting_approval' as const, expired_because: null })),
    },
  };
}

/** Screen 35: the week after the sample's run. */
export function demoSchedule(mode: Mode): Schedule {
  const runs = Array.from({ length: 7 }, (_, k): Schedule['runs'][number] => {
    const day = new Date(NOW + (k + 1) * DAY).toISOString().slice(0, 10), closed = day === '2027-01-01' ? "New Year's Day" : [0, 6].includes(new Date(day).getUTCDay()) ? 'Weekend' : null;
    return { day, at: `${day}T21:15:00Z`, covers: closed ? 'coins' : 'all', closed };
  });
  return {
    ...envelope(mode), run_time: '21:15', runs, closed_days: [{ day: '2027-01-01', name: "New Year's Day" }, { day: '2027-01-18', name: 'Martin Luther King Jr. Day' }, { day: '2027-02-15', name: "Washington's Birthday" }],
    closed_known_until: '2028-12-31', last_good: { id: 'demo', at: demo.meta.as_of }, missed: [], looked_back_days: 14, has_list: true,
  };
}

/** Screen 20. The mockup draws All; a shorter range is the end of the same lines, measured from its own start. */
export function demoScorecard(mode: Mode, range: ScoreRange): Scorecard {
  const s = demo.scorecard;
  const part = (line: readonly string[]): number[] => line.slice(-Math.ceil(line.length * (range === '30' ? 0.7 : 1))).map(v => Math.round(Number(v) * 100));
  const pentad = part(charts.score_pentad), benchmark = part(charts.score_benchmark);
  const since = (line: readonly number[]): number => Math.round((line.at(-1)! / line[0]! - 1) * 10_000);
  return {
    ...envelope(mode), range, trial: { week: s.weeks, min_weeks: 8, max_weeks: 12, note: null },
    pentad_bps: since(pentad), benchmark_bps: since(benchmark), equity: { pentad_cents: pentad, benchmark_cents: benchmark }, marks: [], left_out: [], dividends_added_cents: 0, max_drawdown_bps: bps(s.max_drawdown_pct),
    calls: { right: s.calls_correct, total: s.calls_total, let_go: 0 }, accuracy: s.accuracy.map(a => ({ check: a.key as 'sentiment', pct: a.pct, says: null, no_opinion: 0 })),
    recent: s.recent.map((c, k) => {
      const [, way, size] = /^(fell|rose) ([\d.]+)%$/.exec(c.move ?? '') ?? [];
      return { id: `call_demo_${k}`, ...named(c.symbol), action: callOf(c.title.split(' ')[0]!), at: december(c.date), grade: c.grade as 'open', move_bps: way ? bps(Number(size)) * (way === 'fell' ? -1 : 1) : null };
    }),
  };
}

const { feature, latest } = demo.news;
const story = (id: string, n: { symbol: string; age: string; headline: string; image: string }, more: Pick<NewsItem, 'colour' | 'used_by' | 'saved'>): NewsItem => ({
  id, ...named(n.symbol), held: held.has(n.symbol), kind: 'company', headline: n.headline, published_at: new Date(NOW - Number.parseInt(n.age, 10) * 3_600_000).toISOString(), source: null, url: null, image: `/sample/${n.image}`, ...more,
});
/** Screen 07. Nothing is saved in the sample. */
export const demoNews = (mode: Mode, tab: NewsTab): News => ({
  ...envelope(mode), tab,
  feature: tab === 'saved' ? null : story('news_demo_0', { ...feature, headline: feature.headline.replace('guidance as', 'guidance\nas') }, // broken where the mockup breaks it
     { colour: 'purple', used_by: 'fundamentals', saved: feature.saved }),
  latest: tab === 'saved' ? [] : latest.map((n, k) => story(`news_demo_${k + 1}`, n, { colour: n.color as 'blue', used_by: null, saved: false })),
});

const WEEK = '2027-01-11';
const mondayOf = (day: string): number => { const t = Date.parse(`${day}T00:00:00Z`); return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY; };
const event = (day: string, k: number, e: (typeof demo.calendar.days)[number]['events'][number]): CalendarEvent => ({
  id: `event_demo_${day}_${k}`, kind: e.kind as 'economy', at: `${day}T${e.time}:00Z`, title: e.title, note: e.note, reminder: e.reminder,
  name: 'symbol' in e && e.symbol ? { ...named(e.symbol), held: held.has(e.symbol) } : null,
});
/** Screen 08: the mockup's week, or an empty one for any other. */
export function demoCalendar(mode: Mode, week?: string): Calendar {
  const start = mondayOf(week ?? WEEK), own = start === Date.parse(`${WEEK}T00:00:00Z`);
  const days = Array.from({ length: 7 }, (_, k) => {
    const date = new Date(start + k * DAY).toISOString().slice(0, 10);
    const listed = own ? demo.calendar.days.find(d => Number.parseInt(d.label.split(', ')[1]!, 10) === Number(date.slice(8))) : undefined;
    return { date, events: (listed?.events ?? []).map((e, n) => event(date, n, e)) };
  });
  return { ...envelope(mode), selected: days.find(d => d.events.length)?.date ?? days[0]!.date, days, reminders_set: demo.calendar.reminders_set, credit: null };
}

const KINDS: Record<string, Pick<Notification, 'kind' | 'category'> & { link: (symbol: string) => string }> = {
  proposal: { kind: 'proposal', category: 'trades', link: () => '/proposals' }, research: { kind: 'research', category: 'research', link: () => '/runs/latest' },
  alert: { kind: 'alert', category: 'alerts', link: () => '/asset/NOVA' }, fill: { kind: 'filled', category: 'trades', link: () => '/orders' }, blocked: { kind: 'blocked', category: 'trades', link: () => '/proposals/prop_demo_orbt/risk' },
};
/** Screen 12. */
export function demoNotifications(mode: Mode): Notifications {
  const { unread, today: now, earlier } = demo.notifications;
  const all: { kind: string; title: string; note: string; time: string; unread?: boolean; symbol?: string; action?: string }[] = [...now, ...earlier];
  return {
    ...envelope(mode), unread,
    items: all.map((n, k) => {
      const { kind, category, link } = KINDS[n.kind]!;
      return { id: `note_demo_${k}`, kind, category, title: n.title, body: n.note, at: n.time.includes(':') ? today(n.time) : december(n.time), unread: n.unread ?? false, link: link(n.symbol ?? ''), name: n.symbol ? named(n.symbol) : null, review: n.action === 'Review' };
    }),
  };
}
export const demoReadAll = (mode: Mode): ReadAll => ({ ...envelope(mode), unread: 0 });

const IDS = new Set([...[0, 1, 2, 3].map(k => `news_demo_${k}`), ...demoCalendar('paper').days.flatMap(d => d.events.map(e => e.id))]);
export const demoMark = (on: boolean) => (mode: Mode, id: string): Marked | null => (IDS.has(id) ? { ...envelope(mode), id, on } : null);
