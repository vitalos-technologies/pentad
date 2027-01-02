// Proposals, orders and the switch: screens 13 and 15 to 19.
import { z } from 'zod';
import { Against, Check, bps, cents, decimal, envelope, named, switchCause, time, credit, expired_because, origin } from './common.ts';
import { WATCHED } from './watched.ts';

const side = z.enum(['buy', 'sell']);
const orderType = z.enum(['limit', 'market']);
const quantity = { unit: z.enum(['shares', 'units']), qty: decimal };

export const Proposal = z.strictObject({
  id: z.string(), ...named, name: z.string(), side, origin,
  status: z.enum(['awaiting_approval', 'approved', 'blocked', 'skipped', 'expired', 'confirmed', 'failed_recheck', 'closed']),
  expired_because,
  created_at: time,
  /** While `approved`: when the approval lapses, which the next evening run can bring earlier. */
  lapses_at: time.optional(),
  /** While it waits for an answer: when the next evening run ends it. */
  ends_at: time.optional(),
  ...quantity, weight_bps: bps.nullable(), notional_cents: cents.nullable(),
  order_type: orderType, limit_price: decimal.nullable(), time_in_force: z.enum(['day', 'gtc']),
  /** A buy's stop-loss, and how far below the reference price it sits. A sale has none. */
  stop_loss: decimal.nullable(), stop_below_bps: bps.nullable(),
  /** The most a buy can cost: its quantity at its limit price. */
  max_cost_cents: cents.nullable(),
  /** What a buy loses when it is bought at its limit and sold at its stop-loss, and how much of the portfolio that is. Null for a sale, and when it is not known. */
  loss_at_stop_cents: cents.nullable(), loss_at_stop_bps: bps.nullable(),
  /** One line from each check, written by code. It names the source in use (APP-014). */
  why: z.strictObject({ fundamentals: z.string().nullable(), sentiment: z.string().nullable(), technicals: z.string().nullable() }),
  against: Against.nullable(),
  /** A buy of the agents': when the Owner last sold this name by hand, if that was in the last 30 days (APP-268). Null for every other. */
  sold_by_you_at: time.nullable(),
  /** The evening whose agent report it rests on. Null while there is none to open: the evening is still going on, or did not finish. */
  run_id: z.string().nullable(),
  /** The latest pass of the risk gate. */
  checks: z.array(Check).length(5),
  /** Why it failed when it was last approved, beside those five: cash, a fresh price, a holding without a stop. Empty in every other state. */
  reasons: z.array(z.string()),
});
export type Proposal = z.infer<typeof Proposal>;

export const Proposals = z.strictObject({
  ...envelope, credit,
  switch_on: z.boolean(),
  /** Strongest first: `awaiting_approval`, `approved` but not confirmed, and `failed_recheck`, which may be approved again. */
  waiting: z.array(Proposal),
  /** Blocked by the risk gate in the latest run. */
  blocked: z.array(Proposal),
});
export type Proposals = z.infer<typeof Proposals>;

/** Screens 16 and 17. */
export const ProposalDetail = z.strictObject({
  ...envelope, credit,
  proposal: Proposal,
  position_limit_bps: bps,
  /** `always` for a coin. Null: the broker did not say. */
  market: z.enum(['open', 'closed', 'always']).nullable(),
  /** What is free to spend. Null: not known, or nothing left to confirm. */
  cash_before_cents: cents.nullable(), cash_after_cents: cents.nullable(),
  /** Of a sale: what it is worth now and what that is against its cost, while it waits; and whether a stop-loss rests that the sale cancels. Null for a buy. */
  sale: z.strictObject({ value_cents: cents, gain_cents: cents.nullable(), gain_bps: bps.nullable(), stop_cancelled: z.boolean() }).nullable(),
  /** Confirmed, but the broker never got its one order: until the next evening run it can be confirmed again. */
  unsent: z.boolean(),
});
export type ProposalDetail = z.infer<typeof ProposalDetail>;

export const Order = z.strictObject({
  id: z.string(), ...named, side,
  /** `stop`: a stop-loss that has sold. Null for a trade made outside Pentad: the broker's list does not say. */
  order_type: z.enum([...orderType.options, 'stop']).nullable(), ...quantity,
  /** What of `qty` was bought or sold. An order can end with only a part filled. */
  filled_qty: decimal,
  /** `checking`: written down, but not yet known at the broker. `cancelling`: the Owner cancelled it, and the broker has not said that it is. */
  status: z.enum(['checking', 'queued', 'cancelling', 'partly_filled', 'filled', 'cancelled', 'expired', 'rejected']),
  /** What it cost or brought in so far. With nothing filled: the most it can cost while it is open, and null once it has ended. */
  amount_cents: cents.nullable(),
  created_at: time,
  /** The name is held now, so a filled buy opens its position. */
  held: z.boolean(),
  /** Made in Alpaca's own app, not by Pentad (BRK-032). */
  outside: z.boolean(),
  /** Of a stop-loss: null, whoever bought. */ origin,
});
export type Order = z.infer<typeof Order>;

/** Something done in the Alpaca account outside Pentad, not yet explained by the Owner (BRK-032). `text` is one sentence written by code. */
export const Question = z.strictObject({ id: z.string(), kind: z.enum(['order', 'trade', 'transfer', 'other']), symbol: z.string().nullable(), amount_cents: cents.nullable(), at: time, text: z.string() });
export type Question = z.infer<typeof Question>;
/** Screen 19, both newest first. */
export const Orders = z.strictObject({ ...envelope, switch_on: z.boolean(), questions: z.array(Question), orders: z.array(Order) });
export type Orders = z.infer<typeof Orders>;

/** Screen 18. */
export const OrderStatus = z.strictObject({
  ...envelope,
  order: Order,
  limit_price: decimal.nullable(),
  /** Of a stop-loss that has sold. */
  stop_price: decimal.nullable(),
  /** Null: not known. */
  cash_reserved_cents: cents.nullable(),
  /** What one share or unit was bought or sold for. Null with nothing filled, and until every fill is written down. */
  average_price: decimal.nullable(),
  /** What a sale brought against its cost, so far. Null for a buy, and when the cost is not known. */
  gain_cents: cents.nullable(), gain_bps: bps.nullable(),
  /** The stop-loss resting for a filled buy. */
  stop_resting: decimal.nullable(),
  can_cancel: z.boolean(),
  /** The proposal to confirm again, when the broker never got this order and it can still be sent. */
  unsent_proposal: z.string().nullable(),
  /** Why the broker rejected it. */
  reason: z.string().nullable(),
  timeline: z.array(z.strictObject({
    step: z.enum(['checks_passed', 'approved', 'waiting_open', 'awaiting_fill', 'partly_filled', 'checking', 'filled', 'cancelled', 'expired', 'rejected']),
    state: z.enum(['done', 'waiting', 'todo']),
    /** When it happened. */
    at: time.nullable(),
    /** While waiting for the market: when it opens next. */
    opens_at: time.nullable(),
  })),
});
export type OrderStatus = z.infer<typeof OrderStatus>;

/** `event` is the stop in force, null while trading is on. A day of losses is not among the causes: it stops buys only (ADR-016). */
const switchState = z.strictObject({ on: z.boolean(), event: z.string().nullable(), cause: switchCause.nullable(), at: time.nullable() });

/** Screen 13. */
export const Agents = z.strictObject({
  ...envelope,
  /** The daily run's London time: "21:15". */
  run_time: z.string().regex(/^\d\d:\d\d$/),
  /** Whether posts from X are read. It decides the wording of two rows (APP-014). */
  x_on: z.boolean(),
  /** Whether news is used at all (ADR-023). */
  news_on: z.boolean(),
  /** Fundamentals has a company's own figures and filings and nothing else: no source of earnings dates and analysts may go to the model. */
  filings_only: z.boolean(),
  /** `set_up`: Alpaca is in use here. Without it, asking again cannot help. */
  broker: z.strictObject({ /** One word for how it stands; `reason` is its sentence. `late`: it answers, and the round of the minute is not watching. */ state: z.enum(['not_set_up', 'ok', 'late', 'no_answer', 'keys_refused', 'blocked', 'wrong_kind', 'not_safe']), set_up: z.boolean(), connected: z.boolean(), reason: z.string().nullable(), /** The last time it answered well. */ answered_at: time.nullable() }),
  live_locked: z.boolean(),
  limits: z.strictObject({ max_position_bps: bps, daily_loss_bps: bps, daily_budget_cents: cents }),
  /** `installed` is null for real data: only the phone knows. */
  device: z.strictObject({ installed: z.boolean().nullable(), proposal_alerts: z.boolean() }),
  switch: switchState,
  /** What the last look found wrong or could not look at (OPS-002). "watchdog": that look itself is late. */
  not_normal: z.array(z.enum([...WATCHED, 'watchdog'])),
  /** The London day whose loss stopped the buys, until the next evening run has finished (ADR-016). */
  buys_stopped: z.iso.date().nullable(),
  /** Where Technicals and the Risk gate open: the first pinned name's chart, and the latest blocked proposal. */
  chart_symbol: z.string().nullable(), blocked_id: z.string().nullable(),
});
export type Agents = z.infer<typeof Agents>;

/** The answer to `POST /api/switch`. `done` is false when an "off" came too late, because there is a newer stop. */
export const Switched = z.strictObject({ ...envelope, done: z.boolean(), switch: switchState });
export type Switched = z.infer<typeof Switched>;

/** The answer to `POST /api/outside/:id/answer`. "No" has stopped all trading, and `switch` says so. */
export const OutsideAnswered = z.strictObject({ ...envelope, id: z.string(), mine: z.boolean(), switch: switchState });
export type OutsideAnswered = z.infer<typeof OutsideAnswered>;

/** The answer to `POST` and `DELETE /api/push/subscribe`. */
export const PushState = z.strictObject({ ...envelope, proposal_alerts: z.boolean() });
export type PushState = z.infer<typeof PushState>;

/** The answer to `GET /api/push/key`: what a phone needs to agree to notifications. Null while none can be sent. */
export const PushKey = z.strictObject({ ...envelope, key: z.string().regex(/^[A-Za-z0-9_-]{87}$/).nullable() });
export type PushKey = z.infer<typeof PushKey>;
/** What `POST /api/push/subscribe` takes: the phone's own address at its push service. `alerts_only` leaves "Proposal alerts" as it is. */
export const PushDevice = z.strictObject({ endpoint: z.url({ protocol: /^https$/ }).max(2048), keys: z.strictObject({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/) }), alerts_only: z.literal(true).optional() });
export type PushDevice = z.infer<typeof PushDevice>;
/** `GET /api/push/devices`, and the answer to removing one. `mark` is the start of the SHA-256 of the device's address, so that a phone can find itself; the address itself never goes out. */
export const PushDevices = z.strictObject({ ...envelope, devices: z.array(z.strictObject({ id: z.string(), name: z.string(), added_at: time, reached_at: time.nullable(), mark: z.string().regex(/^[0-9a-f]{16}$/) })) });
export type PushDevices = z.infer<typeof PushDevices>;
