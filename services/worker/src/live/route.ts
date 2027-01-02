// The way in to live prices: GET /api/live as a WebSocket (DAT-064, ADR-046, docs/47-api.md).
import type { Context } from 'hono';
import { decodeJwt } from 'jose';
import type { App, Env } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import { fail } from '../respond.ts';
import { coveredOf } from '../storage/names.ts';
import { alpaca } from './dial.ts';
import { ENDS, relay, type Dial } from './relay.ts';

/** Ends with the sign-in: the check before every route has read this token already and found it good. */
function signedInUntil(token: string | undefined): number { const until = token && decodeJwt(token).exp; return until ? until * 1000 : Infinity; }

export const live = (dial: (env: Env) => Dial = alpaca) => async (c: Context<App>): Promise<Response> => {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') return fail(c, 400, 'not_a_stream', 'There is nothing to read at this address.');
  // A browser lets any page open a connection to us and sends the sign-in along, so it is the page's own address that decides.
  if (c.req.header('origin') !== new URL(c.req.url).origin) return fail(c, 403, 'wrong_origin', 'This did not come from Pentad.');
  const { DATA_SOURCE, ALPACA_KEY_ID: key, ALPACA_SECRET_KEY: secret, DB } = c.env, { 0: page, 1: mine } = new WebSocketPair();
  mine.accept();
  if (DATA_SOURCE !== 'live' || !key || !secret) mine.close(ENDS.never);
  else if (await mustWait(DB, Date.now())) mine.close(ENDS.evening);
  else relay({ page: mine, dial: dial(c.env), keys: { key, secret }, covered: names => coveredOf(DB, names), mustWait: () => mustWait(DB, Date.now()), signedInUntil: signedInUntil(c.req.header('cf-access-jwt-assertion')) });
  return new Response(null, { status: 101, webSocket: page });
};
