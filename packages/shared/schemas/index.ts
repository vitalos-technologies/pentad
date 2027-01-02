// The API's shapes (docs/47-api.md). The Worker's tests hold every response to these; the app imports their types, so
// changing a field here breaks the app's typecheck until the app changes too (API-004).
// Money is integer cents, percentages are basis points, prices are decimal text, times are UTC ISO 8601.
import { z } from 'zod';
import { askedOut, Call, ChartRange, Signal, bps, cents, decimal, envelope, mode, named, runStatus, time, credit } from './common.ts';
import { WATCHED } from './watched.ts';

export { Against, Call, ChartRange, Check, Signal } from './common.ts';
export * from './differences.ts';
export * from './audit.ts';
export * from './intelligence.ts';
export * from './limits.ts';
export * from './lists.ts';
export * from './changes.ts';
export * from './closed.ts';
export * from './markets.ts';
export * from './money.ts';
export * from './names.ts';
export * from './notice-settings.ts';
export * from './now.ts';
export * from './passkeys.ts';
export * from './account.ts';
export * from './cash.ts';
export * from './incident.ts';
export * from './protection.ts';
export * from './reconciliation.ts';
export * from './reports.ts';
export * from './search.ts';
export * from './security.ts';
export * from './research.ts';
export * from './system.ts';
export * from './risk.ts';
export * from './trades.ts';
export * from './trading.ts';
export * from './universe.ts';
export * from './watched.ts';

export const ErrorBody = z.strictObject({ error: z.strictObject({ code: z.string(), message: z.string() }), mode: mode.optional() });
export type ErrorBody = z.infer<typeof ErrorBody>;

/**
 * What was gained or lost since a US close, without what was paid in or out (APP-263). `to` is a day whose own close it is measured to, and
 * null for now. The two figures are null when a price is missing.
 * `largest` is the name that changed the most in money (APP-264): null on Position, and when it isn't known.
 */
export const LastDay = z.strictObject({ from: z.iso.date(), to: z.iso.date().nullable(), change_cents: cents.nullable(), change_bps: bps.nullable(), largest: z.strictObject({ symbol: z.string(), change_cents: cents }).nullable() });
export type LastDay = z.infer<typeof LastDay>;

/** The Owner's practice money at Alpaca, looked at and nothing more (APP-308). It is never Pentad's value, and no figure of it is stored. */
export const PaperBalance = z.strictObject({
  ...envelope,
  /** `off`: it isn't asked, or Pentad has a value of its own by now. `later`: the evening runs, or the share of calls of the minute or the day is used. */
  state: z.enum(['off', 'later', 'no_answer', 'read']),
  account: z.strictObject({ equity_cents: cents, cash_cents: cents, read_at: time }).nullable(),
});
export type PaperBalance = z.infer<typeof PaperBalance>;

export const Today = z.strictObject({
  ...envelope, ...askedOut,
  /** Null: not known, for example before the broker is connected. */
  portfolio: z.strictObject({ value_cents: cents.nullable(), since_start_bps: bps.nullable(), benchmark_bps: bps.nullable(), /** Null before the first close. */ last_day: LastDay.nullable() }),
  /** Daily closing values, oldest first, and buy and hold on the same days. */
  /** The day of each value, the values, and buy and hold's: as many, or none. */
  equity: z.strictObject({ days: z.array(z.iso.date()), pentad_cents: z.array(cents), benchmark_cents: z.array(cents) }),
  run: z
    .strictObject({
      status: runStatus, done: z.int().min(0), total: z.int().min(0), finished_at: time.nullable(),
      /** It worked with a pretend account, before a broker was connected (ADR-020): nothing of it can be approved. */
      practice: z.boolean(),
    })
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
    /** The day of that price, and when it was made; no time for a day's close. */
    priced_on: z.iso.date().nullable(), priced_at: time.nullable(),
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
});
export type Menu = z.infer<typeof Menu>;

export const Portfolio = z.strictObject({
  ...envelope,
  /** When the broker gave these figures, or the time of the last stored ones when it does not answer. Null: nothing is known. */
  valued_at: time.nullable(),
  value_cents: cents.nullable(), since_start_bps: bps.nullable(), last_day: LastDay.nullable(), invested_cents: cents.nullable(), cash_cents: cents.nullable(),
  /** Whole percentages of the invested money, largest first, summing to 100. `symbol` is null for the rest, grouped. Empty while a value is not known. */
  mix: z.array(z.strictObject({ symbol: z.string().nullable(), pct: z.int().min(0).max(100) })).max(7),
  holdings: z.array(z.strictObject({ ...named, value_cents: cents.nullable(), return_bps: bps.nullable() })),
});
export type Portfolio = z.infer<typeof Portfolio>;

export const Position = z.strictObject({
  ...envelope, credit,
  ...named,
  name: z.string(), unit: z.enum(['shares', 'units']), qty: decimal,
  valued_at: time,
  value_cents: cents.nullable(),
  /** What it cost, and the return on that: null when the fills do not add up to what is held, as after a split. */
  last_day: LastDay.nullable(), return_cents: cents.nullable(), return_bps: bps.nullable(), avg_cost: decimal.nullable(),
  last_price: decimal.nullable(), weight_bps: bps.nullable(),
  /** The stop-loss resting at the broker, or null when none is working (RSK-030). */
  stop_loss: decimal.nullable(),
  /** `run_id`: the evening these words are from, when it has a report on this name to open. Null while it is still going on, or when it did not finish. */
  manager: z.strictObject({ call: Call, view: z.string(), run_id: z.string().nullable() }).nullable(),
  /** The Owner bought it by hand, so the manager doesn't judge it (ADR-036, rule 19). Then `manager` is null. */
  bought_by_you: z.boolean(),
  /** Closes since it was bought, with the day of each. */
  series: z.strictObject({ range: ChartRange, days: z.array(z.iso.date()), prices: z.array(decimal) }),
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
  /** Every migration applied, by name: the newest alone hides one before it that is missing (DBS-001). Empty when the database has none or did not answer. */
  migrations: z.array(z.string()),
  /** Which secrets are set, by name. Never a value. */
  secrets: z.record(z.string(), z.boolean()),
  /** Each provider's last successful call, or null when there has been none. */
  providers: z.record(z.string(), time.nullable()),
  /** When the round over the orders last went well, or null when it never has: before a broker is connected (docs/45-broker-spec.md section 3). */
  last_round_at: time.nullable(),
  /** How the broker's account answers now, never a figure of it (BRK-003). `wrong_kind`: not the kind that `mode` says. Null while no broker is connected. */
  broker_account: z.enum(['ok', 'wrong_kind', 'keys_refused', 'blocked', 'not_safe', 'no_answer']).nullable(),
  /** How each thing that is watched stands and since when, by the last look (OPS-002). Empty before the first one, and on sample data but for the round. */
  signals: z.partialRecord(z.enum(WATCHED), z.strictObject({ state: z.enum(['ok', 'bad', 'off', 'unknown']), since: time })),
  /** The last look itself, and the last one at the whole journal: counts only. */
  watched_at: time.nullable(),
  journal: z.strictObject({ at: time, manifests: z.int(), rows: z.int(), faults: z.int() }).nullable(),
  /** Last night's try at the lock on the journal's files in R2, and what came of it in words of our own. */
  lock: z.strictObject({ at: time, state: z.enum(['ok', 'bad', 'unknown']), why: z.string() }).nullable(),
  /** The last weekly look at the newest export: whether it is whole and its journal rows fit their manifests (OPS-010). */
  export_check: z.strictObject({ at: time, ok: z.boolean() }).nullable(),
  /** The last ten evenings that had a run, newest first: when it began, when it ended or null, and how (OPS-030). */
  evenings: z.array(z.strictObject({ date: z.iso.date(), began: time, ended: time.nullable(), status: z.enum(['running', 'complete', 'degraded', 'failed']) })),
  /** What the last seven days took (OPS-041): AI at its worst cost while a call is open, calls to the model and to data providers, steps of Workflows, and the database's size now. Null when the database did not answer. */
  spend: z.strictObject({ from: z.iso.date(), to: z.iso.date(), ai_micro_usd: z.int(), model_calls: z.int(), provider_calls: z.int(), workflow_steps: z.int(), database_bytes: z.int() }).nullable(),
  /** What the Owner should know and no deploy waits for: a safety notice that has reached no phone (ALR-009). */
  warnings: z.array(z.string()),
  problems: z.array(z.string()),
});
export type Health = z.infer<typeof Health>;
