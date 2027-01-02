// What the app sends when the Owner changes something, and what the Worker answers (docs/47-api.md section 3).
// After approve, skip and cancel the app reads the screen again: the reads alone know a name, its reasons and its state.
import { z } from 'zod';
import { Check, cents, decimal, envelope, time } from './common.ts';
import { Proof } from './passkeys.ts';

/** Stricter than a price in an answer: the Worker's exact arithmetic refuses more. */
const exact = z.string().regex(/^\d{1,12}(\.\d{1,9})?$/);

/** The figures on the Review order screen. The Worker sends nothing when one differs from the stored proposal. */
export const ConfirmBody = z.strictObject({ qty: exact, limit_price: exact.nullable(), stop_price: exact.nullable(), max_cost_cents: cents.nullable() });
export type ConfirmBody = z.infer<typeof ConfirmBody>;
/** The body of confirm: the figures, and the passkey's proof for them. Without one the Worker only looks for an order that was already made, and never sends. */
export const ConfirmSent = ConfirmBody.extend({ proof: Proof.nullable().default(null) });
export type ConfirmSent = z.infer<typeof ConfirmSent>;

/** The five risk checks, and the reasons of the other checks that failed. */
const Checks = {
  risk: z.strictObject({ passed: z.int().min(0).max(5), of: z.literal(5), checks: z.array(Check).length(5) }),
  reasons: z.array(z.string()),
};

export const ApproveResult = z.strictObject({
  ...envelope, ...Checks,
  proposal_id: z.string(),
  approved: z.boolean(),
  /** What Confirm would send. Null when a check failed. */
  order: ConfirmBody.extend({
    symbol: z.string(), side: z.enum(['buy', 'sell']), order_type: z.enum(['limit', 'market']), time_in_force: z.enum(['day', 'gtc']),
    /** For a buy: cash not spoken for, before and after the order's maximum cost. */
    cash_before_cents: cents.nullable(), cash_after_cents: cents.nullable(),
    /** The US market's state, for shares. Null for a coin. */
    market: z.strictObject({ open: z.boolean(), next_open: time }).nullable(),
  }).nullable(),
});
export type ApproveResult = z.infer<typeof ApproveResult>;

/** The body of `POST /api/assets/:symbol/order`: an order by the Owner's own hand (ADR-036). A sale is always whole: the Worker reads at Alpaca what is held, and Review order shows that figure before the passkey signs it. */
export const OwnOrderBody = z.discriminatedUnion('side', [z.strictObject({ side: z.literal('buy'), amount_cents: z.int().positive() }), z.strictObject({ side: z.literal('sell') })]);
export type OwnOrderBody = z.infer<typeof OwnOrderBody>;
/** What became of it: `ready` waits ten minutes for the passkey on Review order, `blocked` failed a check. Nothing is sent by either. */
export const OwnOrderResult = z.strictObject({ ...envelope, ...Checks, proposal_id: z.string(), outcome: z.enum(['ready', 'blocked']), /** Fit to show the Owner. */ message: z.string() });
export type OwnOrderResult = z.infer<typeof OwnOrderResult>;

export const ConfirmResult = z.strictObject({
  ...envelope,
  proposal_id: z.string(),
  /** `sent`: the broker has it. `waiting`: a sale held until the name trades. `blocked`: a check failed. `rejected`: the broker said no. `not_sent`: the broker has no such order. `checking`: it is not known yet. */
  outcome: z.enum(['sent', 'waiting', 'blocked', 'rejected', 'not_sent', 'checking']),
  /** Fit to show the Owner. */
  message: z.string(),
  order_id: z.string().nullable(),
  /** Null when this tap found an order that was already made. */
  risk: Checks.risk.nullable(),
  reasons: Checks.reasons,
});
export type ConfirmResult = z.infer<typeof ConfirmResult>;

export const SkipResult = z.strictObject({ ...envelope, proposal_id: z.string(), skipped: z.literal(true) });
export type SkipResult = z.infer<typeof SkipResult>;

export const CancelResult = z.strictObject({
  ...envelope,
  order_id: z.string(),
  /** `too_late`: it had ended before the cancel. `checking`: the broker has not said that it is cancelled yet. */
  outcome: z.enum(['cancelled', 'too_late', 'checking']),
  message: z.string(),
  filled_qty: decimal,
});
export type CancelResult = z.infer<typeof CancelResult>;

/** The body of `POST /api/switch`. "on" stops trading, whatever else the body holds: nothing extra may keep a Stop from working. "off" is exact, and names the stop that the screen showed, so a slow Resume cannot end a newer Stop. Its `proof` is the passkey's, made for ending that stop (`POST /api/switch/challenge` takes `{ ends }`). */
export const SwitchChange = z.discriminatedUnion('state', [z.object({ state: z.literal('on') }), z.strictObject({ state: z.literal('off'), ends: z.string().min(1), proof: Proof.nullable().default(null) })]);
export type SwitchChange = z.infer<typeof SwitchChange>;

/** The body of `POST /api/switch/challenge`: the stop that the screen shows. */
export const SwitchQuestion = z.strictObject({ ends: z.string().min(1) });

/** The body of `POST /api/outside/:id/answer`. */
export const OutsideAnswer = z.strictObject({ mine: z.boolean() });
