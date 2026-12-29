// The passkey at "Confirm order" (docs/adr/018-passkey-at-confirm.md). Every byte string is base64url without padding.
import { z } from 'zod';
import { envelope, time } from './common.ts';

const bytes = z.string().regex(/^[A-Za-z0-9_-]+$/).max(4096);

/** What the phone signed. It is good for one change, once. */
export const Proof = z.strictObject({ passkey_id: bytes, client_data: bytes, authenticator_data: bytes, signature: bytes });
export type Proof = z.infer<typeof Proof>;

/** A question for the phone to sign, and the passkeys that may sign it. */
const question = { challenge: bytes, passkey_ids: z.array(bytes) };

/** `POST /api/proposals/:id/challenge`: for the figures in its body and nothing else. */
export const OrderChallenge = z.strictObject({ ...envelope, ...question, rp_id: z.string(), expires_at: time });
export type OrderChallenge = z.infer<typeof OrderChallenge>;

/** `GET /api/passkeys`, and the answer to every change about them. */
export const Passkeys = z.strictObject({
  ...envelope,
  passkeys: z.array(z.strictObject({ id: bytes, name: z.string(), created_at: time })),
  /** Whether there has ever been one. Only the very first is made without a proof. */
  ever: z.boolean(),
  /** What happened to the passkeys in the last 7 days. Every screen shows the texts as they are. */
  notices: z.array(z.strictObject({ id: z.string(), kind: z.enum(['added', 'removed', 'reset']), text: z.string(), at: time })),
  /** A reset that was asked for: between `opens_at` and `closes_at` one passkey can be made without an old one. */
  reset: z.strictObject({ asked_at: time, opens_at: time, closes_at: time }).nullable(),
});
export type Passkeys = z.infer<typeof Passkeys>;

/** `POST /api/passkeys/challenge`: what making a passkey needs. `prove` is null only for the first one, and while a reset is open. */
export const PasskeyChallenge = z.strictObject({ ...envelope, challenge: bytes, rp_id: z.string(), user_id: bytes, existing_ids: z.array(bytes), prove: z.strictObject(question).nullable() });
export type PasskeyChallenge = z.infer<typeof PasskeyChallenge>;

/** The body of `POST /api/passkeys`. */
export const NewPasskey = z.strictObject({ name: z.string().trim().min(1).max(40), id: bytes, client_data: bytes, authenticator_data: bytes, proof: Proof.nullable() });
export type NewPasskey = z.infer<typeof NewPasskey>;
