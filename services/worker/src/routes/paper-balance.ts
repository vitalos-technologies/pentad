// A look at the Owner's practice money at Alpaca, until Pentad has a value of its own, on the Owner's word (APP-308, ADR-041). It is one GET to one fixed address. It stands
// apart from broker/ on purpose: it takes nothing from there and nothing there may take it, so that no order, no run and no record can ever rest
// on it. Nothing of it is stored but that a call was made. The day the broker is connected this file goes.
import type { Context } from 'hono';
import { parseDecimal } from '@pentad/core/decimal';
import { CENT } from '@pentad/core/sizing';
import type { PaperBalance } from '@pentad/shared/schemas';
import { paper_balance as allowed } from '../../../../config/intelligence.json';
import type { Env } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import { BadRow } from '../providers/check.ts';
import { ProviderClient, type Transport } from '../providers/client.ts';
import { room } from './quotes.ts';

const KEEP_MS = allowed.minutes * 60_000, PATIENCE_MS = 4000, MOST_BYTES = 20_000;

interface Seen { equity_cents: number; cash_cents: number; read_at: string }
const cents = (v: unknown): number => {
  if (typeof v !== 'string') throw new BadRow('an amount that is no text');
  let units: bigint;
  try { units = parseDecimal(v, 'round'); } catch { throw new BadRow('an amount that is no number'); }
  const half = CENT / 2n;
  return Number(units < 0n ? -((-units + half) / CENT) : (units + half) / CENT);
};
/** Two figures, and nothing else of what came: not the number of the account, not in an error either. */
async function figures(body: ReadableStream<Uint8Array>): Promise<Pick<Seen, 'equity_cents' | 'cash_cents'>> {
  const reader = body.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  for (let p = await reader.read(); !p.done; p = await reader.read()) { parts.push(p.value); size += p.value.length; if (size > MOST_BYTES) { await reader.cancel(); throw new BadRow('more than an account'); } }
  let said: unknown;
  try { said = JSON.parse(await new Blob(parts).text()); } catch { throw new BadRow('not an account'); }
  const a = (typeof said === 'object' && said !== null ? said : {}) as Record<string, unknown>;
  // The address takes paper keys only. The number is a second witness: Alpaca's paper accounts begin with PA.
  if (typeof a.account_number !== 'string' || !a.account_number.startsWith('PA') || a.currency !== 'USD') throw new BadRow('not a paper account in dollars');
  return { equity_cents: cents(a.equity), cash_cents: cents(a.cash) };
}

/** `now` and `transport` are for the tests. */
export function paperBalance({ now = () => Date.now(), transport }: { now?: () => number; transport?: Transport } = {}): (c: Context<{ Bindings: Env }>) => Promise<Response> {
  let last: Seen | null = null;
  return async c => {
    const { env } = c, at = now();
    const answer = (state: PaperBalance['state'], account: Seen | null = null): Response => c.json({ as_of: new Date(at).toISOString(), mode: env.TRADING_MODE, sample: env.DATA_SOURCE === 'demo', state, account } satisfies PaperBalance);
    if (env.DATA_SOURCE !== 'live' || env.TRADING_MODE !== 'paper' || env.BROKER !== 'fake') return answer('off');
    if (await env.DB.prepare('SELECT 1 FROM equity_snapshots LIMIT 1').first()) return answer('off');
    if (last && at - Date.parse(last.read_at) < KEEP_MS) return answer('read', last);
    // An old figure never stands in for one that didn't come.
    last = null;
    if (await mustWait(env.DB, at) || !(await room(env)).now) return answer('later');
    const got = await new ProviderClient(env, { patienceMs: PATIENCE_MS, ...(transport && { transport }) }).stream('alpaca.account', {}, figures, { onlyWithin: allowed.per_day });
    if (!got.ok) return answer(got.drop.reason === 'allowance' ? 'later' : 'no_answer');
    last = { ...got.value, read_at: new Date(now()).toISOString() };
    return answer('read', last);
  };
}
