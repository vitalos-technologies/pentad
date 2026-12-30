// The one look at the names of Alpaca's feeds: one request, one fixed word in the public log, and the names only in the encrypted file.
// Every answer here comes from a server of the test's own.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ADDRESS, askOnce, feedNames, look } from '../feed_names.mjs';

const KEYS = { ALPACA_KEY_ID: ' PKSENTINEL\n', ALPACA_SECRET_KEY: 'sentinel-secret' };
const story = (source, k) => ({ id: k, headline: 'sentinel headline', summary: 'sentinel summary', author: 'sentinel author', url: 'https://sentinel.example', symbols: ['SENT'], source });
const PAGE = JSON.stringify({ news: ['feed one', ' feed two ', 'feed one', '', undefined, 7].map(story), next_page_token: 'sentinel-next' });

/** Runs `work` beside a server that counts what it is asked. */
async function beside(answer, work) {
  const asked = [], server = http.createServer((req, res) => { asked.push(req); answer(res); }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const here = `http://127.0.0.1:${server.address().port}`, to = address => address.replace('https://data.alpaca.markets', here);
  try { return [await work({ here, ask: (address, headers, more) => askOnce(to(address), headers, { request: http.request, ...more }) }), asked]; } finally { server.closeAllConnections(); server.close(); }
}
const says = (status, text = 'sentinel words') => res => { res.writeHead(status, { location: '/again', 'retry-after': '0' }).end([204, 304].includes(status) ? undefined : text); };

test('the newest 50 of one US session are asked for once, and only the names, as they came, and their counts are kept', async () => {
  const [got, asked] = await beside(says(200, PAGE), ({ ask }) => feedNames(KEYS, ask));
  assert.deepEqual(got, { say: 'shape fine; done', isDone: true, kept: { stories: 6, feeds: [['(no name)', 3], ['feed one', 2], [' feed two ', 1]] } });
  assert.deepEqual(asked.map(r => [r.method, r.headers['apca-api-key-id'], r.headers['apca-api-secret-key']]), [['GET', 'PKSENTINEL', 'sentinel-secret']]); // there is a next page, and it is not asked for
  const { origin, pathname, searchParams } = new URL(ADDRESS);
  assert.deepEqual([origin, pathname, Object.fromEntries(searchParams)], ['https://data.alpaca.markets', '/v1beta1/news', { start: '2026-12-29T13:00:00Z', end: '2026-12-29T21:05:00Z', limit: '50', sort: 'desc', include_content: 'false' }]);
});

test('whatever the status, one start makes one request, and only 200 is an answer', async () => {
  const words = { 200: 'done', 401: 'not known at Alpaca', 403: 'not allowed', 429: 'too many calls' };
  for (let status = 200; status < 600; status++) {
    const [{ say }, asked] = await beside(says(status, PAGE), ({ ask }) => feedNames(KEYS, ask));
    assert.deepEqual([say.replace('shape fine; ', ''), asked.length], [words[status] ?? (status >= 500 ? 'a fault at Alpaca' : 'a wrong question'), 1], String(status));
  }
});

test('an answer that is none, stops half way, never comes or is no page of news: one request and one fixed word, and nothing is kept', async () => {
  const cases = [
    [res => res.destroy(), 'no answer'], [() => undefined, 'no answer'],
    [res => { res.writeHead(200, { 'content-length': 999 }).write('{"news":['); setTimeout(() => res.destroy(), 20); }, 'cut off'], [res => { res.writeHead(200).write('{"news":['); }, 'cut off'],
    ...['sentinel', '{}', 'null', '', '{"news":{"a":1}}'].map(text => [says(200, text), 'not a page of news']), [says(200, '{"news":[]}'), 'an empty page'],
  ];
  for (const [k, [answer, say]] of cases.entries()) {
    const [got, asked] = await beside(answer, ({ ask }) => feedNames(KEYS, (a, h) => ask(a, h, { patienceMs: 300 })));
    assert.deepEqual([got, asked.length], [{ say: `shape fine; ${say}`, isDone: false, kept: undefined }, 1], String(k));
  }
  for (const env of [{}, { ALPACA_KEY_ID: 'PKA' }, { ...KEYS, ALPACA_SECRET_KEY: ' ' }]) assert.deepEqual(await feedNames(env, () => assert.fail('asked without a key')), { say: 'no key' });
});

test('a refusal keeps its status and the beginning of its words, and nothing when a key is in them', async () => {
  const of = (status, text) => feedNames(KEYS, async () => ({ status, text }));
  assert.deepEqual(await of(401, 'w'.repeat(3000)), { say: 'shape fine; not known at Alpaca', isDone: false, kept: { status: 401, words: 'w'.repeat(1000) } });
  for (const text of ['no PKSENTINEL here', 'no sentinel-secret here', null]) assert.deepEqual((await of(403, text)).kept, { status: 403, words: null });
});

test('keys that look swapped or live are never sent', async () => {
  const cases = [['PKA', 'secret-long', 'shape fine'], ['secret-long', 'PKA', 'swapped?'], ['secret', 'PKLONGERTHANTHAT', 'swapped?'], ['a-longer-id', 'short', 'swapped?'], ['AKA', 'secret-long', 'a live key?'], ['CKA', 'secret-long', 'shape not known']];
  for (const [ALPACA_KEY_ID, ALPACA_SECRET_KEY, shape] of cases) {
    let asked = 0;
    const { say } = await feedNames({ ALPACA_KEY_ID, ALPACA_SECRET_KEY }, async () => { asked++; return { status: 500, text: '' }; });
    assert.deepEqual([say, asked], /\?$/.test(shape) ? [shape, 0] : [`${shape}; a fault at Alpaca`, 1]);
  }
});

test('the file opens with the key alone and holds nothing of a story; when nothing can be encrypted, nothing is asked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeds-')), at = f => path.join(dir, f), page = async () => ({ status: 200, text: PAGE });
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', at('key'), '-out', at('pem'), '-subj', '/CN=test', '-days', '2'], { stdio: 'ignore' });
    assert.deepEqual(await look(KEYS, page, at('pem'), at('cms')), { say: 'shape fine; done', isDone: true });
    assert.ok(!fs.readFileSync(at('cms')).toString('latin1').includes('feed one'));
    const opened = execFileSync('openssl', ['cms', '-decrypt', '-binary', '-inform', 'DER', '-in', at('cms'), '-inkey', at('key')], { encoding: 'utf8' });
    assert.match(opened, /feed one/);
    assert.doesNotMatch(opened, /sentinel|SENT/);
    assert.deepEqual(await look(KEYS, () => assert.fail('asked'), at('none'), at('lost')), { say: 'could not be encrypted, so nothing was asked', isDone: false });
    assert.deepEqual(await look(KEYS, async () => ({ status: 429, text: 'x' }), at('pem'), at('lost')), { say: 'shape fine; too many calls', isDone: false });
    assert.ok(!fs.existsSync(at('lost')));
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the log has the one word and nothing of the key, the feeds or the stories, and the run is red unless it is done', async () => {
  const file = new URL('../../feed-names.cms', import.meta.url);
  for (const [answer, said, code] of [[says(200, PAGE), 'done', 0], [says(403), 'not allowed', 1], [says(421), 'a wrong question', 1], [res => res.destroy(), 'no answer', 1]]) {
    try {
      const [[out, exit], asked] = await beside(answer, async ({ here }) => {
        const stand = `import http from 'node:http'; import https from 'node:https'; https.request = (a, o, f) => http.request(a.replace('https://data.alpaca.markets', '${here}'), o, f);`;
        const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(stand)}`, new URL('../feed_names.mjs', import.meta.url).pathname], { env: { PATH: process.env.PATH, ...KEYS } });
        let all = '';
        for (const stream of [child.stdout, child.stderr]) stream.on('data', piece => { all += piece; });
        const [status] = await once(child, 'close');
        return [all, status];
      });
      assert.deepEqual([out, exit, asked.length, fs.existsSync(file)], [`shape fine; ${said}\n`, code, 1, ['done', 'not allowed'].includes(said)]);
    } finally { fs.rmSync(file, { force: true }); }
  }
});

test('the workflow: by hand only, from the default branch, once, with one step that has the keys', () => {
  const flow = fs.readFileSync(new URL('../../.github/workflows/feed-names.yml', import.meta.url), 'utf8').replace(/^ *#.*$/gm, '');
  assert.match(flow, /\non:\n {2}workflow_dispatch:\npermissions:\n {2}contents: read\n/);
  assert.match(flow, /\n {4}if: github\.ref_name == github\.event\.repository\.default_branch && github\.run_attempt == 1\n {4}environment: pentad\n/);
  assert.doesNotMatch(flow, /\b(?:make|pnpm|npm|npx|corepack|wrangler)\b/); // nothing is installed beside a key
  assert.match(flow, /\n {6}- if: always\(\)\n {8}uses: actions\/upload-artifact@/); // a refusal's file too
  const keyed = flow.split(/\n {6}- /).filter(s => /secrets\./.test(s));
  assert.deepEqual(keyed.map(s => /^run: (.*)\n/.exec(s)?.[1]), ['node scripts/feed_names.mjs']);
  assert.deepEqual([...flow.matchAll(/secrets\.(\w+)/g)].map(m => m[1]), ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY']);
  assert.deepEqual([...flow.matchAll(/\n +path: (.*)/g)].map(m => m[1]), ['feed-names.cms']); // the encrypted file and no other
});
