// Cash ledger: screen 24 (APP-224, ADR-026). The cash at the start and each thing that changed it, once.
import { z } from 'zod';
import { cents, decimal, envelope, named, time } from './common.ts';

export const CashFilter = z.enum(['all', 'trades', 'income', 'transfers', 'other']);
export type CashFilter = z.infer<typeof CashFilter>;
/** Where a page begins: the `next` of the one before, unchanged. */
export const CashCursor = z.string().max(80).regex(/^\d{4}-\d\d-\d\dT[\d:.]+Z~\w+:\d+$/);

/** `outside`: a trade in Alpaca's own app. `accepted`: a difference that the Owner took over. `other`: whatever else the broker booked. */
export const CashWhat = z.enum(['bought', 'sold', 'outside', 'dividend', 'fee', 'paid_in', 'paid_out', 'accepted', 'other']);
export type CashWhat = z.infer<typeof CashWhat>;

export const Cash = z.strictObject({
  ...envelope,
  connected: z.boolean(),
  /** What Alpaca said now, and what Pentad's records come to. Null: not read, or no record yet. The two can be apart for a day while a coin's fee is due. */
  at_alpaca_cents: cents.nullable(), by_records_cents: cents.nullable(),
  /** Held back for open orders and live approvals: the risk gate's own figure. It is no line below, because no cash has moved. */
  reserved_cents: cents.min(0).nullable(),
  /** What a buy may still use: the cash at Alpaca less what is held back. Null when either isn't known. */
  buying_power_cents: cents.nullable(),
  start: z.strictObject({ at: time, cents }).nullable(),
  /** Newest first. Above zero came in. `after_cents` is the cash by the records after it, whatever is filtered. */
  items: z.array(z.strictObject({
    id: z.string(), at: time, /** Alpaca gives a day and no time. */ day_only: z.boolean(), what: CashWhat, name: z.strictObject(named).nullable(), qty: decimal.nullable(), amount_cents: cents, after_cents: cents, order: z.string().nullable(),
  })),
  next: CashCursor.nullable(),
});
export type Cash = z.infer<typeof Cash>;
