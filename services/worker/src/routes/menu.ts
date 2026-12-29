import type { Context } from 'hono';
import { demoMenu } from '@pentad/shared/demo';
import type { Menu } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { accountOf, firstPin, headOf, lastValue, runHead } from './rows.ts';

/** Screen 02. Two trips to the database. */
export async function menu(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoMenu(mode));
  const account = await accountOf(db);
  const [value, run, pin, unread] = account === null ? [] : await db.batch([
    lastValue(db, account), runHead(db, account, null), firstPin(db, account),
    db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND read_at IS NULL').bind(account),
  ]);
  return c.json({
    as_of: new Date().toISOString(), mode, sample: false,
    value_cents: (value?.results[0] as { value: number } | undefined)?.value ?? null, unread: (unread?.results[0] as { n: number } | undefined)?.n ?? 0,
    run_status: headOf(run?.results[0])?.status ?? null, live_locked: mode !== 'live', alerts_symbol: (pin?.results[0] as { symbol: string } | undefined)?.symbol ?? null,
  } satisfies Menu);
}
