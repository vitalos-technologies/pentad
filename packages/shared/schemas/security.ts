import { z } from 'zod';
import { envelope, time } from './common.ts';

/** `GET /api/security` (APP-245). Never an id, a key, a counter, a code or its hash. */
export const Security = z.strictObject({
  ...envelope,
  /** As in `GET /api/passkeys`. */
  standing: z.enum(['ok', 'restored', 'unknown']),
  /** Those that count. `for` is a word from this list; a purpose that is not on it is `other`. */
  passkeys: z.array(z.strictObject({ name: z.string(), created_at: time, last_used: z.strictObject({ at: time, for: z.enum(['order', 'resume', 'figures', 'passkey', 'code', 'other']) }).nullable() })),
  /** The recovery code that works: since when. Null when none does. */
  code_since: time.nullable(),
  /** A newer one was shown and never typed back, so it does not count. */
  code_waits: z.boolean(),
});
export type Security = z.infer<typeof Security>;
