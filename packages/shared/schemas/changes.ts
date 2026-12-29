// What the app sends when the Owner changes something, and what the Worker answers (docs/47-api.md section 3).
// After approve, skip and cancel the app reads the screen again: the reads alone know a name, its reasons and its state.
import { z } from 'zod';
import { Check, cents, decimal, envelope, time } from './common.ts';

const outside = z.array(z.string());

/** The answer to `approve`. Nothing is ever sent to the broker here. */
export const Approved = z.strictObject({
  ...envelope, proposal_id: z.string(), approved: z.boolean(),
  risk: z.array(Check).length(5),
  /** Failed checks outside the five, in words the Owner can read. */
  reasons: outside,
  order: z.strictObject({ cash_before_cents: cents, cash_after_cents: cents.nullable(), market: z.enum(['open', 'closed', 'always']) }).nullable(),
});
export type Approved = z.infer<typeof Approved>;

/** The body of `confirm`: the order exactly as it was on the screen, null where a sale has none. A different proposal is refused (`screen_differs`). */
export const ConfirmChange = z.strictObject({ qty: decimal, limit_price: decimal.nullable(), stop_price: decimal.nullable(), max_cost_cents: cents.nullable() });
export type ConfirmChange = z.infer<typeof ConfirmChange>;

/** The answer to `confirm`. `message` is shown as it is: only the Worker knows whether anything was sent. */
export const Confirmed = z.strictObject({
  ...envelope, proposal_id: z.string(),
  outcome: z.enum(['sent', 'waiting', 'blocked', 'rejected', 'not_sent', 'checking']),
  message: z.string(), order_id: z.string().nullable(), risk: z.array(Check).length(5), reasons: outside,
});
export type Confirmed = z.infer<typeof Confirmed>;

export const Skipped = z.strictObject({ ...envelope, proposal_id: z.string(), skipped_at: time });
export type Skipped = z.infer<typeof Skipped>;

export const CancelAnswer = z.strictObject({ ...envelope, order_id: z.string(), outcome: z.enum(['cancelled', 'too_late', 'checking']), message: z.string(), filled_qty: decimal });
export type CancelAnswer = z.infer<typeof CancelAnswer>;

/** The body of `POST /api/switch`. "on" stops trading. */
export const SwitchChange = z.strictObject({ state: z.enum(['on', 'off']) });
