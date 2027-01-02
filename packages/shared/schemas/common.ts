// The pieces every answer's shape is made of.
import { z } from 'zod';

export const cents = z.int();
export const bps = z.int();
export const decimal = z.string().regex(/^\d+(\.\d+)?$/);
export const time = z.iso.datetime();

/** On every successful answer (API-003). `sample` is true only while the demo fixture is being served. */
export const mode = z.enum(['paper', 'live']);
export const envelope = { as_of: time, mode, sample: z.boolean() };

/** There only when it is so: no newer price may be asked for now, because the screens' share of Alpaca's day is used up (docs/60). */
export const askedOut = { no_newer_prices: z.literal(true).optional() };

export const Signal = z.enum(['+', '=', '-', 'none']);
export const Call = z.enum(['buy', 'hold', 'sell']);
/** Why trading is stopped: the Owner did it, or what Pentad found. */
export const switchCause = z.enum(['owner', 'reconciliation', 'broker', 'overspend', 'no_stop', 'journal']);
export const runStatus = z.enum(['scheduled', 'running', 'complete', 'degraded', 'failed']);
/** The mockup's drawn marks, for the invented sample names only. Real names get their first letter (APP-013). */
const logo = z.strictObject({ bg: z.string(), fg: z.string(), glyph: z.string() }).nullable();
/** A name as a row shows it. `sub` is its second line: the company, or "Orbit · Crypto" for a coin. */
export const named = { symbol: z.string(), sub: z.string(), logo };
export const ChartRange = z.enum(['1D', '1W', '1M', '3M', '1Y', 'All']);
export type ChartRange = z.infer<typeof ChartRange>;

/**
 * What speaks most against a buy or a sale, from the evening it was made in (APP-266): a check that says the opposite, or is `undecided`, with its
 * label, or else the strongest figure against it, in the sentence that code wrote with the verdict. Null when nothing does.
 */
export const Against = z.strictObject({ check: z.enum(['fundamentals', 'sentiment', 'technicals']), undecided: z.boolean(), label: z.string().nullable(), fact: z.string().nullable() });
export type Against = z.infer<typeof Against>;

/** One of the five risk checks, as packages/core/risk returns it. A failed one says why (RSK-004). */
export const Check = z.strictObject({
  key: z.enum(['position_limit', 'stop_loss', 'new_trades', 'daily_loss', 'kill_switch']),
  label: z.string(), ok: z.boolean(), value: z.string(), title: z.string().optional(), text: z.string().optional(),
});
export type Check = z.infer<typeof Check>;

/** A provider's credit in its own words, with its link, when its figures are among what is shown, or may be in what an agent wrote of it (DAT-043). */
export const credit = z.strictObject({ text: z.string(), url: z.url({ protocol: /^https$/ }) }).nullable();
/** Why it expired: a newer run took its place, trading was stopped, the daily loss limit was reached, or it was not confirmed before the next run was due. Null when it has not expired, or when nobody knows. */
/** Who made a proposal, and the order from it: null is the agents, `owner` the Owner by hand (ADR-036). */
export const origin = z.literal('owner').nullable();
export const expired_because = z.enum(['newer_run', 'stopped', 'daily_loss', 'too_old', /** An order by hand that had no passkey within its ten minutes. */ 'own_lapsed']).nullable();
