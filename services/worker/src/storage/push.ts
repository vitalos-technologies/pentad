// The devices that get a push, and which notice still has to reach which of them (ALR-001, ALR-008, ALR-009).
import { londonDate } from '@pentad/core/days';
import { ukClock } from '@pentad/core/format';
import type { PushDevices } from '@pentad/shared/schemas';
import type { Device } from '../providers/push.ts';
import config from '../../../../config/trading.json';
import { logError } from '../log.ts';
import { sha256 } from './manifest.ts';
import { MAY_WAIT, WITH_PROPOSALS } from './notice-groups.ts';
import { notice } from './notify.ts';
import { ownerDid, ownerDidIfChanged } from './owner.ts';
import { quietAt } from './quiet-hours.ts';

export interface Due extends Device { noticeId: string; deviceId: string; kind: string; title: string; body: string; link: string; /** When it was written. */ at: string; tries: number }

/** In one round, over all devices. Each device's own turn comes round by round, so one that keeps failing never fills it. */
const AT_ONCE = 40;
/** Each device gets these once, whether or not they were read in the app before the round came: they say that something about the account changed. */
const FIRST_ANYWAY = "('safety', 'journal_broken', 'passkey', 'device', 'list_let_in')";

/**
 * Whether the Owner's settings let a notice out now (screen 42). A kind that is not on the closed list goes out whatever they say. One that is
 * waits while its group is muted, or while the quiet hours last: after them, and when the group is on again, what is of the last day and was not
 * read goes out like any other.
 * Expects the list as JSON at ?4 and the UK's clock at ?5.
 */
const LET_OUT = `(NOT EXISTS (SELECT 1 FROM json_each(?4) k WHERE k.key = n.kind) OR NOT (
      EXISTS (SELECT 1 FROM notification_settings q, json_each(q.muted) m JOIN json_each(?4) k ON k.value = m.value WHERE q.account_id = n.account_id AND k.key = n.kind)
      OR EXISTS (SELECT 1 FROM intel_quiet_hours h WHERE h.account_id = n.account_id AND ${quietAt('?5')})))`;

const WAITS = "status IN ('awaiting_approval', 'approved', 'failed_recheck')";
/**
 * Whether what a notice says still holds, for one that may have waited: a proposal is "ready" while it waits for the Owner, one "ends at 21:15" until
 * then and while any of the agents' does, and a reminder holds to the end of its event's day. Of every other notice it says nothing. Expects the newest end that has
 * passed, as the key of its notice, at ?7, and the day in the UK at ?8.
 */
const STILL_SO = `NOT (n.kind = 'proposal_ready' AND EXISTS (SELECT 1 FROM v_proposal_status p WHERE n.dedupe_key = 'proposal:' || p.proposal_id AND NOT p.${WAITS}))
      AND NOT (n.kind = 'proposal_ending' AND n.dedupe_key LIKE 'ending:%' AND (n.dedupe_key <= ?7 OR NOT EXISTS (SELECT 1 FROM v_proposal_status p JOIN proposals q ON q.id = p.proposal_id WHERE p.account_id = n.account_id AND q.origin IS NULL AND q.created_at > ?1 AND p.${WAITS})))
      AND NOT (n.kind = 'reminder' AND EXISTS (SELECT 1 FROM reminders r WHERE n.dedupe_key = 'reminder:' || r.id || ':' || r.fire_at AND substr(r.event_id, -10) < ?8))`;
const lastEnd = (now: string): string => `ending:${londonDate(ukClock(now) >= config.run.RUN_TIME_LONDON ? now : new Date(Date.parse(now) - 24 * 3_600_000).toISOString())}`;

/**
 * What a device has not had yet: a notice of the last day that came after the device did and was not read in the app meanwhile, which
 * for some kinds makes no difference (FIRST_ANYWAY). And
 * a safety notice again, half an hour after it last went out, until the Owner has the app open. What failed is tried again after 1
 * minute, 4, 9, 16, 25 and then every 30. A safety notice goes before all others, a new one before one that repeats, and is tried again
 * after 1 minute, 2, 3, 4 and then every 5, for as long as it takes. One that was never tried goes before those that failed. The device
 * that took a message last comes first: one that is silent waits behind those that answer.
 */
export async function duePushes(db: D1Database, now: string, unread: () => Promise<void> = async () => {}): Promise<Due[]> {
  // Settings that can't be read silence nothing: then everything goes out at once, and `unread` writes it down.
  try { return await chosen(db, now, `${LET_OUT} AND ${STILL_SO}`); } catch {
    const all = await chosen(db, now, '(?4 = ?4 AND ?5 = ?5 AND ?7 = ?7 AND ?8 = ?8)');
    // Nor does a note that can't be written.
    await unread().catch((error: unknown) => { logError('notices', error, { step: 'push settings' }); });
    return all;
  }
}
async function chosen(db: D1Database, now: string, letOut: string): Promise<Due[]> {
  const before = (minutes: number): string => new Date(Date.parse(now) - minutes * 60_000).toISOString();
  return (await db.prepare(`SELECT noticeId, deviceId, kind, title, body, link, at, tries, endpoint, p256dh, auth FROM (SELECT n.id AS noticeId, s.id AS deviceId, n.kind, n.title, n.body, n.link, n.created_at AS at, COALESCE(d.tries, 0) AS tries, s.endpoint, s.p256dh, s.auth, COALESCE(s.last_ok_at, s.created_at) AS heard,
      ROW_NUMBER() OVER (PARTITION BY s.id ORDER BY n.kind = 'safety' DESC, d.ok_at IS NULL DESC, COALESCE(d.tries, 0) = 0 DESC, n.created_at, n.id) AS turn
    FROM notifications n JOIN push_subscriptions s ON s.account_id = n.account_id AND s.created_at <= n.created_at
    LEFT JOIN push_deliveries d ON d.notification_id = n.id AND d.subscription_id = s.id
    WHERE n.silent = 0 AND (n.read_at IS NULL OR n.kind IN ${FIRST_ANYWAY}) AND (s.proposal_alerts = 1 OR (n.kind NOT LIKE 'intel~_%' ESCAPE '~' AND NOT EXISTS (SELECT 1 FROM json_each(?6) w WHERE w.value = n.kind))) AND ${letOut}
      AND (COALESCE(d.tries, 0) = 0 OR (julianday(?3) - julianday(d.tried_at)) * 1440 >= CASE n.kind WHEN 'safety' THEN MIN(d.tries, 5) ELSE MIN(d.tries * d.tries, 30) END - 0.1)
      AND ((d.ok_at IS NULL AND (n.created_at > ?1 OR (n.kind = 'safety' AND n.seen_at IS NULL))) OR (n.kind = 'safety' AND n.seen_at IS NULL AND d.ok_at <= ?2))
    ) ORDER BY turn, heard DESC, deviceId LIMIT ${AT_ONCE}`).bind(before(24 * 60), before(30), now, JSON.stringify(MAY_WAIT), ukClock(now), JSON.stringify(WITH_PROPOSALS), lastEnd(now), londonDate(now)).all<Due>()).results;
}

export const pushed = async (db: D1Database, d: Due, now: string): Promise<void> => {
  await db.batch([
    db.prepare('INSERT INTO push_deliveries (notification_id, subscription_id, tries, tried_at, ok_at) VALUES (?1, ?2, 0, ?3, ?3) ON CONFLICT DO UPDATE SET tries = 0, tried_at = ?3, ok_at = ?3').bind(d.noticeId, d.deviceId, now),
    db.prepare('UPDATE notifications SET pushed_at = ? WHERE id = ? AND pushed_at IS NULL').bind(now, d.noticeId),
    db.prepare('UPDATE push_subscriptions SET last_ok_at = ? WHERE id = ?').bind(now, d.deviceId),
  ]);
};
export const notPushed = async (db: D1Database, d: Due, now: string): Promise<void> => {
  await db.prepare('INSERT INTO push_deliveries (notification_id, subscription_id, tries, tried_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT DO UPDATE SET tries = tries + 1, tried_at = ?3').bind(d.noticeId, d.deviceId, now).run();
};

/** The push service says that this device is no more. */
export const forget = async (db: D1Database, deviceId: string): Promise<void> => { await db.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(deviceId).run(); };

const MOST_DEVICES = 10;
/**
 * Keeps the device, and turns "Proposal alerts" on for every device: the switch on the screen is one. With `alertsOnly` the switch
 * stays as it is: the Owner only asked for a price alert. Gives how the switch is then, or null when there are too many devices.
 */
export async function subscribe(db: D1Database, accountId: string, id: string, device: Device, alertsOnly: boolean, userAgent: string | null, now: string): Promise<boolean | null> {
  const known = await db.prepare('SELECT id FROM push_subscriptions WHERE endpoint = ?').bind(device.endpoint).first<{ id: string }>();
  // Two new ones at the same moment could both be let in here; the statement itself keeps the limit then.
  if (!known && (await db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE account_id = ?').bind(accountId).first<number>('n'))! >= MOST_DEVICES) return null;
  const name = nameOfDevice(userAgent), [stored] = await db.batch([
    db.prepare(`INSERT INTO push_subscriptions (id, account_id, endpoint, p256dh, auth, user_agent, proposal_alerts, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, EXISTS (SELECT 1 FROM push_subscriptions WHERE account_id = ?2 AND proposal_alerts = 1), ?7
      WHERE EXISTS (SELECT 1 FROM push_subscriptions WHERE endpoint = ?3) OR (SELECT COUNT(*) FROM push_subscriptions WHERE account_id = ?2) < ${MOST_DEVICES}
      ON CONFLICT (endpoint) DO UPDATE SET account_id = ?2, p256dh = ?4, auth = ?5, user_agent = ?6`).bind(id, accountId, device.endpoint, device.p256dh, device.auth, userAgent?.slice(0, 200) ?? null, now),
    // A device that sends its address again by itself has done nothing for the Owner.
    ...(!known || !alertsOnly ? [ownerDidIfChanged(db, accountId, known ? 'alerts_on' : 'device_added', { kind: 'device', id: known?.id ?? id }, { device: name, proposal_alerts: !alertsOnly }, now)] : []),
    ...(alertsOnly ? [] : [db.prepare('UPDATE push_subscriptions SET proposal_alerts = 1 WHERE account_id = ?').bind(accountId)]),
    // Dated just before the device itself, so that it goes to the others.
    ...(known ? [] : [await tellOthers(db, accountId, id, 'added', name, new Date(Date.parse(now) - 1).toISOString())]),
  ]);
  if (!stored!.meta.changes) return null;
  return (await db.prepare('SELECT MAX(proposal_alerts) AS isOn FROM push_subscriptions WHERE account_id = ?').bind(accountId).first<number>('isOn')) === 1;
}
/** What kind of device it is, from what its browser says. That is for the eye only: a browser can say anything. */
const KINDS: readonly (readonly [RegExp, string])[] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android phone'], [/Macintosh/, 'Mac'], [/Windows/, 'Windows computer'], [/Linux|CrOS/, 'Computer']];
const UNKNOWN_DEVICE = 'Unknown device';
/** Every name a device can have: ours, and never what a browser says of itself. */
export const DEVICES: readonly string[] = [...KINDS.map(([, name]) => name), UNKNOWN_DEVICE];
export const nameOfDevice = (userAgent: string | null): string => KINDS.find(([is]) => is.test(userAgent ?? ''))?.[1] ?? UNKNOWN_DEVICE;

/** To every other device, as a safety notice (ADR-018, section 2). With no other device it stands in the app alone. */
async function tellOthers(db: D1Database, accountId: string, id: string, what: 'added' | 'removed', name: string, at: string): Promise<D1PreparedStatement> {
  const others = await db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE account_id = ? AND id <> ?').bind(accountId, id).first<number>('n');
  return notice(db, {
    accountId, kind: others ? 'safety' : 'device', category: 'trades', link: '/notifications', dedupeKey: `device:${id}:${what}`, title: what === 'added' ? 'A device was added' : 'A device was removed',
    body: `${name}. ${what === 'added' ? 'It gets your notifications now.' : 'It gets no more notifications.'} Not you? See the devices at the end of Notifications.`,
  }, at);
}

export async function devicesOf(db: D1Database, accountId: string): Promise<PushDevices['devices']> {
  const { results } = await db.prepare('SELECT id, endpoint, user_agent AS agent, created_at AS addedAt, last_ok_at AS reachedAt FROM push_subscriptions WHERE account_id = ? ORDER BY created_at, id').bind(accountId).all<{ id: string; endpoint: string; agent: string | null; addedAt: string; reachedAt: string | null }>();
  return Promise.all(results.map(async r => ({ id: r.id, name: nameOfDevice(r.agent), added_at: r.addedAt, reached_at: r.reachedAt, mark: (await sha256(r.endpoint)).slice(0, 16) })));
}

/** The device as it was, so that it can be told itself, or null when there is no such device. The others are told by a notice. */
export async function removeDevice(db: D1Database, accountId: string, id: string, now: string): Promise<Device | null> {
  const known = await db.prepare('SELECT user_agent AS agent FROM push_subscriptions WHERE id = ? AND account_id = ?').bind(id, accountId).first<{ agent: string | null }>();
  if (!known) return null;
  const [, removed] = await db.batch<Device & { agent: string | null }>([
    ownerDid(db, accountId, 'device_removed', { kind: 'device', id }, { device: nameOfDevice(known.agent) }, now),
    db.prepare('DELETE FROM push_subscriptions WHERE id = ? AND account_id = ? RETURNING user_agent AS agent, endpoint, p256dh, auth').bind(id, accountId),
    await tellOthers(db, accountId, id, 'removed', nameOfDevice(known.agent), now),
  ]);
  const gone = removed?.results[0];
  if (!gone) return null;
  return { endpoint: gone.endpoint, p256dh: gone.p256dh, auth: gone.auth };
}

/** Turns "Proposal alerts" off. The devices are kept: safety and passkey notices still reach them (ALR-009, ADR-018). */
export const mute = async (db: D1Database, accountId: string, now: string): Promise<void> => {
  await db.batch([ownerDid(db, accountId, 'alerts_off', { kind: 'device' }, {}, now), db.prepare('UPDATE push_subscriptions SET proposal_alerts = 0 WHERE account_id = ?').bind(accountId)]);
};

/**
 * Since when a safety notice has reached no phone, or null. It counts from half an hour after it was written, for a week, also when no
 * phone is there or pushes are not set up. It ends when a phone takes any later message, and not when the Owner opens the app: the phone is
 * still deaf. A notice the Owner had open within that half hour needed no phone.
 */
export const unheardSince = (db: D1Database, now: string): Promise<string | null> => {
  const before = (minutes: number): string => new Date(Date.parse(now) - minutes * 60_000).toISOString();
  return db.prepare(`SELECT MIN(n.created_at) AS at FROM notifications n WHERE n.kind = 'safety' AND n.created_at <= ?1 AND n.created_at > ?2
    AND (n.seen_at IS NULL OR julianday(n.seen_at) - julianday(n.created_at) > 30.0 / 1440)
    AND NOT EXISTS (SELECT 1 FROM push_deliveries d WHERE d.notification_id = n.id AND d.ok_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.account_id = n.account_id AND s.last_ok_at > n.created_at)`).bind(before(30), before(7 * 24 * 60)).first<string>('at');
};

/** The Owner has the app open. */
export const seen = async (db: D1Database, now: string): Promise<void> => { await db.prepare("UPDATE notifications SET seen_at = ? WHERE kind = 'safety' AND seen_at IS NULL").bind(now).run(); };
