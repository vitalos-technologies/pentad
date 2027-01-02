// Screen 47 (APP-247): how five parts of Pentad stand, each by itself. States and times only: no text of an error, no address, no name of a key.
import { z } from 'zod';
import { envelope, time } from './common.ts';

/** In the order they are shown. */
export const PARTS = ['prices', 'research', 'broker', 'comparison', 'notifications'] as const;
/**
 * `ok`: the last try went well. `bad`: it did not. `late`: the last good one is older than it should be. `off`: not in use yet.
 * `unknown`: it could not be told, which is never the same as well.
 */
export const PartState = z.enum(['ok', 'bad', 'late', 'off', 'unknown']);
export type PartState = z.infer<typeof PartState>;

export const System = z.strictObject({
  ...envelope,
  /** Every part once. `last_good_at` is null when it has never gone well. */
  parts: z.array(z.strictObject({ part: z.enum(PARTS), state: PartState, last_good_at: time.nullable() })).length(PARTS.length),
});
export type System = z.infer<typeof System>;
