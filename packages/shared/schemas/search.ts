// What Search looks through (APP-222). The phone gets it whole and searches it itself, so what is typed never leaves it.
import { z } from 'zod';
import { Call, envelope, named, time } from './common.ts';
import { Order } from './trading.ts';

export const SearchIndex = z.strictObject({
  ...envelope,
  /** Every name Pentad covers or has covered. */
  names: z.array(z.strictObject({ ...named, name: z.string(), held: z.boolean(), /** In the list that is in force now. */ covered: z.boolean() })),
  /** The newest ones, as Order history has them. */
  orders: z.array(Order.pick({ id: true, symbol: true, side: true, status: true, filled_qty: true, created_at: true, outside: true })),
  /** There are older orders than these. */
  more_orders: z.boolean(),
  /** The newest decision on each name. */
  decisions: z.array(z.strictObject({ symbol: z.string(), run_id: z.string(), call: Call, at: time })),
});
export type SearchIndex = z.infer<typeof SearchIndex>;
