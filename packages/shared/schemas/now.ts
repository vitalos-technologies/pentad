// What an open page asks for by itself, all day long (APP-018).
import { z } from 'zod';
import { cents, envelope, named, runStatus, time } from './common.ts';
import { place } from './reports.ts';

const count = z.int().min(0);

/** `GET /api/now`. It reads the database only, and asking for it never counts as a visit (APP-019). */
export const Now = z.strictObject({
  ...envelope,
  /** False while `SCREEN_REFRESH` is off: an open page then stops asking. */
  refresh: z.boolean(),
  /** 100 at most, as many as the screen shows. */
  unread: count,
  /** Null before the first one. `done` and `total` are names, and null unless it is running. */
  run: z.strictObject({ status: runStatus, done: count.nullable(), total: count.nullable() }).nullable(),
  /** Proposals that can still be approved. */
  waiting: count,
  /** Orders that wait for their end. A resting stop-loss is none. */
  open_orders: count,
  stopped: z.boolean(),
  /** What the line under the top bar says (APP-024). No amount and no free text. */
  safety: z.strictObject({
    /** Null while trading is not stopped. */
    why: z.enum(['owner', 'reconciliation', 'broker', 'overspend', 'no_stop', 'journal']).nullable(),
    /** The daily loss limit: selling goes on. */
    buys_stopped: z.boolean(),
    /** Empty when every holding has one; null when that is not known. */
    no_stop: z.array(z.strictObject({ symbol: z.string(), /** A new one is on its way. */ placing: z.boolean() })).nullable(),
  }).optional(),
  /** Another word as soon as any record behind the screens has changed. It says nothing else. What changes by the clock alone is not in it. */
  mark: z.string().min(1),
});
export type Now = z.infer<typeof Now>;

const kind = z.enum(['orders', 'research', 'alerts', 'system']);
export const ActivityFilter = z.enum(['all', ...kind.options]);
export type ActivityFilter = z.infer<typeof ActivityFilter>;
/** Where a page begins: the `next` of the one before, unchanged. */
export const ActivityCursor = z.string().max(300).regex(/^\d{4}-\d\d-\d\dT[\d:.]+Z~[\w:./-]+$/);

/** `GET /api/activity` (APP-125), newest first. */
export const Activity = z.strictObject({
  ...envelope,
  items: z.array(z.strictObject({
    /** The same between two reads. */
    id: z.string(), kind, at: time,
    /** One plain sentence. It never holds the Owner's money: that is in `amount_cents` alone, so that the eye can hide it (APP-015). A price for one share can stand here. */
    text: z.string(),
    /** Without a sign. The sentence says which way it went. */
    amount_cents: cents.min(0).nullable(),
    name: z.strictObject(named).nullable(),
    link: place,
  })).max(30),
  /** Null on the last page. */
  next: ActivityCursor.nullable(),
});
export type Activity = z.infer<typeof Activity>;
