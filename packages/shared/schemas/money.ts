// The screens that say where the money is and where a change came from (ADR-026: 25 Allocation, 26 Profit and loss).
import { z } from 'zod';
import { bps, cents, envelope, named, time } from './common.ts';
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
