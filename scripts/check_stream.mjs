#!/usr/bin/env node
// Does an open stream take anything from the calls that Alpaca allows in a minute? (ADR-046, .github/workflows/check-stream.yml, by hand only)
// Two minutes, each from its first second: in one nothing is open, in the other the shares' and the coins' stream are, signed in and asked for nothing, so no price
// ever comes here. At the start and the end of each, one free question that has no price in its answer. Alpaca's own count of what is left says how many calls went between the two.
// The log is public: it gets those two numbers, or "no answer". The app's own calls of the same minute count with them, so a difference is looked at again, and none is the answer.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const QUESTION = 'https://data.alpaca.markets/v2/stocks/meta/exchanges';
export const STREAMS = ['wss://stream.data.alpaca.markets/v2/iex', 'wss://stream.data.alpaca.markets/v1beta3/crypto/us'];
const rest = ms => new Promise(done => { setTimeout(done, ms); });

/** How many calls are left in this minute, and when the next one begins. */
async function left(headers, fetcher) {
  const res = await fetcher(QUESTION, { headers: { ...headers, 'user-agent': 'pentad-check/1.0' }, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  const [n, next] = ['x-ratelimit-remaining', 'x-ratelimit-reset'].map(h => Number(res.headers.get(h) ?? NaN));
  await res.body?.cancel();
  if (res.status !== 200 || !Number.isFinite(n) || !Number.isFinite(next)) throw new Error('no count');
  return { n, next: next * 1000 };
}
/** Open and signed in, or it fails. */
const open = (url, { key, secret }, Socket) => new Promise((done, no) => {
  const line = new Socket(url), fails = () => { line.close(); no(new Error('no line')); };
  let here = false;
  setTimeout(() => { if (!here) fails(); }, 15_000).unref();
  line.onerror = fails;
  line.onopen = () => { line.send(JSON.stringify({ action: 'auth', key, secret })); };
  line.onmessage = e => { const said = String(e.data); if (said.includes('"error"')) fails(); else if (said.includes('authenticated')) { here = true; done(line); } };
});

/** The calls that went in a minute beyond our own question: [nothing open, both open]. */
export async function measure({ key, secret }, { fetcher = fetch, Socket = globalThis.WebSocket, wait = rest, now = Date.now } = {}) {
  const headers = { 'apca-api-key-id': key, 'apca-api-secret-key': secret }, out = [];
  for (const streams of [[], STREAMS]) {
    await wait(Math.max(0, (await left(headers, fetcher)).next - now()) + 1000);
    const before = await left(headers, fetcher), lines = [];
    try {
      for (const url of streams) lines.push(await open(url, { key, secret }, Socket));
      await wait(30_000);
      const after = await left(headers, fetcher);
      if (after.next !== before.next) throw new Error('another minute');
      out.push(before.n - after.n - 1);
    } finally { for (const l of lines) l.close(); }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [key, secret] = ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'].map(n => process.env[n]?.trim());
  const got = key && secret ? await measure({ key, secret }).catch(() => null) : null;
  console.log(got ? `calls beside ours in a minute: ${got[0]} with nothing open, ${got[1]} with both streams open` : 'no answer');
  process.exitCode = got ? 0 : 1;
}
