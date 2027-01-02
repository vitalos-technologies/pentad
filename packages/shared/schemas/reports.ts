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
/** The Owner's own trades by hand, over the whole trial whatever the range (ADR-036, rule 18). They are no calls: nothing here is a grade or a share that was right. */
export const OwnTrades = z.strictObject({
  /** Own orders that filled, in whole or in part. `sales_of_agents`: of the sales, those of what the agents had bought. Their gain is the agents' and not in here. */
  buys: z.int().min(0), sales: z.int().min(0), sales_of_agents: z.int().min(0),
  /** What became of the own buys. `closed`: nothing is held any more and the outcome is known, whoever sold. `with_gain` of those brought more than they cost, and `gain_cents` is all of them together, null while there is none. */
  held: z.int().min(0), closed: z.int().min(0), with_gain: z.int().min(0), gain_cents: cents.nullable(),
  /** The records don't tell how it ended. Never zero, never a loss. */
  not_known: z.int().min(0),
});
export type OwnTrades = z.infer<typeof OwnTrades>;
export const Scorecard = z.strictObject({
  ...envelope, range: ScoreRange,
  /** Null before the trial starts. `note` says why a new segment began. */
  trial: z.strictObject({ week: z.int().min(1), min_weeks: z.int(), max_weeks: z.int(), note: z.string().nullable() }).nullable(),
  /** Over the range. Null: not known yet. Buy and hold is there for every point of the line or for none. */
  pentad_bps: bps.nullable(), benchmark_bps: bps.nullable(),
  equity: z.strictObject({ days: z.array(z.iso.date()), pentad_cents: z.array(cents), benchmark_cents: z.array(cents) }),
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
  /** Null: no order by hand has filled yet, and then there is no heading. */
  own: OwnTrades.nullable(),
});
export type Scorecard = z.infer<typeof Scorecard>;

/** A section of the news page: `all`, `names`, `crypto`, `saved`, or the id of an outlet. */
export const NewsTab = z.string().regex(/^[a-z][a-z0-9-]{1,19}$/);
export type NewsTab = z.infer<typeof NewsTab>;
/** One story, whoever tells it. */
export const NewsItem = z.strictObject({
  id: z.string(),
  /** `outlet`: from an outlet's own feed. `article`: Pentad's own, of which there are none yet. The others came with the evening run. */
  kind: z.enum(['article', 'outlet', 'company', 'earnings', 'analyst', 'filing', 'economy']),
  /** Who tells it, by name, its section when it is one of the outlets, and the other outlets that tell the same. */
  source: z.string().nullable(), outlet: z.string().nullable(), also: z.array(z.string()),
  /** Whom it names. `mine`: held, on the watchlist, or with a proposal that waits. `colour`: the sample's; null for a real name, which has its own. `change_bps`: its move of today, null while none is known. */
  names: z.array(z.strictObject({ ...named, held: z.boolean(), mine: z.boolean(), colour: z.enum(['blue', 'cyan', 'coral', 'purple']).nullable(), change_bps: z.int().nullable() })),
  /** Null when its outlet doesn't say. */
  published_at: time.nullable(),
  headline: z.string(),
  /** What an article of Pentad's own says below its headline. An outlet's own words end with its headline (CMP-015). */
  standfirst: z.string().nullable(),
  /** The story itself: outside the app, https only, or for an article a place inside it. */
  url: z.url({ protocol: /^https$/ }).nullable(), page: place.nullable(),
  /** A picture served by Pentad itself: no other site is ever asked. Never an outlet's. */
  image: place.nullable(),
  /** The check whose fact sheet cited it. */
  used_by: z.enum(['fundamentals', 'sentiment']).nullable(),
  /** Pentad's own reading of the one stock it is about, as it is stored, and when it was worked out. It is the stock's and never this story's. Said once for each stock. */
  reading: z.strictObject({ value: z.number(), at: time }).nullable(),
  /** Null when it can't be saved: only what came with the evening run is kept. */
  saved: z.boolean().nullable(),
});
export type NewsItem = z.infer<typeof NewsItem>;
export const NewsOutlet = z.strictObject({
  id: NewsTab, name: z.string(),
  /** What is drawn where a picture would be: never its logo. */
  initials: z.string().min(1).max(4), cover: z.enum(['navy', 'wine', 'pine', 'plum', 'slate', 'rust', 'teal', 'ink']),
  site: z.url({ protocol: /^https$/ }).nullable(),
  /** When its stories came. `old`: it didn't answer the last time, and these are from before. One that has none isn't here. */
  at: time, state: z.enum(['ok', 'old']),
});
export type NewsOutlet = z.infer<typeof NewsOutlet>;
export const NewsEdition = z.strictObject({
  lead: NewsItem.nullable(), top: z.array(NewsItem), yours: z.array(NewsItem), latest: z.array(NewsItem),
  /** A block for each outlet: one story, the next ones, and how many there are in all. */
  outlets: z.array(z.strictObject({ id: NewsTab, first: NewsItem, next: z.array(NewsItem), total: z.int().min(1) })),
});
export type NewsEdition = z.infer<typeof NewsEdition>;
export const News = z.strictObject({
  ...envelope, tab: NewsTab,
  /** Nobody is asked now: the evening run comes first. */
  waits: z.boolean(),
  /** Alpaca's newest headlines since the evening, as for an outlet, or `silent`. Null: it is asked in the evening alone. */
  alpaca: z.strictObject({ at: time.nullable(), state: z.enum(['ok', 'old', 'silent']) }).nullable(),
  /** The sections that have something in them, beside the outlets' own. */
  sections: z.array(z.enum(['names', 'crypto'])), outlets: z.array(NewsOutlet),
  /** On `all` alone. Every other section is a list. */
  edition: NewsEdition.nullable(), list: z.array(NewsItem),
  /** Of the readings that stand beside stories. */
  credit,
});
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
