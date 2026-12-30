// `GET /api/security` (APP-245): how the passkeys and the recovery code stand. It changes nothing: adding, removing and new codes keep the routes and the proofs they have.
import type { Context } from 'hono';
import { demoSecurity } from '@pentad/shared/demo';
import type { Security } from '@pentad/shared/schemas';
import { passkeyUse } from '../broker/passkeys.ts';
import type { App } from '../env.ts';
import { theAccount } from '../storage/account.ts';
import { hereOf } from './passkeys.ts';

export async function security(c: Context<App>): Promise<Response> {
  const { DB: db, RAW: raw, TRADING_MODE: mode, DATA_SOURCE } = c.env, now = new Date().toISOString();
  if (DATA_SOURCE === 'demo') return c.json(demoSecurity(mode));
  return c.json({ as_of: now, mode, sample: false, ...(await passkeyUse(db, raw, hereOf(c), await theAccount(db), now)) } satisfies Security);
}
