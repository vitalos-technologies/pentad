// The measurement of ADR-046 on an Alpaca that we play: the count, and that nothing of a price or a key is asked for or said.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { STREAMS, measure } from '../check_stream.mjs';

/** 200 calls a minute, of which an open stream takes `each`. */
function alpaca(each, { refuses = false } = {}) {
  let at = 1_000_000_000_000, used = 0, minute = Math.floor(at / 60_000), opened = 0;
  const asked = [], said = [];
  const turn = () => { const m = Math.floor(at / 60_000); if (m !== minute) { minute = m; used = 0; } };
  class Socket {
    constructor(url) { asked.push(url); turn(); used += each; opened++; void Promise.resolve().then(() => this.onopen()); }
    send(text) { said.push(text); void Promise.resolve().then(() => this.onmessage({ data: refuses ? '[{"T":"error","code":406}]' : '[{"T":"success","msg":"authenticated"}]' })); }
    close() { opened--; }
  }
  return {
    asked, said, open: () => opened,
    with: {
      Socket, now: () => at, wait: async ms => { at += ms; },
      fetcher: async url => { asked.push(url); turn(); used++; return new Response('{}', { headers: { 'x-ratelimit-remaining': String(200 - used), 'x-ratelimit-reset': String((minute + 1) * 60) } }); },
    },
  };
}
const KEYS = { key: 'a-key', secret: 'a-secret' };

test('it says how many calls an open stream takes, none or some, and closes both', async () => {
  for (const each of [0, 1]) { const a = alpaca(each); assert.deepEqual(await measure(KEYS, a.with), [0, 2 * each]); assert.equal(a.open(), 0); }
});
test('it asks for no price: one question without any, and the streams for nothing but to be signed in', async () => {
  const a = alpaca(0);
  await measure(KEYS, a.with);
  assert.deepEqual([...new Set(a.asked)].sort(), ['https://data.alpaca.markets/v2/stocks/meta/exchanges', ...STREAMS].sort());
  assert.deepEqual(a.said.map(s => JSON.parse(s).action), ['auth', 'auth']);
});
test('a refusal is no number, and nothing stays open', async () => {
  const a = alpaca(0, { refuses: true });
  await assert.rejects(measure(KEYS, a.with));
  assert.equal(a.open(), 0);
});
test('the workflow: by hand only, from the default branch, and it gets the two keys of the paper account and nothing else', async () => {
  const text = await readFile(new URL('../../.github/workflows/check-stream.yml', import.meta.url), 'utf8');
  assert.match(text, /^on:\n {2}workflow_dispatch:\npermissions:\n {2}contents: read\n/m);
  assert.match(text, /if: github\.ref_name == github\.event\.repository\.default_branch/);
  assert.deepEqual([...text.matchAll(/secrets\.(\w+)/g)].map(m => m[1]), ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY']);
});
