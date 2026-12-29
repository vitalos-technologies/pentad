// What the changing routes for proposals take and answer (docs/47-api.md section 3). Money is integer cents, prices and
// quantities are decimal text.
import { z } from 'zod';

const cents = z.int();
const decimal = z.string().regex(/^\d{1,12}(\.\d{1,9})?$/);
const time = z.iso.datetime();
const envelope = { as_of: time, mode: z.enum(['paper', 'live']), sample: z.boolean() };

/** The figures on the Review order screen. The Worker sends nothing when one differs from the stored proposal. */
export const ConfirmBody = z.strictObject({ qty: decimal, limit_price: decimal.nullable(), stop_price: decimal.nullable(), max_cost_cents: cents.nullable() });
export type ConfirmBody = z.infer<typeof ConfirmBody>;

/** The five risk checks, and the reasons of the pre-checks that failed. */
const Checks = {
  risk: z.strictObject({
    passed: z.int().min(0).max(5), of: z.literal(5),
    checks: z.array(z.strictObject({ key: z.string(), label: z.string(), ok: z.boolean(), value: z.string(), title: z.string().optional(), text: z.string().optional() })).length(5),
  }),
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

export const ConfirmResult = z.strictObject({
  ...envelope,
  proposal_id: z.string(),
  /** `sent`: the broker has it. `blocked`: a check failed. `rejected`: the broker said no. `not_sent`: the broker has no such order. `checking`: it is not known yet. */
  outcome: z.enum(['sent', 'blocked', 'rejected', 'not_sent', 'checking']),
  /** Fit to show the Owner. */
  message: z.string(),
  order_id: z.string().nullable(),
  risk: Checks.risk.nullable(),
  reasons: Checks.reasons,
});
export type ConfirmResult = z.infer<typeof ConfirmResult>;

export const SkipResult = z.strictObject({ ...envelope, proposal_id: z.string(), skipped: z.literal(true) });
export type SkipResult = z.infer<typeof SkipResult>;
