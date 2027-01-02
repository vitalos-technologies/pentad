// Risk dashboard: screen 37 (APP-237, ADR-026). What is not known is null or `unknown`, never "all is well".
import { z } from 'zod';
import { bps, cents, envelope, named, time } from './common.ts';
import { IncidentKind } from './incident.ts';

/** Why no buy passes at the moment. `unread`: something that a buy needs could not be read, and that stops it as well. */
export const NoBuys = z.enum(['switch_on', 'loss_day', 'not_connected', 'account_blocked', 'account_not_safe', 'other_account', 'no_stop', 'unanswered', 'stranger', 'trades_used', 'no_cash', 'unread']);
export type NoBuys = z.infer<typeof NoBuys>;

export const Risk = z.strictObject({
  ...envelope,
  /** When the broker was read for this. Null: it was not, and everything below that needs it is null. */
  read_at: time.nullable(),
  /** `open` is said only when every one of the reasons was looked at and none holds. */
  buying: z.strictObject({ state: z.enum(['open', 'stopped']), reasons: z.array(z.strictObject({ why: NoBuys, names: z.array(z.string()) })) }),
  switch_on: z.boolean().nullable(),
  /** Safety incidents that are not over, newest first. */
  incidents: z.array(z.strictObject({ id: z.string(), kind: IncidentKind, name: z.strictObject(named).nullable(), seen_at: time })),
  /** The largest holding against the limit for one name. `name` is null when nothing is held. */
  position: z.strictObject({ limit_bps: bps, largest: z.strictObject({ name: z.strictObject(named).nullable(), weight_bps: bps }).nullable() }),
  /** `used` as the risk gate writes it, such as "1.3%". */
  daily_loss: z.strictObject({ limit_bps: bps, used: z.string().nullable(), stopped: z.boolean().nullable() }),
  new_trades: z.strictObject({ limit: z.int(), used: z.int().min(0).nullable() }),
  stop_loss_bps: bps,
  /** Reserved is what open orders and live approvals may still take: the gate's own figure. */
  cash: z.strictObject({ cents, reserved_cents: cents }).nullable(),
});
export type Risk = z.infer<typeof Risk>;
