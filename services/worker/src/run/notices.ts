// Every minute: what is new goes to the Owner's phone, and every fifth minute the price alerts and reminders are looked at first
// (docs/62-alerts-and-notifications.md). Nothing here places an order, and no push carries a button that does (ALR-004).
import { ukClock } from '@pentad/core/format';
import type { Env } from '../env.ts';
import { ProviderClient, type ClientOptions } from '../providers/client.ts';
import { LatestPrices } from '../providers/latest.ts';
import { newYorkClock } from '../providers/zones.ts';
import { send, type Device, type Keys } from '../providers/push.ts';
import { checkAlerts, waiting as alertsToCheck } from '../storage/alerts.ts';
import { tellReminders } from '../storage/read-calendar.ts';
import { MAY_WAIT } from '../storage/notice-groups.ts';
import { duePushes, forget, notPushed, pushed, type Due } from '../storage/push.ts';
import { recordDrops, recordJob } from './record.ts';
import { london } from './schedule.ts';

export const keysOf = (env: Env): Keys | null =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT } : null;

/** One row an hour for each thing that went wrong: a minute that failed is written down, and sixty of them are not sixty rows. */
const hourOf = (now: string): string => `notices-${now.slice(0, 13)}`;

/** One that could wait and did, in the quiet hours or for a phone that was off, says from when it is: by then it may be over. */
const WAITED_MS = 15 * 60_000;
const since = (d: Due, now: string): string => (d.kind in MAY_WAIT && Date.parse(now) - Date.parse(d.at) >= WAITED_MS ? `From ${ukClock(d.at)} UK. ` : '');
/** The title and body as they stand in the app, and where a tap leads. Nothing else goes out (ALR-003) but the time of one that waited. */
const textOf = (d: Due, now: string): string => JSON.stringify({ id: d.noticeId, title: d.title.slice(0, 200), body: `${since(d, now)}${d.body}`.slice(0, 500), link: d.link });
const HOURS = 3600;
/** Cloudflare lets six requests of one call wait for an answer. The round over the orders runs beside this one and keeps the other three. */
const SIDE_BY_SIDE = 3;

export async function sendPushes(env: Env, now: string, transport?: typeof fetch): Promise<{ sent: number; failed: number }> {
  const keys = keysOf(env), done = { sent: 0, failed: 0 };
  if (!keys) return done;
  const byDevice = new Map<string, Due[]>();
  const unread = (): Promise<void> => recordJob(env.DB, { id: `${hourOf(now)}:settings`, runId: hourOf(now), step: 'push settings', startedAt: now, finishedAt: now, ok: false, items: 0, dropped: 0, costMicroUsd: 0, note: 'the notice settings could not be read, so everything went out' });
  for (const d of await duePushes(env.DB, now, unread)) byDevice.set(d.deviceId, [...(byDevice.get(d.deviceId) ?? []), d]);
  /** Whether the device can have its next one now. */
  const one = async (d: Due): Promise<boolean> => {
    // A safety notice comes again in half an hour, so an old one need not wait for the phone.
    const got = await send(d, { text: textOf(d, now), topic: d.noticeId, ttl: d.kind === 'safety' ? HOURS / 2 : 12 * HOURS }, keys, Date.parse(now), transport);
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

/** US market hours by New York's clock. On a holiday or after an early close no newer price comes, and nothing fires. */
export function usMarketHours(ms: number): boolean {
  const clock = newYorkClock(ms), day = new Date(`${clock.slice(0, 10)}T00:00:00Z`).getUTCDay(), time = clock.slice(11, 16);
  return day >= 1 && day <= 5 && time >= '09:30' && time < '16:00';
}

async function lookAtAlerts(env: Env, now: string, options: ClientOptions = {}): Promise<number> {
  const all = await alertsToCheck(env.DB, usMarketHours(Date.parse(now)));
  if (!all.length) return 0;
  const client = new ProviderClient(env, { patienceMs: 20_000, ...options });
  const prices = await new LatestPrices(() => client).latest(all.map(a => a.symbol));
  await recordDrops(env.DB, hourOf(now), 'price alerts', client.drops, now);
  return checkAlerts(env.DB, all, prices, at => london(Date.parse(at)).date, now);
}

/** Each part by itself: a price that does not come never keeps a notice from the phone. The first fault is thrown at the end. */
export async function noticesRound(env: Env, scheduledMs: number, { options, transport }: { options?: ClientOptions; transport?: typeof fetch } = {}): Promise<void> {
  if (env.DATA_SOURCE === 'demo') return; // the sample has nothing to tell
  const now = new Date(scheduledMs).toISOString();
  const fifth = new Date(scheduledMs).getUTCMinutes() % 5 === 0;
  // What waits goes first: asking for prices can take twenty seconds.
  const waiting = fifth ? await Promise.allSettled([sendPushes(env, now, transport)]) : [];
  const first = fifth ? await Promise.allSettled([lookAtAlerts(env, now, options), tellReminders(env.DB, london(scheduledMs).date, now)]) : [];
  const last = await Promise.allSettled([sendPushes(env, now, transport)]);
  for (const r of [...waiting, ...first, ...last]) if (r.status === 'rejected') throw r.reason;
}
