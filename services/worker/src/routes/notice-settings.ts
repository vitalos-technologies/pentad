// Screen 42 (APP-242): what may be muted, and the quiet hours. It can reach nothing about safety: what may wait is a list in the code.
import { Hono, type Context } from 'hono';
import { demoNoticeSettings } from '@pentad/shared/demo';
import { NoticeChange, type NoticeSettings } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount } from '../storage/account.ts';
import { noticeSettings, saveNoticeSettings } from '../storage/notice-settings.ts';

type C = Context<{ Bindings: Env }>;
const now = async (c: C): Promise<Response> => c.json({ as_of: new Date().toISOString(), mode: c.env.TRADING_MODE, sample: false, ...(await noticeSettings(c.env.DB, await ensureAccount(c.env))) } satisfies NoticeSettings);

export const settings = new Hono<{ Bindings: Env }>()
  .get('/notification-settings', c => (c.env.DATA_SOURCE === 'demo' ? c.json(demoNoticeSettings(c.env.TRADING_MODE)) : now(c)))
  .put('/notification-settings', async c => {
    const sent = NoticeChange.safeParse(await c.req.json().catch(() => null));
    if (!sent.success) return fail(c, 400, 'bad_change', 'That change was not understood. Nothing was changed.');
    if (c.env.DATA_SOURCE === 'demo') return c.json(demoNoticeSettings(c.env.TRADING_MODE, sent.data));
    await saveNoticeSettings(c.env.DB, await ensureAccount(c.env), sent.data, new Date().toISOString());
    return now(c);
  });
