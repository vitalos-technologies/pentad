// Screen 12 (APP-113, ALR-010): what Pentad told the Owner, newest first.
import type { Notification, Notifications } from '@pentad/shared/schemas';
import { named, shownNames } from './names.ts';
import { ownerDidIfChanged } from './owner.ts';

const SHOWN = 100;
const KINDS: Record<string, Notification['kind']> = {
  proposal_ready: 'proposal', proposal_ending: 'proposal', proposal_blocked: 'blocked', order_filled: 'filled', stop_sold: 'filled', stops_back: 'safety', order_ended: 'ended', research_complete: 'research', weekly_report: 'research',
  run_problem: 'problem', run_goes_without: 'problem', universe_refused: 'problem', big_move: 'problem', name_gone: 'problem', money_differs: 'problem', journal_broken: 'problem', safety: 'safety', price_alert: 'alert', reminder: 'reminder',
};
/** A kind nobody listed here is still shown, by its category. */
const OTHER = { trades: 'safety', research: 'research', alerts: 'alert' } as const;

export async function readNotices(db: D1Database, accountId: string): Promise<Pick<Notifications, 'unread' | 'items'>> {
  const names = await shownNames(db);
  const { results } = await db.prepare(`SELECT n.id, n.kind, n.category, n.title, n.body, n.symbol, n.link, n.created_at AS at, n.read_at IS NULL AS unread,
      EXISTS (SELECT 1 FROM v_proposal_status p WHERE p.status IN ('awaiting_approval', 'approved', 'failed_recheck') AND p.account_id = n.account_id AND n.kind = 'proposal_ready' AND n.dedupe_key = 'proposal:' || p.proposal_id) AS review
    FROM notifications n WHERE n.account_id = ? ORDER BY n.created_at DESC, n.rowid DESC LIMIT ${SHOWN}`).bind(accountId).all<{ id: string; kind: string; category: Notification['category']; title: string; body: string; symbol: string | null; link: string; at: string; unread: number; review: number }>();
  const unread = await db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND read_at IS NULL').bind(accountId).first<number>('n');
  return {
    unread: unread ?? 0,
    items: results.map(r => ({ id: r.id, category: r.category, kind: KINDS[r.kind] ?? OTHER[r.category], title: r.title, body: r.body, at: r.at, unread: r.unread === 1, link: r.link, name: r.symbol === null ? null : named(names, r.symbol), review: r.review === 1 })),
  };
}

export const markAllRead = async (db: D1Database, accountId: string, now: string): Promise<void> => { await db.batch([db.prepare('UPDATE notifications SET read_at = ? WHERE account_id = ? AND read_at IS NULL').bind(now, accountId), ownerDidIfChanged(db, accountId, 'all_read', { kind: 'notifications' }, {}, now)]); };
