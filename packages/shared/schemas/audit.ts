// Screen 49 (APP-249, APP-255): what the Owner did and what Pentad changed. Each kind is one of a closed list, and so is what a row may say of it:
// no stored note, no reason, nothing of a request, and never a proof of a passkey, a recovery code or a key.
import { z } from 'zod';
import { decimal, envelope, named, time } from './common.ts';

/** The filters, in the order they are shown, each with its kinds. `other` is a record that this version does not know: it has only its time. */
export const AUDIT = {
  trading: ['approve', 'skip', 'confirm', 'cancel', 'switch_on', 'switch_off', 'accept_account', 'outside_mine', 'outside_not_mine', 'sell_by_hand', 'buy_by_hand'],
  security: ['passkey_added', 'passkey_removed', 'code_made', 'code_kept', 'wrong_code', 'reset_begun', 'reset_ended', 'device_added', 'device_removed'],
  settings: ['pin', 'follow', 'list_made', 'list_changed', 'list_removed', 'alert_added', 'alert_removed', 'reminder_set', 'reminder_removed', 'news_saved', 'news_unsaved', 'all_read', 'alerts_on', 'alerts_off', 'intel_alerts', 'universe_build', 'universe_let_in', 'limits_changed', 'notices_set'],
  system: ['stopped', 'buys_stopped', 'trial_began'],
} as const;
export type AuditFilter = keyof typeof AUDIT;
export type AuditKind = (typeof AUDIT)[AuditFilter][number] | 'other';
const kinds = Object.values(AUDIT).flat() as [AuditKind, ...AuditKind[]];

export const AuditRow = z.strictObject({
  id: z.string().regex(/^[a-z]+:\d+$/), at: time, kind: z.enum([...kinds, 'other']),
  /** What it is about, where it is about a name. */
  name: z.strictObject(named).nullable(),
  side: z.enum(['buy', 'sell']).nullable(),
  /** The order that came of it, or that was cancelled. */
  order_id: z.string().nullable(),
  /** What kind of phone or computer, or the name the Owner gave a passkey. */
  device: z.string().nullable(),
  /** Why Pentad stopped trading by itself. */
  cause: z.enum(['reconciliation', 'broker', 'overspend', 'no_stop', 'journal']).nullable(),
  alert: z.strictObject({ direction: z.enum(['above', 'below']), target: decimal }).nullable(),
  /** How many names a new list brought and took away. */
  names: z.strictObject({ in: z.int().min(0), out: z.int().min(0) }).nullable(),
});
export type AuditRow = z.infer<typeof AuditRow>;
/** Newest first. `next` is where the page after this one begins, null on the last. */
export const Audit = z.strictObject({ ...envelope, items: z.array(AuditRow), next: z.string().nullable() });
export type Audit = z.infer<typeof Audit>;
