// Screen 31 (APP-231): each time a name was held, from the first buy to nothing.
import { z } from 'zod';
import { bps, cents, envelope, named, time } from './common.ts';

export const ClosedPosition = z.strictObject({
  id: z.string(), /** The sale that left nothing. */ at: time, /** The first buy. Null: what was sold was bought in no record. */ from: time.nullable(),
  name: z.strictObject(named), /** Buys and sales, each part of an order by itself. */ fills: z.int().min(0), bought_cents: cents, sold_cents: cents,
  /** What the sales brought in, less what they took of the cost. Null: not known, as after shares that came in without a trade. */ gain_cents: cents.nullable(), gain_bps: bps.nullable(),
});
export type ClosedPosition = z.infer<typeof ClosedPosition>;
export const ClosedPositions = z.strictObject({ ...envelope, items: z.array(ClosedPosition), next: z.string().nullable(), /** Names of which nothing is held any more, and no record says how that came. */ not_told: z.array(z.string()) });
export type ClosedPositions = z.infer<typeof ClosedPositions>;
