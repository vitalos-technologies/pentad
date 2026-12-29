// Every minute: what is new goes to the Owner's phone (docs/62-alerts-and-notifications.md). Nothing here places an order, and no
// push carries a button that does (ALR-004).
import type { Env } from '../env.ts';
import { send, type Device, type Keys } from '../providers/push.ts';
import { duePushes, forget, notPushed, pushed, type Due } from '../storage/push.ts';
import { recordJob } from './record.ts';

export const keysOf = (env: Env): Keys | null =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT } : null;

/** One row an hour for each thing that went wrong: a minute that failed is written down, and sixty of them are not sixty rows. */
const hourOf = (now: string): string => `notices-${now.slice(0, 13)}`;

/** The title and body as they stand in the app, and where a tap leads. Nothing else goes out (ALR-003). */
const textOf = (d: Due): string => JSON.stringify({ id: d.noticeId, title: d.title.slice(0, 200), body: d.body.slice(0, 500), link: d.link });
const HOURS = 3600;
/** Cloudflare lets six requests of one call wait for an answer. The round over the orders runs beside this one and keeps the other three. */
const SIDE_BY_SIDE = 3;

export async function sendPushes(env: Env, now: string, transport?: typeof fetch): Promise<{ sent: number; failed: number }> {
  const keys = keysOf(env), done = { sent: 0, failed: 0 };
  if (!keys) return done;
  const byDevice = new Map<string, Due[]>();
  for (const d of await duePushes(env.DB, now)) byDevice.set(d.deviceId, [...(byDevice.get(d.deviceId) ?? []), d]);
  /** Whether the device can have its next one now. */
  const one = async (d: Due): Promise<boolean> => {
    // A safety notice comes again in half an hour, so an old one need not wait for the phone.
    const got = await send(d, { text: textOf(d), topic: d.noticeId, ttl: d.kind === 'safety' ? HOURS / 2 : 12 * HOURS }, keys, Date.parse(now), transport);
    if (got === 'ok') { await pushed(env.DB, d, now); done.sent++; return true; }
    if (got === 'gone') { await forget(env.DB, d.deviceId); return false; }
    await notPushed(env.DB, d, now);
    done.failed++;
    await recordJob(env.DB, { id: `${hourOf(now)}:push:${got.failed}`, runId: hourOf(now), step: 'push', startedAt: now, finishedAt: now, ok: false, items: 0, dropped: 1, costMicroUsd: 0, note: `${new URL(d.endpoint).hostname} ${got.failed}` });
    return /^\d+$/.test(got.failed); // no answer at all: the rest waits for the next minute, so that a silent one costs one wait and not forty
  };
  // A few devices side by side, those that answered last first, so that a silent one holds up only others like it; safety first on each.
  const waiting = [...byDevice.values()];
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, async () => {
    for (let due = waiting.shift(); due; due = waiting.shift()) for (const d of due) if (!(await one(d))) break;
  }));
  return done;
}

/** The last message to a device that was just removed, straight to it: it is in no list any more. Tried three times. */
export async function sendLast(env: Env, device: Device, id: string, { transport, pauses = [2000, 5000] }: { transport?: typeof fetch; pauses?: readonly number[] } = {}): Promise<boolean> {
  const keys = keysOf(env);
  if (!keys) return false;
  const text = JSON.stringify({ id: `removed-${id}`, title: 'This device was removed', body: 'It gets no more notifications. Not you? Open Pentad and stop all trading, then follow the runbook.', link: '/agents' });
  for (const pause of [0, ...pauses]) {
    if (pause) await new Promise(done => { setTimeout(done, pause); });
    const got = await send(device, { text, topic: id, ttl: 12 * HOURS }, keys, Date.now(), transport);
    if (got === 'ok') return true;
    if (got === 'gone') return false;
  }
  return false;
}

export async function noticesRound(env: Env, scheduledMs: number, transport?: typeof fetch): Promise<void> {
  if (env.DATA_SOURCE === 'demo') return; // the sample has nothing to tell
  await sendPushes(env, new Date(scheduledMs).toISOString(), transport);
}
