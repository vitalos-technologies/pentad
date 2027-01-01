// What Pentad did and what is coming: screens 07, 08, 12, 14 and 20.
import { z } from 'zod';
import { Call, bps, cents, envelope, named, runStatus, time, credit, expired_because } from './common.ts';

/** A London day: "2027-01-12". */
export const Day = z.iso.date();
const date = Day;
/** A place inside the app. Never another site. The one encoded character is the slash inside a coin's name: `/asset/BTC%2FUSD`. */
export const place = z.string().regex(/^\/(?!\/)(?:[\w./?=&:~-]|(?<=[A-Z0-9])%2F(?=[A-Z0-9]))*$/);

export const Run = z.strictObject({
  ...envelope, credit,
  next_run_at: time,
  /** Null before the first one. */
  run: z.strictObject({
    id: z.string(), status: runStatus, started_at: time, finished_at: time.nullable(),
    done: z.int().min(0), total: z.int().min(0),
    /** A US holiday: the run covered coins only. */
    coins_only: z.boolean(),
    /** What a degraded or failed run did not do, in words the Owner can read. First, on the latest run, a safety message no phone has. */
    missing: z.array(z.string()),
    /** After a failed run: the last one that was complete. */
    last_good_id: z.string().nullable(),
    timeline: z.array(z.strictObject({ agent: z.enum(['fundamentals', 'sentiment', 'technicals', 'manager', 'risk']), note: z.string(), at: time.nullable(), /** It did all of its work: then the screen needs no words for it (ADR-029). */ well: z.boolean() })),
    proposals: z.array(z.strictObject({ id: z.string(), ...named, side: z.enum(['buy', 'sell']), weight_bps: bps.nullable(), status: z.enum(['awaiting_approval', 'approved', 'blocked', 'skipped', 'expired', 'confirmed', 'failed_recheck', 'closed']), expired_because })),
    /** Why nothing was proposed. */
    no_trade: z.string().nullable(),
  }).nullable(),
});
export type Run = z.infer<typeof Run>;

/** Screen 35. */
export const Schedule = z.strictObject({
  ...envelope,
  /** London's clock: "21:15". */ run_time: z.string().regex(/^\d{2}:\d{2}$/),
  /** The next ones, soonest first: one for each day. `coins`: New York is closed, and `closed` says why. `not_known`: the exchange has not said yet. */
  runs: z.array(z.strictObject({ day: date, at: time, covers: z.enum(['all', 'coins', 'not_known']), closed: z.string().nullable() })),
  /** Weekdays on which New York is closed, soonest first, as published up to `closed_known_until`. */
  closed_days: z.array(z.strictObject({ day: date, name: z.string() })), closed_known_until: date,
  /** The last run that was complete. */
  last_good: z.strictObject({ id: z.string(), at: time }).nullable(),
  /** Days of the last `looked_back_days` whose run was not whole, newest first. Without a list of names (`has_list`) there is nothing to miss. */
  missed: z.array(z.strictObject({ day: date, /** `late`: not finished yet, and the next one is not due. */ what: z.enum(['no_run', 'failed', 'not_whole', 'late', 'not_finished']), run_id: z.string().nullable() })),
  looked_back_days: z.int().min(1), has_list: z.boolean(),
});
export type Schedule = z.infer<typeof Schedule>;

export const ScoreRange = z.enum(['30', '90', 'all']);
export type ScoreRange = z.infer<typeof ScoreRange>;
export const Scorecard = z.strictObject({
  ...envelope, range: ScoreRange,
  /** Null before the trial starts. `note` says why a new segment began. */
  trial: z.strictObject({ week: z.int().min(1), min_weeks: z.int(), max_weeks: z.int(), note: z.string().nullable() }).nullable(),
  /** Over the range. Null: not known yet. Buy and hold is there for every point of the line or for none. */
  pentad_bps: bps.nullable(), benchmark_bps: bps.nullable(),
  equity: z.strictObject({ pentad_cents: z.array(cents), benchmark_cents: z.array(cents) }),
  /** Days of the line that need a word, at the point `at`: money or shares paid in or out, a change nobody can explain, a name that cannot be compared since. `symbol` is USD for money. */
  marks: z.array(z.strictObject({ date, at: z.int().min(0), symbol: z.string(), kind: z.enum(['paid_in', 'paid_out', 'not_explained', 'not_comparable']) })),
  /** Names that buy and hold goes without, because they had no price on the first day. */
  left_out: z.array(z.string()),
  /** Dividends in Pentad's line that the account has not paid, since the segment began. Alpaca's own figure is without them. */
  dividends_added_cents: cents.min(0),
  max_drawdown_bps: bps.max(0).nullable(),
  /** Final grades only. `let_go`: those among them whose prices never came, graded as they last stood or as wrong. */
  calls: z.strictObject({ right: z.int().min(0), total: z.int().min(0), let_go: z.int().min(0) }),
  /** The share of each check's final grades that were right. Null before there are any. */
  accuracy: z.array(z.strictObject({ check: z.enum(['fundamentals', 'sentiment', 'technicals']), pct: z.int().min(0).max(100).nullable(), /** In place of a share, when it never had an opinion. */ says: z.enum(['Not used', 'No data']).nullable(), /** How often it had nothing to judge: those are not graded. */ no_opinion: z.int().min(0) })),
  /** Newest first. The grade so far, and how far the price has moved since the call. */
  recent: z.array(z.strictObject({ id: z.string(), ...named, action: Call, at: time, grade: z.enum(['open', 'right', 'wrong']), move_bps: bps.nullable() })),
});
export type Scorecard = z.infer<typeof Scorecard>;

export const NewsTab = z.enum(['watchlist', 'markets', 'saved']);
export type NewsTab = z.infer<typeof NewsTab>;
export const NewsItem = z.strictObject({
  id: z.string(), ...named, held: z.boolean(),
  kind: z.enum(['company', 'earnings', 'analyst', 'filing', 'economy']), headline: z.string(), published_at: time,
  source: z.string().nullable(),
  /** The story itself. https only. */
  url: z.url({ protocol: /^https$/ }).nullable(),
  /** A picture served by Pentad itself: no other site is ever asked. */
  image: place.nullable(),
  /** The sample's colours; null for a real name, which has its own. */
  colour: z.enum(['blue', 'cyan', 'coral', 'purple']).nullable(),
  /** The check whose fact sheet cited it. */
  used_by: z.enum(['fundamentals', 'sentiment']).nullable(),
  saved: z.boolean(),
});
export type NewsItem = z.infer<typeof NewsItem>;
export const News = z.strictObject({ ...envelope, tab: NewsTab, feature: NewsItem.nullable(), latest: z.array(NewsItem) });
export type News = z.infer<typeof News>;

export const CalendarEvent = z.strictObject({
  id: z.string(), kind: z.enum(['earnings', 'economy', 'company']),
  /** Null when only the day is known. */
  at: time.nullable(),
  title: z.string(), note: z.string(),
  /** Null for an economic release. */
  name: z.strictObject({ ...named, held: z.boolean() }).nullable(),
  reminder: z.boolean(),
});
export type CalendarEvent = z.infer<typeof CalendarEvent>;
export const Calendar = z.strictObject({
  ...envelope,
  /** The day to open on: today, or the first day of the week shown that has events. */
  selected: date,
  /** Monday to Sunday, in London. */
  days: z.array(z.strictObject({ date, events: z.array(CalendarEvent) })).length(7),
  reminders_set: z.int().min(0),
  /** FRED's, when a day it gave is among them. */
  credit,
});
export type Calendar = z.infer<typeof Calendar>;

export const Notification = z.strictObject({
  id: z.string(), category: z.enum(['trades', 'research', 'alerts']),
  kind: z.enum(['proposal', 'blocked', 'filled', 'ended', 'research', 'problem', 'alert', 'reminder', 'safety']),
  title: z.string(), body: z.string(), at: time, unread: z.boolean(),
  /** What it is about. */
  link: place,
  name: z.strictObject(named).nullable(),
  /** A proposal that still waits carries a Review button. */
  review: z.boolean(),
});
export type Notification = z.infer<typeof Notification>;
/** Newest first. */
export const Notifications = z.strictObject({ ...envelope, unread: z.int().min(0), items: z.array(Notification) });
export type Notifications = z.infer<typeof Notifications>;

/** Answers to `POST` and `DELETE /api/news/:id/save` and `/api/reminders/:id`, by the id asked about, and to marking all read. */
export const Marked = z.strictObject({ ...envelope, id: z.string(), on: z.boolean() });
export type Marked = z.infer<typeof Marked>;
export const ReadAll = z.strictObject({ ...envelope, unread: z.literal(0) });
export type ReadAll = z.infer<typeof ReadAll>;

const micro = z.int().min(0);
/** Screen 48 (APP-248). In millionths of a dollar, because a call costs a fraction of a cent. It is Pentad's own count: Anthropic's bill may differ. */
const byAgent = z.strictObject({ fundamentals: micro, sentiment: micro, manager: micro, other: micro });
export const AiUsage = z.strictObject({
  ...envelope,
  /** What a day may cost at most, and from where it is told. */
  limit_micro: micro, tell_micro: micro,
  /** This calendar month so far, over the days that have a count. */
  month: z.strictObject({ from: z.iso.date(), micro, days_counted: z.int().min(0) }),
  /** The last 30 days in London, newest first. */
  days: z.array(z.strictObject({
    date: z.iso.date(),
    /** Null when nothing was counted: that is not the same as no cost. */
    count: z.strictObject({
      micro, calls: z.int().min(0), agents: byAgent,
      /** Calls whose real cost never came. They count at the most they could have cost. */
      at_most: z.int().min(0),
      /** `id` is null for what belongs to no evening run. */
      runs: z.array(z.strictObject({ id: z.string().nullable(), micro, calls: z.int().min(0) })),
    }).nullable(),
  })),
});
export type AiUsage = z.infer<typeof AiUsage>;
