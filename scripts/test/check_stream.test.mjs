// The measurement of ADR-046 on an Alpaca that we play: the count, and that nothing of a price or a key is asked for or said.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { STREAMS, evening, inWords, measure } from '../check_stream.mjs';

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
test('the log gets one of four sentences and never a number: only a minute in which nothing went while both were open says so', () => {
  assert.deepEqual([[0, 0], [3, 0], [0, 2], [3, 3], null, new Error('no count')].map(inWords), ['nothing taken', 'nothing taken', ...Array(2).fill('something taken, or not clear: run it again'), 'no answer', 'no answer']);
});
test('a count that stands still is no answer, and never "nothing taken"', async () => {
  const still = async () => new Response('{}', { headers: { 'x-ratelimit-remaining': '200', 'x-ratelimit-reset': '1000000080' } }), a = alpaca(0);
  await assert.rejects(measure(KEYS, { ...a.with, fetcher: still }), error => inWords(error) === 'the count doesn’t move: no answer');
});
test('not while the evening\'s analysis may need Alpaca: 20:45 to 23:00 in the UK, in summer too', () => {
  const at = ['2027-01-02T20:44:00Z', '2027-01-02T20:45:00Z', '2027-01-02T22:59:00Z', '2027-01-02T23:00:00Z', '2027-07-02T19:45:00Z', '2027-07-02T22:00:00Z'];
  assert.deepEqual(at.map(t => evening(Date.parse(t))), [false, true, true, false, true, false]);
});
test('the workflow: by hand only, from the default branch, and it gets the two keys of the paper account and nothing else', async () => {
  const text = await readFile(new URL('../../.github/workflows/check-stream.yml', import.meta.url), 'utf8');
  assert.match(text, /^on:\n {2}workflow_dispatch:\npermissions:\n {2}contents: read\n/m);
  assert.match(text, /if: github\.ref_name == github\.event\.repository\.default_branch/);
  assert.deepEqual([...text.matchAll(/secrets\.(\w+)/g)].map(m => m[1]), ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY']);
});
