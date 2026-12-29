// A list of names that waits for the Owner's word (ADR-019). The card on Agents is there only while one waits.
import { z } from 'zod';
import { envelope } from './common.ts';

const name = z.strictObject({ symbol: z.string(), name: z.string() });
const listName = z.string().regex(/^\d{4}-\d{2}-\d{2}-[0-9a-f]{16}$/);

/** `GET /api/universe/waiting`, and the answer to both changes. */
export const WaitingList = z.strictObject({
  ...envelope,
  /** The newest list that waits, or null: then there is no card. */
  waiting: z.strictObject({
    /** What "Use this list" sends back, exactly. */
    name: listName,
    built_on: z.iso.date(),
    /** No list is in force yet. Then every name comes in. */
    first: z.boolean(),
    counts: z.strictObject({ us: z.int().min(0), global: z.int().min(0), crypto: z.int().min(0) }),
    comes_in: z.array(name),
    /** `held`: it is in the portfolio. It stays there with its stop-loss and can be sold, and Pentad buys no more of it. */
    goes_out: z.array(name.extend({ held: z.boolean() })),
    /** Who was left out for want of an answer, by reason. Those the rules leave out are not named. */
    left_out: z.array(z.strictObject({ reason: z.string(), symbols: z.array(z.string()) })),
    /** False once it has waited too long: then it can only be built again. */
    can_use: z.boolean(),
    /** A build is running: neither button works until it has ended. */
    building: z.boolean(),
    /** How often "Build it again" can still be pressed today. */
    builds_left: z.int().min(0),
  }).nullable(),
  /** The list in force, and how many names came in and went out when it did: for the first one all of them, and none. Null while there is none. */
  in_force: z.strictObject({ version: z.string(), comes_in: z.int().min(0), goes_out: z.int().min(0) }).nullable(),
  /** The same two as in `waiting`, also when nothing waits. */
  building: z.boolean(), builds_left: z.int().min(0),
  /** A sentence for the Owner when the last build they asked for ended without a list and none has come since, or null. */
  failed: z.string().nullable(),
});
export type WaitingList = z.infer<typeof WaitingList>;

/** The body of `POST /api/universe/let-in`: the name of the list on the screen. `POST /api/universe/build` takes nothing. */
export const LetInSent = z.strictObject({ name: listName });
export type LetInSent = z.infer<typeof LetInSent>;
