// A new list of names that waits for the Owner's word (ENG-006).
import { z } from 'zod';
import { envelope } from './common.ts';

const count = z.int().min(0);
const name = z.strictObject({ symbol: z.string(), name: z.string() });

export const WaitingList = z.strictObject({
  ...envelope,
  /** Null: nothing waits, so there is no card. Always so on the sample. */
  waiting: z.strictObject({
    /** Goes back as it came: the list the Owner looked at, and no other. */
    name: z.string(),
    built_on: z.iso.date(),
    /** No list is in force yet. */
    first: z.boolean(),
    counts: z.strictObject({ us: count, global: count, crypto: count }),
    comes_in: z.array(name),
    /** The held ones first. */
    goes_out: z.array(name.extend({ held: z.boolean() })),
    /** Why, in words that a colon and the symbols follow: "no address at SEC". */
    left_out: z.array(z.strictObject({ reason: z.string(), symbols: z.array(z.string()) })),
    /** False once it has waited more than three days. */
    can_use: z.boolean(),
    building: z.boolean(),
    /** Of three a day. */
    builds_left: count,
  }).nullable(),
});
export type WaitingList = z.infer<typeof WaitingList>;
