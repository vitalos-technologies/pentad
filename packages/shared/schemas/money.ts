// The screens that say where the money is and where a change came from (ADR-026: 25 Allocation, 26 Profit and loss).
import { z } from 'zod';
import { bps, cents, decimal, envelope, named, time } from './common.ts';
import { ScoreRange } from './reports.ts';

/** `label` is ours for coins and for shares without a stored sector. */
const slice = z.strictObject({ label: z.string(), value_cents: cents, weight_bps: bps });
export const Allocation = z.strictObject({
  ...envelope,
  /** Of when all of it is: one read of the broker, or the newest stored values. Null: nothing is known, and all below is empty. */ valued_at: time.nullable(),
  /** Cash and every holding that has a price. */ total_cents: cents.nullable(),
  /** Holdings without a price. While there is one, the weights are of a total that is too small. */ not_valued: z.array(z.string()),
  cash: z.strictObject({ value_cents: cents, weight_bps: bps }).nullable(),
  /** Largest first; one without a price comes last. */
  names: z.array(z.strictObject({ ...named, class: z.enum(['share', 'coin']), sector: z.string().nullable(), value_cents: cents.nullable(), weight_bps: bps.nullable(), /** Worked out from cents, not from the rounded weight. */ over_limit: z.boolean().nullable() })),
  /** Shares and coins, and the sectors, of the same total. */ classes: z.array(slice), sectors: z.array(slice),
  /** The most one name may be when it is bought. It can grow past that by itself, and nothing is sold for it. */ max_position_bps: bps,
});
export type Allocation = z.infer<typeof Allocation>;

export const ProfitLoss = z.strictObject({
  ...envelope, range: ScoreRange,
  /** From one US close to another. Null while there are not two of them. */
  period: z.strictObject({ from: z.iso.date(), to: z.iso.date(), from_cents: cents, to_cents: cents }).nullable(),
  /** The parts add up to `change_cents`. */
  parts: z.strictObject({
    change_cents: cents,
    /** Gains made by selling, and the change in what is still held against its cost. Null when a cost is not known: `gain_cents` is the two together. */ made_cents: cents.nullable(), open_cents: cents.nullable(), gain_cents: cents,
    income_cents: cents, /** Below zero: taken. */ fees_cents: cents, /** Paid in less taken out. Never a gain. */ paid_cents: cents, not_explained_cents: cents,
  }).nullable(),
  /** Names whose cost is not known, so that the gains are not told apart. */ cost_not_known: z.array(z.string()),
  /** What "not explained" is made of: names whose number held fits no record, and cash. */ not_explained: z.strictObject({ names: z.array(z.string()), cash_cents: cents }),
  /** Largest gain first; a name that is not explained has none and comes last. */
  names: z.array(z.strictObject({ ...named, made_cents: cents.nullable(), open_cents: cents.nullable(), gain_cents: cents.nullable() })),
});
export type ProfitLoss = z.infer<typeof ProfitLoss>;

export const PortfolioHistory = z.strictObject({
  ...envelope,
  /** Every day New York traded since the first stored close, newest first. A day without a record is a gap: `value_cents` is null, and nothing stands in for it. */
  days: z.array(z.strictObject({ date: z.iso.date(), value_cents: cents.nullable(), /** Against the stored close before it. */ change_cents: cents.nullable() })),
  /** The day asked for, or the newest that has a record. Null: that day has none. */
  day: z.strictObject({
    date: z.iso.date(), taken_at: time, value_cents: cents, cash_cents: cents,
    holdings: z.array(z.strictObject({ ...named, qty: decimal, value_cents: cents, weight_bps: bps })),
    /** The stored close before it. It is not always the day before. Null for the first. */ since: z.iso.date().nullable(),
    /** What happened after that close and up to this one, oldest first. `day_only`: the broker gave a day and no time. */
    events: z.array(z.strictObject({ at: time, day_only: z.boolean(), kind: z.enum(['buy', 'sell', 'dividend', 'fee', 'money', 'split', 'other']), symbol: z.string().nullable(), qty: decimal.nullable(), /** Below zero: out of the account. */ cents: cents.nullable(), /** False for what was done in the broker's own app. */ ours: z.boolean() })),
  }).nullable(),
});
export type PortfolioHistory = z.infer<typeof PortfolioHistory>;

/** With few cases there is only the count, and `ranked` is false: those stand by name, after the others. */
const hits = { right: z.int().min(0), final: z.int().min(0), ranked: z.boolean() };
const earned = { gain_cents: cents, /** Orders that sold. One that was filled in parts is one. */ sales: z.int().min(0), ranked: z.boolean() };
export const Performance = z.strictObject({
  ...envelope, range: ScoreRange,
  period: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).nullable(),
  /** From this many cases on they are ranked. */ enough: z.int().min(1),
  /** How often a final call or check was right. It says nothing of money. */
  right: z.strictObject({ checks: z.array(z.strictObject({ check: z.enum(['fundamentals', 'sentiment', 'technicals']), ...hits })), names: z.array(z.strictObject({ ...named, ...hits })), sectors: z.array(z.strictObject({ label: z.string(), ...hits })) }),
  /** What came of the trades: gains made and open, as on Profit and loss. Names it can't explain are named there and are not here. */
  earned: z.strictObject({ names: z.array(z.strictObject({ ...named, ...earned })), sectors: z.array(z.strictObject({ label: z.string(), ...earned })), left_out: z.array(z.string()) }),
});
export type Performance = z.infer<typeof Performance>;
