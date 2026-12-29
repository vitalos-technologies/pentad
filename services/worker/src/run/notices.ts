// Every minute: what is new goes to the Owner's phone (docs/62-alerts-and-notifications.md). Nothing here places an order, and no
// push carries a button that does (ALR-004).
import type { Env } from '../env.ts';
import { send, type Keys } from '../providers/push.ts';
import { duePushes, forget, notPushed, pushed, type Due } from '../storage/push.ts';
import { recordJob } from './record.ts';

export const keysOf = (env: Env): Keys | null =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT } : null;

/** One row an hour for each thing that went wrong: a minute that failed is written down, and sixty of them are not sixty rows. */
const hourOf = (now: string): string => `notices-${now.slice(0, 13)}`;

/** The title and body as they stand in the app, and where a tap leads. Nothing else goes out (ALR-003). */
const textOf = (d: Due): string => JSON.stringify({ id: d.noticeId, title: d.title.slice(0, 200), body: d.body.slice(0, 500), link: d.link });
const HOURS = 3600;

export async function sendPushes(env: Env, now: string, transport?: typeof fetch): Promise<{ sent: number; failed: number }> {
  const keys = keysOf(env), done = { sent: 0, failed: 0 };
  if (!keys) return done;
  const byDevice = new Map<string, Due[]>();
  for (const d of await duePushes(env.DB, now)) byDevice.set(d.deviceId, [...(byDevice.get(d.deviceId) ?? []), d]);
  const one = async (d: Due): Promise<'gone' | null> => {
    // A safety notice comes again in half an hour, so an old one need not wait for the phone.
    const got = await send(d, { text: textOf(d), topic: d.noticeId, ttl: d.kind === 'safety' ? HOURS / 2 : 12 * HOURS }, keys, Date.parse(now), transport);
    if (got === 'ok') { await pushed(env.DB, d, now); done.sent++; return null; }
    if (got === 'gone') { await forget(env.DB, d.deviceId); return 'gone'; }
    await notPushed(env.DB, d, now);
    done.failed++;
    await recordJob(env.DB, { id: `${hourOf(now)}:push:${got.failed}`, runId: hourOf(now), step: 'push', startedAt: now, finishedAt: now, ok: false, items: 0, dropped: 1, costMicroUsd: 0, note: `${new URL(d.endpoint).hostname} ${got.failed}` });
    return null;
  };
  // The devices side by side, so that one whose push service does not answer never holds up another; safety first on each.
  await Promise.all([...byDevice.values()].map(async due => { for (const d of due) if (await one(d) === 'gone') return; }));
  return done;
}

export async function noticesRound(env: Env, scheduledMs: number, transport?: typeof fetch): Promise<void> {
  if (env.DATA_SOURCE === 'demo') return; // the sample has nothing to tell
  await sendPushes(env, new Date(scheduledMs).toISOString(), transport);
}
