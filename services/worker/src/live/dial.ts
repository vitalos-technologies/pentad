// The way out to Alpaca's streams of prices (DAT-064, ADR-046). It stands beside the client of providers/, which asks a question and reads an answer;
// this stays open. Two addresses, both of prices alone: an order has no way through them.
import type { Dial, Market } from './relay.ts';

const AT: Record<Market, string> = { shares: 'https://stream.data.alpaca.markets/v2/iex', coins: 'https://stream.data.alpaca.markets/v1beta3/crypto/us' };
const PATIENCE_MS = 10_000;
/** Never sent on to another address: our keys are the first thing that is said on the line. */
export const alpaca: Dial = async market => {
  let late = false;
  const got = fetch(AT[market], { headers: { upgrade: 'websocket' }, redirect: 'manual' }).then(res => { if (late) { res.webSocket?.accept(); res.webSocket?.close(); } return res.webSocket; });
  return Promise.race([got, new Promise<null>(done => { setTimeout(() => { late = true; done(null); }, PATIENCE_MS); })]);
};
