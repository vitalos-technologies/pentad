// The API's shapes (docs/47-api.md). The Worker's tests hold every response to these; the app imports their types, so
// changing a field here breaks the app's typecheck until the app changes too (API-004).
// Money is integer cents, percentages are basis points, prices are decimal text, times are UTC ISO 8601.
import { z } from 'zod';
import { Call, ChartRange, Signal, bps, cents, decimal, envelope, mode, named, runStatus, time } from './common.ts';
import { WATCHED } from './watched.ts';

export { Call, ChartRange, Check, Signal } from './common.ts';
export * from './changes.ts';
export * from './markets.ts';
export * from './passkeys.ts';
export * from './reports.ts';
export * from './trading.ts';
export * from './watched.ts';

export const ErrorBody = z.strictObject({ error: z.strictObject({ code: z.string(), message: z.string() }), mode: mode.optional() });
export type ErrorBody = z.infer<typeof ErrorBody>;

export const Today = z.strictObject({
  ...envelope,
  /** Null: not known, for example before the broker is connected. */
  portfolio: z.strictObject({ value_cents: cents.nullable(), since_start_bps: bps.nullable(), benchmark_bps: bps.nullable() }),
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
    price: decimal.nullable(),
    change_bps: bps.nullable(),
    /** Null until the manager has decided on it once. */
    call: Call.nullable(),
  })),
});
export type Today = z.infer<typeof Today>;

export const Menu = z.strictObject({
  ...envelope,
  value_cents: cents.nullable(),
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
  /** When the round over the orders last went well, or null when it never has: before a broker is connected (docs/45-broker-spec.md section 3). */
  last_round_at: time.nullable(),
  /** How each thing that is watched stands and since when, by the last look (OPS-002). Empty before the first one, and on sample data but for the round. */
  signals: z.partialRecord(z.enum(WATCHED), z.strictObject({ state: z.enum(['ok', 'bad', 'off', 'unknown']), since: time })),
  /** The last look itself, and the last one at the whole journal: counts only. */
  watched_at: time.nullable(),
  journal: z.strictObject({ at: time, manifests: z.int(), rows: z.int(), faults: z.int() }).nullable(),
  problems: z.array(z.string()),
});
export type Health = z.infer<typeof Health>;
