// Names, charts, the watchlist and price alerts: screens 05, 06, 09, 10 and 11.
import { z } from 'zod';
import { Against, Call, ChartRange, bps, cents, decimal, envelope, named, time, credit, askedOut } from './common.ts';
import { ArticleCard } from './newsroom.ts';

const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9./-]{0,14}$/);
const quote = { price: decimal, change_bps: bps };
/** One name's newest price and the day it is of. `priced_at` is when it was made, or null for a day's close. Null: not known, for example before its prices were collected. */
const lastClose = { price: decimal.nullable(), change_bps: bps.nullable(), priced_on: z.iso.date().nullable(), priced_at: time.nullable() };

/** One check's verdict in words, written by code from the stored verdict. */
export const Verdict = z.strictObject({
  state: z.enum(['positive', 'neutral', 'negative', 'none']),
  /** "Positive · 7/10", "62% bullish", "Pass", or "No verdict". */
  label: z.string(),
  /** Its reason; for `none`, why there is no verdict. */
  text: z.string(),
  /** Sentiment only: the share that is bullish. */
  bullish_bps: bps.nullable(),
  /** A verdict carried over from an earlier run because nothing on the fact sheet changed. */
  unchanged_since: time.nullable(),
});
export type Verdict = z.infer<typeof Verdict>;

export const Asset = z.strictObject({
  ...envelope, ...askedOut, ...named, name: z.string(), ...lastClose, credit,
  pinned: z.boolean(),
  /** The last day that is final, the close before it, and the highest and lowest price of the year up to it. Null before its prices were collected. */
  day: z.strictObject({ on: z.iso.date(), open: decimal, high: decimal, low: decimal, volume: z.number().min(0), before: decimal.nullable(), year_high: decimal, year_low: decimal }).nullable(),
  /** What is held of it, or null. */
  holding: z.strictObject({ /** From when its figures are, where the broker did not answer just now. */ at: time.nullable(), qty: decimal, value_cents: cents.nullable(), return_cents: cents.nullable(), return_bps: bps.nullable() }).nullable(),
  /** The newest headlines about it, of the last days, each with who published it and a link. */
  news: z.array(z.strictObject({ id: z.string(), headline: z.string(), published_at: time, source: z.string().nullable(), url: z.url({ protocol: /^https$/ }).nullable(), /** An article of Pentad's own, inside the app. */ page: ArticleCard.shape.path.nullable() })),
  /** The manager's latest call, or null before there is one. */
  call: Call.nullable(),
  /** Three months of closes with the day of each. The 200-day average is null on days before there were 200 closes. */
  series: z.strictObject({ days: z.array(z.iso.date()), prices: z.array(decimal), average: z.array(decimal.nullable()) }),
  research: z.strictObject({ fundamentals: Verdict, sentiment: Verdict, technicals: Verdict }),
  /** How many of the checks with a verdict point the same way as the call. */
  agree: z.strictObject({ count: z.int().min(0), of: z.int().min(0).max(3) }),
  /** Against a call to buy or to sell. */
  against: Against.nullable(),
  proposal: z.strictObject({ side: z.enum(['buy', 'sell']), weight_bps: bps.nullable() }).nullable(),
  /** What alone kept the name from being bought in the newest finished run: "Rose too fast: waiting" (ENG-042) or "No buy before …" (ADR-023, ADR-024). Else null. */
  waiting: z.string().nullable(),
});
export type Asset = z.infer<typeof Asset>;

export const Bar = z.strictObject({ at: time, open: decimal, high: decimal, low: decimal, close: decimal, volume: z.number().min(0) });
export type Bar = z.infer<typeof Bar>;
export const Bars = z.strictObject({
  ...envelope, ...askedOut, ...named, name: z.string(), ...lastClose,
  range: ChartRange,
  /** Minutes of one bar, which then begins at its `at` (DAT-061). Null: each is one day. */
  step: z.int().min(1).nullable(),
  /** One day of finer bars: from when to when it goes, whether that is over yet or not. Else null. */
  session: z.strictObject({ from: time, to: time }).nullable(),
  /** Oldest first. The 200-day average goes with daily bars alone. */
  bars: z.array(Bar), average: z.array(decimal.nullable()),
  /** The Technicals check. Null when there are not yet 200 closes. */
  trend: z.strictObject({ result: z.enum(['pass', 'mixed', 'fail']), above_bps: bps, rising_weeks: z.int().min(0) }).nullable(),
});
export type Bars = z.infer<typeof Bars>;

const dayLines = z.strictObject({
  /** New York's day. Null: the last 24 hours. */ day: z.iso.date().nullable(),
  /** From when to when it goes, whether that is over yet or not, and the minutes between two points. */ from: time, to: time, step: z.int().min(1),
  /** The first price, then the one at the end of each step that is over. Null where nothing was traded. */
  names: z.record(z.string(), z.array(decimal.nullable())),
}).nullable();
/** The small line of every name on the list (APP-303): shares over New York's newest session, coins over the last 24 hours. Null: none is known. */
export const Lines = z.strictObject({ ...envelope, shares: dayLines, coins: dayLines });
export type Lines = z.infer<typeof Lines>;

export const Period = z.enum(['today', 'week', 'month']);
export type Period = z.infer<typeof Period>;
export const DiscoverName = z.strictObject({
  ...named, name: z.string(), ...quote,
  /** The day `price` is of, and when it was made. Null: it is that day's close. */
  priced_on: z.iso.date(), priced_at: time.nullable(),
  /** `global`: a company of another country, listed in the US. */
  group: z.enum(['us', 'global', 'crypto']), sector: z.string().nullable(),
  /** One price a day, from the close that the period starts at. The line within the day comes from `Lines`. */
  trend: z.array(decimal), call: Call.nullable(), held: z.boolean(), pinned: z.boolean(),
});
export type DiscoverName = z.infer<typeof DiscoverName>;
/** The whole universe at once: the app searches and filters it, with or without a connection. */
export const Discover = z.strictObject({
  ...envelope, ...askedOut,
  period: Period, /** Places on the watchlist. */ most: z.int().min(1),
  sectors: z.array(z.strictObject({ name: z.string(), change_bps: bps, trend: z.array(decimal) })),
  names: z.array(DiscoverName),
  /** The largest moves of the period, largest first. */
  movers: z.array(z.string()),
  /** What made these names the ones Pentad covers (ADR-019). */
  ranked_by: z.enum(['market_value', 'dollars_traded']),
  credit,
});
export type Discover = z.infer<typeof Discover>;

/** One kind of name, from the largest rise to the largest fall. Null while there are not two closes to compare. */
const moved = z.strictObject({
  /** The closes compared: the change is from the close of `from` to the close of `to`. New York's days for shares, UTC's for coins. */ from: z.iso.date(), to: z.iso.date(),
  names: z.array(z.strictObject({ ...named, name: z.string(), /** The close of `to`. */ price: decimal, change_bps: bps, held: z.boolean(), pinned: z.boolean() })),
  /** Names without one of the two closes: not ranked, and said so. */ left_out: z.int().min(0),
}).nullable();
/** Screen 29. Closes alone, never a price of the running session. */
export const Movers = z.strictObject({ ...envelope, period: Period, shares: moved, coins: moved, credit });
export type Movers = z.infer<typeof Movers>;

const pin = z.strictObject({ ...named, held: z.boolean() });
/** How many names the watchlist takes. Its first five (`WATCHLIST_SLOTS`) are the ones the evening reads. */
export const WATCHLIST_MOST = 50;
export const Watchlist = z.strictObject({
  ...envelope, /** Places among the first, and on the whole list. */ slots: z.int().min(1), most: z.int().min(1), run_time: z.string().regex(/^\d\d:\d\d$/),
  /** The first five, and what is followed beside them. */
  items: z.array(pin), more: z.array(pin),
  /** The name asked about with `?add=`, so it can take a slot before it is saved. */
  adding: pin.nullable(),
});
export type Watchlist = z.infer<typeof Watchlist>;
/** How the star of one name stands now. */
export const StarSaved = z.strictObject({ symbol, on: z.boolean() });
export type StarSaved = z.infer<typeof StarSaved>;
/** Screen 64: what an order by the Owner's own hand is made from. */
export const Ticket = z.strictObject({
  ...envelope, ...askedOut, ...named, name: z.string(), ...lastClose, unit: z.enum(['shares', 'units']), qty_step: decimal,
  /** Null without a price of now. */ limit_price: decimal.nullable(), stop_price: decimal.nullable(),
  /** Null while the paper account is not connected. */ value_cents: cents.nullable(), cash_cents: cents.nullable(), held_qty: decimal.nullable(), held_cents: cents.nullable(), max_position_bps: bps,
  /** Why no order can be made now, the first that holds. Null: one can. `proposal_id`: the own order that waits for the passkey. */
  why_not: z.strictObject({ code: z.enum(['practice', 'not_connected', 'stopped', 'buys_stopped', 'own_waiting', 'own_open', 'not_on_list', 'no_price', 'not_read', 'ticker_unclear', 'tries_used', 'evening_run']), proposal_id: z.string().nullable() }).nullable(),
});
export type Ticket = z.infer<typeof Ticket>;

/** The body of `PUT /api/watchlist`: the first five in order, and the others. Without `more` those stay as they are. */
export const WatchlistChange = z.strictObject({ symbols: z.array(symbol), more: z.array(symbol).optional() }).refine(({ symbols, more = [] }) => new Set([...symbols, ...more]).size === symbols.length + more.length, 'a name stands on it once');

const alert = { direction: z.enum(['above', 'below']), target: decimal, frequency: z.enum(['once', 'daily', 'always']), push: z.boolean() };
export const Alert = z.strictObject({ id: z.string(), symbol: z.string(), ...alert });
export type Alert = z.infer<typeof Alert>;
export const Alerts = z.strictObject({
  ...envelope, ...askedOut, ...named, name: z.string(),
  /** In the list that is in force. One that has left it keeps its alerts, which can be removed. */
  covered: z.boolean(),
  /** Null when no new alert can be set: the name has left the list, or has no price. */
  form: z.strictObject({
    /** With the day it is of, and when it was made: no time for a day's close. */
    price: decimal, priced_on: z.iso.date(), priced_at: time.nullable(),
    /** What one press of plus or minus adds. */
    price_step: decimal,
    /** Recent prices, for the chart. */
    series: z.array(decimal),
    /** What the form starts with. */
    suggested: z.strictObject(alert),
  }).nullable(),
  alerts: z.array(Alert),
});
export type Alerts = z.infer<typeof Alerts>;
/** Screen 41: every alert that is set, then those that are over, newest first. One that was removed is not there. */
export const AlertCentre = z.strictObject({
  ...envelope,
  alerts: z.array(z.strictObject({
    ...Alert.shape, logo: named.logo, name: z.string().nullable(),
    /** In the list that is in force. One that has left it still tells. */ covered: z.boolean(),
    /**
     * `waiting`: the price has not reached it. `past`: it has, and nothing is told until it was back on the other side and crosses again. `not_seen`: no
     * price was looked at since it was set. `went_off`: it was set to tell once, and did. `split`: the share split, so its price means nothing any more.
     */
    state: z.enum(['waiting', 'past', 'not_seen', 'went_off', 'split']),
    last_fired_at: time.nullable(), /** The price at the last look, and when that was made. */ last_price: decimal.nullable(), last_price_at: time.nullable(), created_at: time,
  })),
  /** How many can be set at once. */ most: z.int().min(1),
});
export type AlertCentre = z.infer<typeof AlertCentre>;
/** The body of `POST /api/alerts`. */
export const AlertChange = z.strictObject({ symbol, ...alert });
/** The answer to creating an alert, and to removing one: the alert it was. */
export const AlertSaved = z.strictObject({ ...envelope, alert: Alert });
export type AlertSaved = z.infer<typeof AlertSaved>;
