// The API's shapes (docs/47-api.md). The Worker's tests hold every response to these; the app imports their types, so
// changing a field here breaks the app's typecheck until the app changes too (API-004).
// Money is integer cents, percentages are basis points, prices are decimal text, times are UTC ISO 8601.
import { z } from 'zod';

const cents = z.int();
const bps = z.int();
const decimal = z.string().regex(/^\d+(\.\d+)?$/);
const time = z.iso.datetime();

/** On every successful answer (API-003). `sample` is true only while the demo fixture is being served. */
const envelope = { as_of: time, mode: z.enum(['paper', 'live']), sample: z.boolean() };

export const ErrorBody = z.strictObject({ error: z.strictObject({ code: z.string(), message: z.string() }) });
export type ErrorBody = z.infer<typeof ErrorBody>;

export const Signal = z.enum(['+', '=', '-', 'none']);
export const Call = z.enum(['buy', 'hold', 'sell']);
const runStatus = z.enum(['scheduled', 'running', 'complete', 'degraded', 'failed']);
/** The mockup's drawn marks, for the invented sample names only. Real names get their first letter (APP-013). */
const logo = z.strictObject({ bg: z.string(), fg: z.string(), glyph: z.string() }).nullable();
/** A name as a row shows it. `sub` is its second line: the company, or "Orbit · Crypto" for a coin. */
const named = { symbol: z.string(), sub: z.string(), logo };
export const ChartRange = z.enum(['1D', '1W', '1M', '3M', '1Y', 'All']);
export type ChartRange = z.infer<typeof ChartRange>;

export const Today = z.strictObject({
  ...envelope,
  portfolio: z.strictObject({ value_cents: cents, since_start_bps: bps, benchmark_bps: bps }),
  /** Daily closing values, oldest first, and buy and hold on the same days. */
  equity: z.strictObject({ pentad_cents: z.array(cents), benchmark_cents: z.array(cents) }),
  run: z
    .strictObject({ status: runStatus, done: z.int().min(0), total: z.int().min(0), finished_at: time.nullable() })
    .nullable(),
  proposals: z.strictObject({
    waiting: z.int().min(0),
    first: z.strictObject({ side: z.enum(['buy', 'sell']), symbol: z.string(), weight_bps: bps.nullable() }).nullable(),
  }),
  watchlist: z.array(z.strictObject({
    ...named,
    held: z.boolean(),
    signals: z.strictObject({ F: Signal, S: Signal, T: Signal }),
    price: decimal,
    change_bps: bps,
    call: Call,
  })),
});
export type Today = z.infer<typeof Today>;

export const Menu = z.strictObject({
  ...envelope,
  value_cents: cents,
  unread: z.int().min(0),
  run_status: runStatus.nullable(),
  live_locked: z.boolean(),
  /** The name "Price alerts" opens: the first pinned one, or null when nothing is pinned. */
  alerts_symbol: z.string().nullable(),
});
export type Menu = z.infer<typeof Menu>;

export const Portfolio = z.strictObject({
  ...envelope,
  value_cents: cents, since_start_bps: bps, invested_cents: cents, cash_cents: cents,
  /** Whole percentages of the invested money, largest first, summing to 100. `symbol` is null for the rest, grouped. */
  mix: z.array(z.strictObject({ symbol: z.string().nullable(), pct: z.int().min(0).max(100) })).max(7),
  holdings: z.array(z.strictObject({ ...named, value_cents: cents, return_bps: bps })),
});
export type Portfolio = z.infer<typeof Portfolio>;

export const Position = z.strictObject({
  ...envelope,
  ...named,
  name: z.string(), unit: z.enum(['shares', 'units']), qty: decimal,
  value_cents: cents, return_cents: cents, return_bps: bps,
  avg_cost: decimal, last_price: decimal, weight_bps: bps,
  /** The stop-loss resting at the broker, or null when none is working (RSK-030). */
  stop_loss: decimal.nullable(),
  manager: z.strictObject({ call: Call, view: z.string() }).nullable(),
  series: z.strictObject({ range: ChartRange, prices: z.array(decimal) }),
});
export type Position = z.infer<typeof Position>;

export const Health = z.strictObject({
  ...envelope,
  ok: z.boolean(),
  build: z.string(),
  app_env: z.enum(['local', 'preview', 'production']),
  data_source: z.enum(['demo', 'recorded', 'live']),
  broker: z.enum(['fake', 'alpaca']),
  /** The newest migration applied, or null when the database has none or did not answer. */
  migration: z.string().nullable(),
  /** Which secrets are set, by name. Never a value. */
  secrets: z.record(z.string(), z.boolean()),
  /** Each provider's last successful call, or null when there has been none. */
  providers: z.record(z.string(), time.nullable()),
  problems: z.array(z.string()),
});
export type Health = z.infer<typeof Health>;
