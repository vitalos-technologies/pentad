// Screen 47: how prices, research, the broker, the comparison with it and the notifications stand, each by itself with its last success
// (APP-247). For the Owner alone: the health check's pass opens /api/health and nothing else, and nothing is built below that address.
import { PARTS, type PartState, type System } from '@pentad/shared/schemas';
import { demoSystem } from '@pentad/shared/demo';
import type { Context } from 'hono';
import { checkAccount, type Check } from '../broker/connect.ts';
import { isRoundDue, lastRound } from '../broker/reconcile.ts';
import { switchState } from '../broker/switch.ts';
import type { App } from '../env.ts';
import { logError } from '../log.ts';
import { PRICE_CHECK } from '../run/tries.ts';
import { unheardSince } from '../storage/push.ts';
import { LATE_MS, brokerState, lastWatch, type Round } from './agents.ts';
import { accountOf } from './rows.ts';

interface Stand { state: PartState; last_good_at: string | null }
const OFF: Stand = { state: 'off', last_good_at: null }, UNKNOWN: Stand = { state: 'unknown', last_good_at: null };
/** The evening comes once a day, and its steps end within the hour and a quarter that it may take. */
const EVENING_LATE_MS = 26 * 3_600_000;
/** So many tries in a row that failed are no passing fault of the push service. */
const FAILING = 3;

/** How a step of the evening run went the last time, from the last month of evenings. */
async function step(db: D1Database, account: string, name: string, now: number): Promise<Stand> {
  const { results } = await db.prepare(`SELECT ok, finished_at AS at FROM job_runs WHERE step = ?2 AND finished_at IS NOT NULL
    AND run_id IN (SELECT id FROM runs WHERE account_id = ?1 AND kind = 'daily' ORDER BY london_date DESC LIMIT 31) ORDER BY finished_at DESC, rowid DESC`).bind(account, name).all<{ ok: number; at: string }>();
  const [last] = results, good = results.find(r => r.ok === 1)?.at ?? null;
  // An evening that broke off before this step has no row of it: then the one before shows, and is too old.
  const ran = last !== undefined || (await db.prepare("SELECT 1 AS found FROM runs WHERE account_id = ? AND kind = 'daily' LIMIT 1").bind(account).first('found')) !== null;
  if (!ran) return OFF;
  if (!last) return { state: 'bad', last_good_at: null };
  return { state: last.ok !== 1 ? 'bad' : now - Date.parse(last.at) > EVENING_LATE_MS ? 'late' : 'ok', last_good_at: good };
}

async function comparison(db: D1Database, account: string, now: number): Promise<Stand> {
  const at = new Date(now).toISOString(), last = await lastRound(db, account, at), stopped = (await switchState(db, account)).cause === 'reconciliation';
  // Good is one that was finished and found nothing. One that found a difference was finished too.
  const good = await db.prepare("SELECT finished_at AS at FROM job_runs WHERE step = 'reconcile' AND agent = ? AND ok = 1 AND json_extract(note, '$.rounds') = 0 ORDER BY rowid DESC LIMIT 1").bind(account).first<string>('at');
  if (last.at === null) return UNKNOWN;
  const state = stopped || (last.note?.rounds ?? 0) >= 2 ? 'bad' : now - Date.parse(last.at) > LATE_MS && isRoundDue(last, at) ? 'late' : !last.ok || last.note?.rounds !== 0 ? 'unknown' : 'ok';
  return { state, last_good_at: good };
}

async function notifications(db: D1Database, account: string, now: number): Promise<Stand> {
  const row = (await db.prepare(`SELECT COUNT(*) AS devices, MAX(last_ok_at) AS good,
    (SELECT COUNT(*) FROM push_deliveries d JOIN push_subscriptions s ON s.id = d.subscription_id WHERE s.account_id = ?1 AND d.tries >= ${FAILING} AND d.tried_at > ?2) AS failing
    FROM push_subscriptions WHERE account_id = ?1`).bind(account, new Date(now - 86_400_000).toISOString()).first<{ devices: number; good: string | null; failing: number }>())!;
  const unheard = await unheardSince(db, new Date(now).toISOString()) !== null;
  if (!row.devices) return unheard ? { state: 'bad', last_good_at: null } : OFF;
  return { state: unheard || row.failing > 0 ? 'bad' : row.good === null ? 'unknown' : 'ok', last_good_at: row.good };
}

export const systemWith = (check: Check) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoSystem(mode));
  const now = Date.now(), asked = check(c.env).catch(() => undefined);
  /** Each by itself: one that can't be read is not known, and hides none of the others. */
  const part = async (name: string, look: (account: string) => Promise<Stand>): Promise<Stand> => {
    try { const account = await accountOf(db); return account === null ? OFF : await look(account); } catch (error) { logError('system', error, { signal: name }); return UNKNOWN; }
  };
  const connected = await asked;
  const looks: Record<(typeof PARTS)[number], (account: string) => Promise<Stand>> = {
    prices: a => step(db, a, PRICE_CHECK, now),
    research: a => step(db, a, 'research result', now),
    broker: async a => {
      if (connected === undefined) return UNKNOWN;
      if (connected === null) return OFF;
      const b = brokerState(connected, (await lastWatch(db, a, now).all<Round>()).results[0], now);
      return { state: b.connected ? 'ok' : connected.stands === 'ok' ? 'late' : 'bad', last_good_at: b.answered_at };
    },
    comparison: async a => (connected === null ? OFF : comparison(db, a, now)),
    notifications: a => notifications(db, a, now),
  };
  const parts = await Promise.all(PARTS.map(async p => ({ part: p, ...(await part(p, looks[p])) })));
  return c.json({ as_of: new Date(now).toISOString(), mode, sample: false, parts } satisfies System);
};
export const system = systemWith(checkAccount);
