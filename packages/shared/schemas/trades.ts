// Screen 30 (APP-230): every fill, and the fees the broker took by the day.
import { z } from 'zod';
import { cents, decimal, envelope, named, time } from './common.ts';

export const TradeFilter = z.enum(['all', 'buys', 'sells', 'fees']);
export type TradeFilter = z.infer<typeof TradeFilter>;
/** One ticker, as it is picked from `names`. What the Owner types is never sent: the Worker's logs keep the addresses that are asked for. */
export const TradeName = z.string().regex(/^[A-Z0-9][A-Z0-9./-]{0,19}$/);

export const TradeRow = z.strictObject({
  id: z.string().regex(/^[fx]:\d+$/), kind: z.enum(['fill', 'fee']),
  at: time, /** The broker gave a day and no time. */ day_only: z.boolean(),
  /** Null: a fee of the whole account. */ name: z.strictObject(named).nullable(),
  /** Null for a fee. */ side: z.enum(['buy', 'sell']).nullable(),
  /** Of a fee only where it was taken in the coin. */ qty: decimal.nullable(), unit: z.enum(['shares', 'units']).nullable(), price: decimal.nullable(),
  /** What moved, without a sign. Null: the broker did not say. */ amount_cents: cents.min(0).nullable(),
  /** A fee that was given back. */ returned: z.boolean(),
  /** Null for what was done in the broker's own app, which has no order here. */ order_id: z.string().nullable(),
  /** Which fill of its order this is. Null when the order has only this one. */ part: z.strictObject({ n: z.int().min(1), of: z.int().min(2) }).nullable(),
});
export type TradeRow = z.infer<typeof TradeRow>;
/** Newest first. `next` is where the page after this one begins, null on the last. */
export const Trades = z.strictObject({ ...envelope, items: z.array(TradeRow), next: z.string().nullable(), /** Every name that has a row in this list, by ticker, whatever is asked for. The phone searches here. */ names: z.array(z.strictObject(named)) });
export type Trades = z.infer<typeof Trades>;
