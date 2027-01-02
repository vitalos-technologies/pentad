// The way out to Alpaca's streams of prices (DAT-064, ADR-046). It stands beside the client of providers/, which asks a question and reads an answer;
// this stays open. Two addresses, both of prices alone: an order has no way through them. Each opening is counted like a call (DAT-004).
import { live } from '../../../../config/intelligence.json';
import type { Env } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import { allowances } from '../providers/allowances.ts';
import { Budget, realClock, type Clock } from '../providers/budget.ts';
import { hashOf } from '../providers/client.ts';
import { room } from '../routes/quotes.ts';
import { ulid } from '../storage/ids.ts';
import { addRawFetch, callsTo, usageOf } from '../storage/raw.ts';
import type { Dial, Market } from './relay.ts';

const AT: Record<Market, string> = { shares: 'https://stream.data.alpaca.markets/v2/iex', coins: 'https://stream.data.alpaca.markets/v1beta3/crypto/us' };
const PATIENCE_MS = 10_000;
/** The name of an opening beside the calls: one for shares and coins together, as the day's most is. */
export const OPENING = 'alpaca.live';

type Reach = (market: Market) => Promise<Pick<Response, 'status' | 'webSocket'> | null>;
/** Null: no answer in time. Never sent on to another address: our keys are the first thing that is said on the line. */
const reach: Reach = async market => {
  let late = false;
  const got = fetch(AT[market], { headers: { upgrade: 'websocket' }, redirect: 'manual' }).then(res => { if (late) { res.webSocket?.accept(); res.webSocket?.close(); } return res; });
  return Promise.race([got, new Promise<null>(done => { setTimeout(() => { late = true; done(null); }, PATIENCE_MS); })]);
};

/**
 * For one page. An opening asks for its turn first, as every call does, within what a screen may use of Alpaca's day and minute (routes/quotes.ts) and a most of its
 * own; and it leaves a row, also one that failed. The evening comes before both: between a run's start and its end nothing of this is written.
 */
export const alpaca = (env: Env, { to = reach, clock = realClock }: { to?: Reach; clock?: Clock } = {}): Dial => {
  const open = async (market: Market): ReturnType<Dial> => {
    const now = clock.now(), [evening, has, opened] = await Promise.all([mustWait(env.DB, now), room(env), callsTo(env.DB, 'alpaca', OPENING, now)]);
    if (evening) return 'evening';
    if (!has.day || opened >= live.openings_per_day) return 'enough';
    if (!has.now) return 'busy';
    const turn = await new Budget(allowances.alpaca, await usageOf(env.DB, 'alpaca', now), clock).take(clock.now() + PATIENCE_MS);
    if (turn !== 'go') return turn === 'held' ? 'busy' : 'enough';
    const res = await to(market).catch(() => null), socket = res?.webSocket ?? null, at = clock.now();
    const drop = (): void => { try { socket?.accept(); socket?.close(); } catch { /* it is closed */ } };
    try {
      if (await mustWait(env.DB, at)) { drop(); return 'evening'; }
      // 101 is an open line. No good answer of Alpaca's is counted here that an answer with a price would be taken for (`/health`).
      await addRawFetch(env.DB, { id: ulid(at), provider: 'alpaca', endpoint: OPENING, paramsHash: await hashOf({ market }), status: socket ? 101 : res && !(res.status >= 200 && res.status < 300) ? res.status : 0, bytes: 0, r2Key: null, fetchedAt: new Date(at).toISOString() });
    } catch (error) { drop(); throw error; }
    return socket ?? 'again';
  };
  // One after the other, or shares and coins would both see the same free place.
  let before: Promise<unknown> = Promise.resolve();
  return market => { const turn = before.then(() => open(market)); before = turn.catch(() => undefined); return turn; };
};
