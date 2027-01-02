#!/usr/bin/env node
// Does an open stream take anything from the calls that Alpaca allows in a minute? (ADR-046, .github/workflows/check-stream.yml, by hand only)
// Two minutes, each from its first second: in one nothing is open, in the other the shares' and the coins' stream are, signed in and asked for nothing, so no price
// ever comes here. At the start and the end of each, one free question that has no price in its answer. Alpaca's own count of what is left says how many calls went between the two.
// The log is public: it gets one of four sentences and no number. The app's own Worker asks Alpaca too, and its calls count with them: so only a minute in which nothing went while both streams were open
// says that they take nothing. First it is seen that the count moves at all, with our own two questions. Not while the evening's analysis may need Alpaca.
// What it doesn't say: anything about a stream that sends prices, for it asks for none, or about another count than the one of questions on shares.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const QUESTION = 'https://data.alpaca.markets/v2/stocks/meta/exchanges';
export const STREAMS = ['wss://stream.data.alpaca.markets/v2/iex', 'wss://stream.data.alpaca.markets/v1beta3/crypto/us'];
const rest = ms => new Promise(done => { setTimeout(done, ms); });

/** Our own question isn't in Alpaca's count, so the count says nothing about a stream either. */
export class StandsStill extends Error {}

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
      if (after.n >= before.n) throw new StandsStill('the count does not move');
      out.push(before.n - after.n - 1);
    } finally { for (const l of lines) l.close(); }
  }
  return out;
}

/** What the log says. */
export const inWords = got => (got instanceof StandsStill ? 'the count doesn’t move: no answer' : !Array.isArray(got) ? 'no answer' : got[1] === 0 ? 'nothing taken' : 'something taken, or not clear: run it again');
/** From 20:45 until 23:00 in the UK. */
export const evening = ms => { const t = new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }); return t >= '20:45' && t < '23:00'; };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [key, secret] = ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'].map(n => process.env[n]?.trim());
  const said = evening(Date.now()) ? 'not in the evening' : inWords(key && secret ? await measure({ key, secret }).catch(error => error) : null);
  console.log(said);
  process.exitCode = said === 'nothing taken' ? 0 : 1;
}
