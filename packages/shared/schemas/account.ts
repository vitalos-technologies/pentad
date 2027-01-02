// Broker and account: screen 44 (APP-244, ADR-026). Never an account number, a key or a part of one: there is no field for it.
import { z } from 'zod';
import { cents, envelope, time } from './common.ts';
import { Reconciliation } from './reconciliation.ts';
import { Agents } from './trading.ts';

const yes = z.boolean().nullable();
export const BrokerPage = z.strictObject({
  ...envelope,
  /** The same closed list as on Agents. That the app is signed in says nothing about it. */
  state: Agents.shape.broker.shape.state,
  /** The last time it answered well. */
  answered_at: time.nullable(),
  live_locked: z.boolean(),
  /** What the account lets Pentad do, as Alpaca said it just now. Null: it did not answer. A single null: it did not say. */
  allows: z.strictObject({ trading: z.boolean(), fractions: yes, shorting: z.boolean(), borrowing: z.boolean() }).nullable(),
  /** The figure of the Cash ledger. */
  buying_power_cents: cents.nullable(),
  /** The last comparison with Pentad's records, as on Reconciliation. */
  compared: z.strictObject({ state: Reconciliation.shape.state, compared_at: time.nullable(), failed_at: time.nullable() }),
});
export type BrokerPage = z.infer<typeof BrokerPage>;
