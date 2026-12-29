// "Proposal alerts" on the Agents screen (ALR-002): the key a browser needs to ask for pushes, and this device on or off.
import { Hono, type Context } from 'hono';
import { PushDevice, type PushDevices, type PushKey, type PushState } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { isDeviceKey, isPushService } from '../providers/push.ts';
import { fail } from '../respond.ts';
import { keysOf, sendLast } from '../run/notices.ts';
import { ensureAccount } from '../storage/account.ts';
import { ulid } from '../storage/ids.ts';
import { devicesOf, mute, removeDevice, subscribe } from '../storage/push.ts';

type C = Context<{ Bindings: Env }>;
const envelope = (c: C): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: new Date().toISOString(), mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo' });

export const push = new Hono<{ Bindings: Env }>()
  .get('/push/key', c => c.json({ ...envelope(c), key: c.env.DATA_SOURCE === 'demo' ? null : keysOf(c.env)?.publicKey ?? null } satisfies PushKey))
  .get('/push/devices', async c => c.json({ ...envelope(c), devices: c.env.DATA_SOURCE === 'demo' ? [] : await devicesOf(c.env.DB, await ensureAccount(c.env)) } satisfies PushDevices))
  .delete('/push/devices/:id', async c => {
    if (c.env.DATA_SOURCE === 'demo') return fail(c, 404, 'not_found', 'There is no such device. Nothing was changed.');
    const accountId = await ensureAccount(c.env);
    const id = c.req.param('id'), gone = await removeDevice(c.env.DB, accountId, id, new Date().toISOString());
    if (!gone) return fail(c, 404, 'not_found', 'There is no such device. Nothing was changed.');
    c.executionCtx.waitUntil(sendLast(c.env, gone, id));
    return c.json({ ...envelope(c), devices: await devicesOf(c.env.DB, accountId) } satisfies PushDevices);
  })
  .post('/push/subscribe', async (c, next) => {
    if (c.env.DATA_SOURCE === 'demo') { await next(); return; }
    if (!keysOf(c.env)) return fail(c, 503, 'not_configured', 'Pushes are not set up yet. Nothing was changed.');
    const body = PushDevice.safeParse(await c.req.json().catch(() => null));
    if (!body.success || !isPushService(body.data.endpoint) || !await isDeviceKey(body.data.keys.p256dh, body.data.keys.auth)) return fail(c, 400, 'bad_change', 'This browser’s push address was not understood. Nothing was changed.');
    const now = new Date().toISOString(), { endpoint, keys, alerts_only = false } = body.data;
    const done = await subscribe(c.env.DB, await ensureAccount(c.env), ulid(Date.parse(now)), { endpoint, ...keys }, alerts_only, c.req.header('user-agent') ?? null, now);
    return done !== null ? c.json({ ...envelope(c), proposal_alerts: done } satisfies PushState) : fail(c, 422, 'too_many', 'There are 10 devices already. Remove one on the Notifications screen first. Nothing was changed.');
  })
  .delete('/push/subscribe', async (c, next) => {
    if (c.env.DATA_SOURCE === 'demo') { await next(); return; }
    await mute(c.env.DB, await ensureAccount(c.env), new Date().toISOString());
    return c.json({ ...envelope(c), proposal_alerts: false } satisfies PushState);
  });
