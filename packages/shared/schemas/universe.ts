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
    /** In the list's own order: each group from the most traded on. */
    comes_in: z.array(name.extend({ group: z.enum(['us', 'global', 'crypto']) })),
    /** `held`: it is in the portfolio. It stays there with its stop-loss and can be sold, and Pentad buys no more of it. */
    goes_out: z.array(name.extend({ held: z.boolean() })),
    /** Who was left out for want of an answer, by reason. Those the rules leave out are not named. */
    left_out: z.array(z.strictObject({ reason: z.string(), symbols: z.array(z.string()) })),
    /** False once it has waited too long: then it can only be built again. */
    can_use: z.boolean(),
  }).nullable(),
  /** The list in force, and how many names came in and went out with it. Null: there is none yet. */
  in_force: z.strictObject({ version: z.string(), comes_in: z.int().min(0), goes_out: z.int().min(0) }).nullable(),
  /** A build is running: no button works until it has ended. */
  building: z.boolean(),
  /** How far that build is: the companies whose record at SEC has been read, of all it asks for. Nearly all of its time goes there. */
  progress: z.strictObject({ read: z.int().min(0), of: z.int().min(1) }).nullable(),
  /** How often a build can still be asked for today. */
  builds_left: z.int().min(0),
  /** Why the last build that was asked for ended without a list, for the Owner to read. */
  failed: z.string().nullable(),
});
export type WaitingList = z.infer<typeof WaitingList>;

/** The body of `POST /api/universe/let-in`: the name of the list on the screen. `POST /api/universe/build` takes nothing. */
export const LetInSent = z.strictObject({ name: listName });
export type LetInSent = z.infer<typeof LetInSent>;
