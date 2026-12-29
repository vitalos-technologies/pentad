// Accepting the broker's account as it is, after a difference that nothing explains stopped trading (BRK-031, ADR-018).
import { z } from 'zod';
import { cents, envelope, time } from './common.ts';
import { Proof } from './passkeys.ts';

/** Below zero when Pentad's records say that more was sold than bought. */
const qty = z.string().regex(/^-?\d+(\.\d+)?$/);
/** What Alpaca has and what Pentad's records say. */
export const Difference = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('cash'), alpaca_cents: cents, pentad_cents: cents }),
  z.strictObject({ kind: z.literal('holding'), symbol: z.string(), alpaca_qty: qty, pentad_qty: qty }),
]);
export type Difference = z.infer<typeof Difference>;

/** An order that only one of the two has as open. Pentad's own can be accepted as gone; one that is open at Alpaca never can. */
export const MissingOrder = z.strictObject({ id: z.string(), symbol: z.string(), open_at: z.enum(['pentad', 'alpaca']) });
export type MissingOrder = z.infer<typeof MissingOrder>;
/** What the Owner accepts at once. */
export interface Apart { differences: Difference[]; orders: MissingOrder[] }

/** `GET /api/differences`, and the answer after they were accepted: then both lists are empty. */
export const Differences = z.strictObject({
  ...envelope,
  /** When the last comparison that finished was made. Null before the first. */
  compared_at: time.nullable(),
  differences: z.array(Difference),
  orders: z.array(MissingOrder),
  /** The last comparison finished well and found nothing. Two empty lists alone do not say that: they may only just have been accepted. */
  settled: z.boolean(),
  /** Only while the last comparison went through and is less than two minutes old, and Alpaca has said twice that it has none of `orders`: otherwise the button is not there. */
  can_accept: z.boolean(),
});
export type Differences = z.infer<typeof Differences>;

/** The body of `POST /api/differences/challenge`: exactly what the screen shows. It answers as for an order (`OrderChallenge`), 409 `figures_moved` when they are no longer these, and 409 `not_now` when `can_accept` is false. */
const shown = { differences: z.array(Difference), orders: z.array(MissingOrder).default([]) };
const some = (a: Apart): boolean => a.differences.length + a.orders.length > 0;
export const AcceptAsked = z.strictObject(shown).refine(some);
/** The body of `POST /api/differences/accept`. Trading stays stopped until the Owner resumes it. */
export const AcceptSent = z.strictObject({ ...shown, proof: Proof.nullable().default(null) }).refine(some);
export type AcceptSent = z.input<typeof AcceptSent>;
