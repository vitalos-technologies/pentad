// Position protection: screen 38 (APP-238, ADR-026). What is confirmed at the broker and what the software watches are two things.
import { z } from 'zod';
import { decimal, envelope, named, time } from './common.ts';

export const Protected = z.strictObject({
  name: z.strictObject(named), qty: decimal, unit: z.enum(['shares', 'units']),
  /** What Alpaca showed as resting in this very read. `selling`: no stop-loss, because Pentad's own sale of all of it is open there. `crumb`: too little of a coin for any order. `unknown`: its list of orders could not be read. */
  broker: z.strictObject({ state: z.enum(['whole', 'part', 'none', 'selling', 'crumb', 'unknown']), covers: decimal.nullable(), stop: decimal.nullable() }),
  /** A stop-loss is written down or sent, and Alpaca does not show it. That is no protection yet. */
  sent: z.boolean(),
  /**
   * The software sells at `stop` when no stop-loss rests. `closed`: New York is closed, and it can't sell a share. `late`: no good round for ten minutes. `buying`: the rest of its buy is still open.
   * `blocked`: Alpaca has blocked the account, so nothing can be sold.
   * `no_price`: no price from the last fifteen minutes, or for a share none since today's opening. `not_ours`: Pentad did not buy it and does not watch it.
   */
  watch: z.strictObject({ state: z.enum(['on', 'closed', 'late', 'buying', 'blocked', 'no_price', 'not_ours', 'unknown']), stop: decimal.nullable(), priced_at: time.nullable() }),
});
export type Protected = z.infer<typeof Protected>;

/** The least protected first. `holdings` is null when what is held could not be read, or no broker is connected: never an empty list. */
export const Protection = z.strictObject({ ...envelope, connected: z.boolean(), holdings: z.array(Protected).nullable() });
export type Protection = z.infer<typeof Protection>;
