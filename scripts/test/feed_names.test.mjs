// The one look at the names of Alpaca's feeds: one request, one fixed word in the public log, and the names only in the encrypted file.
// Every answer here comes from a server of the test's own.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ADDRESS, askOnce, feedNames, look, placeOf, wordsOf } from '../feed_names.mjs';

const KEYS = { ALPACA_KEY_ID: ' PKSENTINEL\n', ALPACA_SECRET_KEY: 'sentinel-secret' };
const story = (source, k) => ({ id: k, headline: 'sentinel headline', summary: 'sentinel summary', author: 'sentinel author', url: `https://www.Site-${k % 2}.example/sentinel-person/2026?by=sentinel#sentinel`, symbols: ['SENT'], source });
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
  assert.deepEqual(got, { say: 'shape fine; done', isDone: true, kept: { stories: 6, feeds: [
    { name: '(no name)', stories: 3, sites: [{ site: 'site-1.example', stories: 2, no_author: 0 }, { site: 'site-0.example', stories: 1, no_author: 0 }] },
    { name: 'feed one', stories: 2, sites: [{ site: 'site-0.example', stories: 2, no_author: 0 }] }, { name: ' feed two ', stories: 1, sites: [{ site: 'site-1.example', stories: 1, no_author: 0 }] },
  ] } });
  assert.deepEqual(asked.map(r => [r.method, r.headers['apca-api-key-id'], r.headers['apca-api-secret-key']]), [['GET', 'PKSENTINEL', 'sentinel-secret']]); // there is a next page, and it is not asked for
  const { origin, pathname, searchParams } = new URL(ADDRESS);
  assert.deepEqual([origin, pathname, Object.fromEntries(searchParams)], ['https://data.alpaca.markets', '/v1beta1/news', { start: '2026-12-29T13:00:00Z', end: '2026-12-29T21:05:00Z', limit: '50', sort: 'desc', include_content: 'false' }]);
});

test('of an address only the name of the site is kept, and of a newsroom the first part of the path', () => {
  const none = '(no address that can be read)', odd = '(an address of another kind)', long = 'a'.repeat(60);
  const cases = [
    ['https://www.News.Example/a-person/story?by=x#y', { site: 'news.example' }], ['https://money.news.example/x', { site: 'money.news.example' }], [' https://news.example. ', { site: 'news.example' }], ['https://www.www.example', { site: 'www.example' }],
    ['https://room.example/Press-Releases/a-person/2026', { site: 'room.example', section: 'press-releases' }], ['https://www.room.example/', { site: 'room.example', section: '(none)' }], ['https://room.example/2026/x', { site: 'room.example', section: '(number)' }],
    ['https://room.example/a-story-of-q4/x', { site: 'room.example', section: '(number)' }], [`https://room.example/${long}`, { site: 'room.example', section: long.slice(0, 40) }], ['https://room.example.other.example/news', { site: 'room.example.other.example' }], ['https://sub.room.example/news', { site: 'sub.room.example' }],
    [['https://some', 'one', ':pa', 'ss', '@news.example/x'].join(''), { site: odd }], ['https://news.example:8443/x', { site: odd }], ['http://news.example/x', { site: odd }], ['mailto:someone@news.example', { site: odd }], ['javascript:alert(1)', { site: odd }],
    ['//news.example/x', { site: none }], ['news.example/x', { site: none }], ['https://', { site: none }], ['https://a b/', { site: none }], ['', { site: none }], [null, { site: none }], [7, { site: none }],
  ];
  for (const [url, place] of cases) assert.deepEqual(placeOf(url, ['room.example']), place, String(url));
});

test('stories without an address or an author are counted as such, site by site', async () => {
  const of = (url, author) => ({ source: 'one', url, author }), news = [of('https://a.example/1', 'x'), of('https://a.example/2', ' '), of('https://a.example/3'), of('', ''), of('nonsense', 'x'), null, of('https://room.example/news/1', 'x'), of('https://room.example/press/1', 'x'), of('https://room.example/news/2', '')];
  const { kept } = await feedNames(KEYS, async () => ({ status: 200, text: JSON.stringify({ news }) }), ['room.example']);
  assert.deepEqual(kept, { stories: 9, feeds: [
    { name: 'one', stories: 8, sites: [{ site: 'a.example', stories: 3, no_author: 2 }, { site: 'room.example', stories: 3, no_author: 1, sections: { news: 2, press: 1 } }, { site: '(no address that can be read)', stories: 2, no_author: 1 }] },
    { name: '(no name)', stories: 1, sites: [{ site: '(no address that can be read)', stories: 1, no_author: 1 }] },
  ] });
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

test('a refusal keeps its status and the beginning of its words', async () => {
  const of = (status, text) => feedNames(KEYS, async () => ({ status, text }));
  assert.deepEqual(await of(401, 'not a key. '.repeat(300)), { say: 'shape fine; not known at Alpaca', isDone: false, kept: { status: 401, words: 'not a key. '.repeat(300).slice(0, 1000) } });
  const ordinary = '{"code":40110000,"message":"request is not authorized"}';
  assert.deepEqual((await of(403, ordinary)).kept, { status: 403, words: ordinary });
  assert.deepEqual((await of(403, null)).kept, { status: 403, words: null });
});

test('no piece of a key is kept, however it is written and wherever it stands in the text', () => {
  const id = ['PK', 'Q7X2M9TB4LZ8WCRA5E'].join(''), secret = ['hT4/vQ9+xN2', 'bL7sJ3kW8pZ6', 'mR1cY5dF0gA4uE9i'].join('/'), hex = s => [...s].map(c => `%${c.charCodeAt(0).toString(16)}`).join('');
  const forms = [secret, id, secret.replaceAll('/', '\\/'), encodeURIComponent(secret), hex(secret), id.toLowerCase(), secret.slice(0, 30), `${secret.slice(0, 20)}********`, id.slice(0, 12), secret.slice(-8), [...id].join(' ')];
  for (const f of forms) for (const text of [`no ${f} here`, `${'word '.repeat(400)}${f}`]) assert.equal(wordsOf(text, [id, secret]), null, f);
  assert.equal(wordsOf(`auth ${Buffer.from(`${id}:${secret}`).toString('base64')} refused`, [id, secret]), 'auth … refused');
});

test('keys that look swapped or live are never sent, and the log does not say which it is', async () => {
  const cases = [['PKA', 'secret-long', 'shape fine'], ['secret-long', 'PKA', 'swapped?'], ['secret', 'PKLONGERTHANTHAT', 'swapped?'], ['a-longer-id', 'short', 'swapped?'], ['AKA', 'secret-long', 'a live key?'], ['CKA', 'secret-long', 'shape not known']];
  for (const [ALPACA_KEY_ID, ALPACA_SECRET_KEY, shape] of cases) {
    let asked = 0;
    const got = await feedNames({ ALPACA_KEY_ID, ALPACA_SECRET_KEY }, async () => { asked++; return { status: 500, text: '' }; });
    assert.doesNotMatch(got.say, /live|swapped/);
    if (shape.endsWith('?')) assert.deepEqual([got, asked], [{ say: 'the keys are not as expected, nothing was asked', kept: { shape } }, 0]);
    else assert.deepEqual([got.say, asked], [`${shape}; a fault at Alpaca`, 1]);
  }
});

test('the file opens with the key alone and holds nothing of a story; when nothing can be encrypted, nothing is asked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeds-')), at = f => path.join(dir, f), page = async () => ({ status: 200, text: PAGE });
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', at('key'), '-out', at('pem'), '-subj', '/CN=test', '-days', '2'], { stdio: 'ignore' });
    assert.deepEqual(await look(KEYS, page, at('pem'), at('cms')), { say: 'shape fine; done', isDone: true });
    assert.ok(!fs.readFileSync(at('cms')).toString('latin1').includes('feed one') && !fs.readFileSync(at('cms')).toString('latin1').includes('.example'));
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
