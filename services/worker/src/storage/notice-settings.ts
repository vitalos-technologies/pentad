// What the Owner does not want on the phone, and the hours in which it waits (APP-242). push.ts reads both when it chooses what goes out.
import type { NoticeChange, NoticeSettings } from '@pentad/shared/schemas';
import { NoticeGroup } from '@pentad/shared/schemas';
import { ownerDid } from './owner.ts';
import { quietHours, setQuietHours } from './quiet-hours.ts';

interface Row { muted: string | null; alerts: number | null; devices: number }
export async function noticeSettings(db: D1Database, accountId: string): Promise<Pick<NoticeSettings, 'muted' | 'quiet' | 'quiet_chosen' | 'proposal_alerts' | 'devices'>> {
  const [r, quiet] = await Promise.all([
    db.prepare('SELECT (SELECT muted FROM notification_settings WHERE account_id = ?1) AS muted, MAX(proposal_alerts) AS alerts, COUNT(*) AS devices FROM push_subscriptions WHERE account_id = ?1').bind(accountId).first<Row>(),
    quietHours(db, accountId),
  ]);
  return {
    muted: (JSON.parse(r!.muted ?? '[]') as unknown[]).flatMap(g => { const known = NoticeGroup.safeParse(g); return known.success ? [known.data] : []; }),
    quiet: quiet ? { from: quiet.begins, to: quiet.ends } : null, quiet_chosen: quiet !== undefined, proposal_alerts: r!.alerts === 1, devices: r!.devices,
  };
}

/** Changes only what was sent, so that a group that is muted never chooses quiet hours along with it. */
export async function saveNoticeSettings(db: D1Database, accountId: string, { muted, quiet }: NoticeChange, now: string): Promise<void> {
  const groups = muted && NoticeGroup.options.filter(g => muted.includes(g)); // each once, in one order
  await db.batch([
    ownerDid(db, accountId, 'notices_set', { kind: 'settings' }, { ...(groups && { muted: groups }), ...(quiet !== undefined && { quiet }) }, now),
    ...(groups ? [db.prepare('INSERT INTO notification_settings (account_id, muted, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (account_id) DO UPDATE SET muted = ?2, updated_at = ?3').bind(accountId, JSON.stringify(groups), now)] : []),
    ...(quiet !== undefined ? [setQuietHours(db, accountId, quiet && { begins: quiet.from, ends: quiet.to }, now)] : []),
  ]);
}
