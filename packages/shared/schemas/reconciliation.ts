// Reconciliation: screen 39 (APP-239, ADR-026). What Alpaca has beside what Pentad's records say, from the last comparison in the journal.
import { z } from 'zod';
import { envelope, time } from './common.ts';
import { Difference, MissingOrder } from './differences.ts';

export const Reconciliation = z.strictObject({
  ...envelope,
  connected: z.boolean(),
  /**
   * What the last comparison that finished found. `never`: none has. `accepted`: it found something, the Owner took Alpaca's figures
   * over, and the next comparison is still to come.
   */
  state: z.enum(['never', 'match', 'apart', 'accepted']),
  compared_at: time.nullable(),
  /** The last try, when it came to no end: `compared_at` is then the one before it, and what has changed since is not known. */
  failed_at: time.nullable(),
  differences: z.array(Difference),
  orders: z.array(MissingOrder),
  /** So many finished comparisons in a row found something. From the second on, trading stops (BRK-031). */
  rounds: z.int().min(0),
  /** What was done in the account outside Pentad and waits for the Owner's answer on Order history (BRK-032). */
  questions: z.array(z.strictObject({ id: z.string(), text: z.string(), at: time })),
  /** Trading is stopped, for whatever reason. */
  switch_on: z.boolean(),
});
export type Reconciliation = z.infer<typeof Reconciliation>;
