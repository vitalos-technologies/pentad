// The way in to live prices: GET /api/live as a WebSocket (DAT-064, ADR-046, docs/47-api.md).
import type { Context } from 'hono';
import { decodeJwt } from 'jose';
import type { App } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import { logFault } from '../log.ts';
import { fail } from '../respond.ts';
import { coveredOf } from '../storage/names.ts';
import { ENDS, relay, type Dial, type Market } from './relay.ts';

const AT: Record<Market, string> = { shares: 'https://stream.data.alpaca.markets/v2/iex', coins: 'https://stream.data.alpaca.markets/v1beta3/crypto/us' };
const PATIENCE_MS = 10_000;
/** Only prices can come from this address: an order has no way through it. */
const alpaca: Dial = async market => {
  let late = false;
  const got = fetch(AT[market], { headers: { upgrade: 'websocket' } }).then(res => { if (late) { res.webSocket?.accept(); res.webSocket?.close(); } return res.webSocket; });
  return Promise.race([got, new Promise<null>(done => { setTimeout(() => { late = true; done(null); }, PATIENCE_MS); })]);
};

/** Ends with the sign-in: the check before every route has read this token already and found it good. */
function signedInUntil(token: string | undefined): number { const until = token && decodeJwt(token).exp; return until ? until * 1000 : Infinity; }

export const live = (dial: Dial = alpaca) => async (c: Context<App>): Promise<Response> => {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') return fail(c, 400, 'not_a_stream', 'There is nothing to read at this address.');
  // A browser lets any page open a connection to us and sends the sign-in along, so it is the page's own address that decides.
  if (c.req.header('origin') !== new URL(c.req.url).origin) return fail(c, 403, 'wrong_origin', 'This did not come from Pentad.');
  const { DATA_SOURCE, ALPACA_KEY_ID: key, ALPACA_SECRET_KEY: secret, DB } = c.env, { 0: page, 1: mine } = new WebSocketPair();
  mine.accept();
  if (DATA_SOURCE !== 'live' || !key || !secret) mine.close(ENDS.never);
  else if (await mustWait(DB, Date.now())) mine.close(ENDS.evening);
  else {
    relay({
      page: mine, dial, keys: { key, secret }, covered: names => coveredOf(DB, names), mustWait: () => mustWait(DB, Date.now()), signedInUntil: signedInUntil(c.req.header('cf-access-jwt-assertion')),
      fault: (what, code) => { logFault('live', what, code === undefined ? {} : { code }); },
    });
  }
  return new Response(null, { status: 101, webSocket: page });
};
