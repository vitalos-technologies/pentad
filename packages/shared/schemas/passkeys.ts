// The passkey at "Confirm order" (docs/adr/018-passkey-at-confirm.md). Every byte string is base64url without padding.
import { z } from 'zod';
import { envelope, time } from './common.ts';

const bytes = z.string().regex(/^[A-Za-z0-9_-]+$/).max(4096);

/** What the phone signed. It is good for one change, once. */
export const Proof = z.strictObject({ passkey_id: bytes, client_data: bytes, authenticator_data: bytes, signature: bytes });
export type Proof = z.infer<typeof Proof>;

/** A question for the phone to sign, and the passkeys that may sign it. */
const question = { challenge: bytes, passkey_ids: z.array(bytes) };

/** `POST /api/proposals/:id/challenge`: for the figures in its body and nothing else. `POST /api/switch/challenge` answers the same, for ending the stop in its body. */
export const OrderChallenge = z.strictObject({ ...envelope, ...question, rp_id: z.string(), expires_at: time });
export type OrderChallenge = z.infer<typeof OrderChallenge>;

const state = {
  ...envelope,
  /**
   * `restored`: the database came from a backup, so no passkey made before counts, and `passkeys` is empty until a new one is made.
   * `unknown`: what says which passkeys count cannot be read, so for now none does (ADR-018, section 2).
   */
  standing: z.enum(['ok', 'restored', 'unknown']),
  /** Those that count. */
  passkeys: z.array(z.strictObject({ id: bytes, name: z.string(), created_at: time })),
  /** Whether there has ever been one. Only the very first is made without a proof. */
  ever: z.boolean(),
  /** What happened to the passkeys in the last 7 days. Every screen shows the texts as they are. */
  notices: z.array(z.strictObject({ id: z.string(), kind: z.enum(['added', 'removed', 'code', 'reset', 'other']), text: z.string(), at: time })),
  /** Whether the Owner has a recovery code: one that he typed back after it was shown. */
  code: z.boolean(),
  /** A reset that was asked for: between `opens_at` and `closes_at` one passkey can be made with the recovery code in place of an old one. */
  reset: z.strictObject({ asked_at: time, opens_at: time, closes_at: time }).nullable(),
};
/** `GET /api/passkeys`, and the answer to every change about them. */
export const Passkeys = z.strictObject(state);
export type Passkeys = z.infer<typeof Passkeys>;

/** `POST /api/passkeys` and `POST /api/passkeys/code`: the recovery code, shown this once. No answer with a code in it is kept, so a repeat gets 409 `in_progress`. */
export const NewCode = z.strictObject({ ...state, new_code: z.string() });
export type NewCode = z.infer<typeof NewCode>;

/** The body of `POST /api/passkeys/code`. */
export const Proved = z.strictObject({ proof: Proof });

/** The recovery code as the Owner types it. The Worker reads it kindly (case, spaces, dashes, O for 0), so the app sends it as it is. The body of `POST /api/passkeys/code/confirm` and of `POST /api/passkeys/reset`. */
const typed = z.string().trim().min(1).max(80);
export const TypedCode = z.strictObject({ code: typed });

/** The body of `POST /api/passkeys/challenge`: what the Owner will show that he is the Owner. `code` is for an open reset. */
export const AddWith = z.strictObject({ with: z.enum(['passkey', 'code']) });
/** Its answer: what making a passkey needs. `prove` is null for the very first one, and with the recovery code. */
export const PasskeyChallenge = z.strictObject({ ...envelope, challenge: bytes, rp_id: z.string(), user_id: bytes, existing_ids: z.array(bytes), prove: z.strictObject(question).nullable() });
export type PasskeyChallenge = z.infer<typeof PasskeyChallenge>;

/** The body of `POST /api/passkeys`. */
export const NewPasskey = z.strictObject({ name: z.string().trim().min(1).max(40), id: bytes, client_data: bytes, authenticator_data: bytes, proof: Proof.nullable(), code: typed.nullable() });
export type NewPasskey = z.infer<typeof NewPasskey>;
