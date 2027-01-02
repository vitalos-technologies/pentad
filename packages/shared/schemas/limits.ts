// Screen 65: the limits the Owner can change (ADR-033, APP-289).
import { z } from 'zod';
import { LIMIT_NAMES, isOffered } from '@pentad/core/limits';
import { envelope, time } from './common.ts';
import { Proof } from './passkeys.ts';

/** In basis points, and in millionths of a dollar for the AI budget. */
const value = z.int().positive();
export const Limit = z.strictObject({
  name: z.enum(LIMIT_NAMES),
  /** What the risk gate and the evenings go by now. */
  in_force: value,
  /** What the Owner has settled on. Another one than `in_force` is kept and doesn't count yet. */
  kept: value,
  /** A raise on top of it that hasn't waited its 12 hours yet, and the earliest it may count. */
  waits: z.strictObject({ value, counts_from: time, made_at: time }).nullable(),
});
export type Limit = z.infer<typeof Limit>;
export const Limits = z.strictObject({
  ...envelope, limits: z.array(Limit).length(LIMIT_NAMES.length),
  /** Why none can be raised now: trading is stopped, or the daily loss limit was reached. Lowering always works. */
  no_raise: z.enum(['stopped', 'loss_limit']).nullable(),
});
export type Limits = z.infer<typeof Limits>;

const Change = z.strictObject({ name: z.enum(LIMIT_NAMES), /** `kept` as the screen showed it. */ from: value, to: value }).refine(c => isOffered(c.name, c.to));
const changes = z.array(Change).min(1).max(LIMIT_NAMES.length).refine(all => new Set(all.map(c => c.name)).size === all.length);
/** The body of `POST /api/limits/challenge`: what is about to be changed. It answers as for an order (`OrderChallenge`). */
export const LimitsAsked = z.strictObject({ changes });
export type LimitsAsked = z.infer<typeof LimitsAsked>;
/** The body of `POST /api/limits`. Without a raise it needs no proof. */
export const LimitsSent = z.strictObject({ changes, proof: Proof.nullable().default(null) });
export type LimitsSent = z.input<typeof LimitsSent>;
