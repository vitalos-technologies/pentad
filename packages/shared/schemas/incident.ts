// One safety incident: screen 40 (APP-240, APP-255, ADR-026). A closed list of kinds, causes and steps; no stored sentence passes through.
import { z } from 'zod';
import { envelope, named, time } from './common.ts';

/** `other`: a safety notice of a kind that has no record, or one that this version does not know. */
export const IncidentKind = z.enum(['stopped', 'loss_day', 'no_stop', 'stops_unread', 'unwatched', 'other']);
export type IncidentKind = z.infer<typeof IncidentKind>;
const name = z.strictObject(named).nullable();

export const Incident = z.strictObject({
  ...envelope,
  id: z.string(), kind: IncidentKind,
  /** What stopped trading. Null for every other kind, and when it isn't known. */
  cause: z.enum(['owner', 'reconciliation', 'broker', 'overspend', 'no_stop', 'journal']).nullable(),
  /** The holding it is about. Null: the whole account. */
  name,
  seen_at: time,
  /** `unknown`: it is from before the record, so its end isn't known. */
  state: z.enum(['open', 'over', 'unknown']), over_at: time.nullable(),
  /** What Pentad did about it while it lasted, oldest first. `order` is the order's id, for a step that is about one. */
  steps: z.array(z.strictObject({ at: time, what: z.enum(['told', 'trading_stopped', 'trading_resumed', 'proposals_ended', 'order_cancelled', 'stop_taken', 'stop_confirmed']), name, order: z.string().nullable() })),
  /** There were more steps than the list holds. */
  more: z.boolean(),
});
export type Incident = z.infer<typeof Incident>;
