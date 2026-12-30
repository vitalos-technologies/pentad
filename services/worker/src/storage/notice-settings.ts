// What the Owner does not want on the phone, and the hours in which it waits (APP-242). push.ts reads the row when it chooses what goes out.
import type { NoticeChange, NoticeSettings } from '@pentad/shared/schemas';
import { NoticeGroup } from '@pentad/shared/schemas';
import { ownerDid } from './owner.ts';

interface Row { muted: string | null; quietFrom: string | null; quietTo: string | null; alerts: number | null; devices: number }
export async function noticeSettings(db: D1Database, accountId: string): Promise<Pick<NoticeSettings, 'muted' | 'quiet' | 'proposal_alerts' | 'devices'>> {
  const r = (await db.prepare(`SELECT (SELECT muted FROM notification_settings WHERE account_id = ?1) AS muted, (SELECT quiet_from FROM notification_settings WHERE account_id = ?1) AS quietFrom,
    (SELECT quiet_to FROM notification_settings WHERE account_id = ?1) AS quietTo, MAX(proposal_alerts) AS alerts, COUNT(*) AS devices FROM push_subscriptions WHERE account_id = ?1`).bind(accountId).first<Row>())!;
  return {
    muted: (JSON.parse(r.muted ?? '[]') as unknown[]).flatMap(g => { const known = NoticeGroup.safeParse(g); return known.success ? [known.data] : []; }),
    quiet: r.quietFrom !== null && r.quietTo !== null ? { from: r.quietFrom, to: r.quietTo } : null, proposal_alerts: r.alerts === 1, devices: r.devices,
  };
}

export async function saveNoticeSettings(db: D1Database, accountId: string, { muted, quiet }: NoticeChange, now: string): Promise<void> {
  const groups = NoticeGroup.options.filter(g => muted.includes(g)); // each once, in one order
  await db.batch([
    ownerDid(db, accountId, 'notices_set', { kind: 'settings' }, { muted: groups, quiet }, now),
    db.prepare(`INSERT INTO notification_settings (account_id, muted, quiet_from, quiet_to, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
      ON CONFLICT (account_id) DO UPDATE SET muted = ?2, quiet_from = ?3, quiet_to = ?4, updated_at = ?5`).bind(accountId, JSON.stringify(groups), quiet?.from ?? null, quiet?.to ?? null, now),
  ]);
}
