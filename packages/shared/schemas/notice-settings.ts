import { z } from 'zod';
import { envelope } from './common.ts';

/** What may be muted, in groups. The Worker holds which kinds of notice are in each (storage/notice-groups.ts). */
export const NoticeGroup = z.enum(['proposals', 'evening', 'names', 'alerts', 'reminders']);
export type NoticeGroup = z.infer<typeof NoticeGroup>;

const hour = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
/** UK time. From 22:00 until 07:00 goes over midnight. */
const Quiet = z.strictObject({ from: hour, to: hour }).refine(q => q.from !== q.to);

/** The body of `PUT /api/notification-settings`: all of it, as it stands on the screen. Whatever else is in it is refused. */
export const NoticeChange = z.strictObject({ muted: z.array(NoticeGroup).max(5).optional(), quiet: Quiet.nullable().optional() }).refine(c => c.muted !== undefined || c.quiet !== undefined, 'nothing to change');
export type NoticeChange = z.infer<typeof NoticeChange>;

/** `GET /api/notification-settings` (APP-242), and the answer to a change. */
export const NoticeSettings = z.strictObject({
  ...envelope,
  muted: z.array(NoticeGroup), quiet: Quiet.nullable(),
  /** Whether the Owner ever chose quiet hours, here or on Intelligence: they are one set. Until then only what Intelligence tells waits at night. */
  quiet_chosen: z.boolean(),
  /** "Proposal alerts" on Agents. While it is off, only `alerts` and `reminders` of the groups go to a phone. */
  proposal_alerts: z.boolean(),
  /** How many devices get notifications at all. */
  devices: z.int().min(0),
});
export type NoticeSettings = z.infer<typeof NoticeSettings>;
