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

/** `GET /api/differences`, and the answer after they were accepted: then the list is empty. */
export const Differences = z.strictObject({
  ...envelope,
  /** When the last comparison that finished was made. Null before the first. */
  compared_at: time.nullable(),
  differences: z.array(Difference),
  /** Only while the last comparison went through and is less than two minutes old: otherwise the button is not there. */
  can_accept: z.boolean(),
});
export type Differences = z.infer<typeof Differences>;

/** The body of `POST /api/differences/challenge`: exactly what the screen shows. It answers as for an order (`OrderChallenge`), 409 `figures_moved` when they are no longer these, and 409 `not_now` when `can_accept` is false. */
export const AcceptAsked = z.strictObject({ differences: z.array(Difference).min(1) });
/** The body of `POST /api/differences/accept`. Trading stays stopped until the Owner resumes it. */
export const AcceptSent = AcceptAsked.extend({ proof: Proof.nullable().default(null) });
export type AcceptSent = z.infer<typeof AcceptSent>;
