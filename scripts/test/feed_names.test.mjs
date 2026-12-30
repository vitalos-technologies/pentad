// The look at the sites that Alpaca's stories lead to: at most five requests, fixed words in the public log, and the names only in the encrypted file.
// Every answer here comes from a server of the test's own.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WINDOWS, addressOf, askOnce, look, lookAtSites, readAnswer, sectionOf, siteOf } from '../feed_names.mjs';

const KEYS = { ALPACA_KEY_ID: ' PKSENTINEL\n', ALPACA_SECRET_KEY: 'sentinel-secret' };
const story = (site, k) => ({ id: k, headline: 'sentinel headline', summary: 'sentinel summary', author: 'sentinel author', url: `https://www.${site}/sentinel-person/2026?by=sentinel#sentinel`, symbols: ['SENT'], source: 'a feed' });
const PAGE = JSON.stringify({ news: [...['one.example', 'two.example', 'One.example'].map(story), { ...story('x', 9), url: '' }], next_page_token: 'sentinel-next' });
const COUNTED = { stories: 4, sites: [['one.example', 'a feed', 2], ['two.example', 'a feed', 1], ['(no address that can be read)', 'a feed', 1]], sections: [] };
const five = word => `shape fine; ${Array(5).fill(word).join(', ')}`;

/** Runs `work` beside a server that counts what it is asked. */
async function beside(answer, work) {
  const asked = [], server = http.createServer((req, res) => { asked.push(req); answer(res); }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const here = `http://127.0.0.1:${server.address().port}`, to = address => address.replace('https://data.alpaca.markets', here);
  try { return [await work({ here, ask: (address, headers, more) => askOnce(to(address), headers, { request: http.request, ...more }) }), asked]; } finally { server.closeAllConnections(); server.close(); }
}
const says = (status, text = 'sentinel words') => res => { res.writeHead(status, { location: '/again', 'retry-after': '0' }).end([204, 304].includes(status) ? undefined : text); };

test('five periods are asked for, once each, and only the names of the sites and their counts are kept', async () => {
  const [got, asked] = await beside(says(200, PAGE), ({ ask }) => lookAtSites(KEYS, ask));
  assert.deepEqual(got, { say: five('done'), isDone: true, kept: WINDOWS.map(({ about, start, end }) => ({ about, start, end, ...COUNTED })) });
  assert.deepEqual(asked.map(r => [r.method, r.url]), WINDOWS.map(w => ['GET', addressOf(w).replace('https://data.alpaca.markets', '')])); // each has a next page, and it is not asked for
  assert.ok(asked.every(r => r.headers['apca-api-key-id'] === 'PKSENTINEL' && r.headers['apca-api-secret-key'] === 'sentinel-secret'));
});

test('never a sixth request, however many periods there are', async () => {
  const [, asked] = await beside(says(200, PAGE), ({ ask }) => lookAtSites(KEYS, ask, [...WINDOWS, ...WINDOWS]));
  assert.equal(asked.length, 5);
});

test('the periods: five of the last four weeks before 30 December 2026, three for shares on different weekdays, coins on a weekday and a Saturday', () => {
  assert.equal(new Set(WINDOWS.map(w => w.about)).size, 5);
  assert.equal(new Set(WINDOWS.map(addressOf)).size, 5);
  assert.deepEqual(WINDOWS.map(w => w.about.split(', ')[0]).sort(), ['coins', 'coins', 'shares', 'shares', 'shares']);
  assert.equal(WINDOWS.length, 5);
  for (const w of WINDOWS) {
    assert.ok(w.start < w.end && w.start >= '2026-12-02' && w.end <= '2026-12-30', w.about);
    assert.equal(new Date(w.start).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }), w.about.split(', ')[1]);
    const { origin, pathname, searchParams } = new URL(addressOf(w));
    assert.deepEqual([origin, pathname, Object.fromEntries(searchParams)], ['https://data.alpaca.markets', '/v1beta1/news', { start: w.start, end: w.end, ...(w.about.startsWith('coins') ? { symbols: 'BTCUSD,ETHUSD,SOLUSD,XRPUSD,DOGEUSD' } : {}), limit: '50', sort: 'desc', include_content: 'false' }]);
  }
});

test('of an address only the name of the site is kept', () => {
  const none = '(no address that can be read)', odd = '(an address of another kind)';
  const cases = [
    ['https://www.News.Example/a-person/story?by=x#y', 'news.example'], ['https://money.news.example/x', 'money.news.example'], [' https://news.example. ', 'news.example'], ['https://www.www.example', 'www.example'],
    [['https://some', 'one', ':pa', 'ss', '@news.example/x'].join(''), odd], ['https://news.example:8443/x', odd], ['http://news.example/x', odd], ['mailto:someone@news.example', odd], ['javascript:alert(1)', odd],
    ['//news.example/x', none], ['news.example/x', none], ['https://', none], ['https://a b/', none], ['', none], [null, none], [undefined, none], [7, none],
  ];
  for (const [url, site] of cases) assert.equal(siteOf(url), site, String(url));
});

test('of a newsroom, and of nobody else, the first part of the path is kept', () => {
  const cases = [
    ['https://www.reuters.com/Markets/a-person/2026', 'markets'], ['https://benzinga.com/press-releases/26/x', 'press-releases'], ['https://www.bloomberg.com/news/articles/a-person', 'news'], ['https://wsj.com//real-estate/x', 'real-estate'], ['https://ft.com/a_b_c/x', 'a_b_c'],
    ['https://www.ft.com/', '(no path)'], ['https://reuters.com/a-person', '(the only part)'], ['https://reuters.com/markets/', '(the only part)'], ['https://dowjones.com/news?a-person/x', '(the only part)'],
    ...['@a-person', 'a%20b', 'story-of-q4', '2026', 'a-short-headline-here', 'a.person', 'a'.repeat(41)].map(first => [`https://apnews.com/${first}/x`, '(no section)']), [`https://apnews.com/${'a'.repeat(40)}/x`, 'a'.repeat(40)],
    ['https://news.reuters.com/markets', null], ['https://reuters.com.example/markets', null], ['http://reuters.com/markets', null], ['https://other.example/markets', null], ['', null], [undefined, null],
  ];
  for (const [url, want] of cases) assert.equal(sectionOf(url), want, String(url));
});

test('the feed stands beside each site as it came, and the sections of the newsrooms beside them', () => {
  const of = (source, url) => ({ source, url }), news = [of(' One ', 'https://www.reuters.com/markets/x'), of(' One ', 'https://reuters.com/markets/y'), of('Two', 'https://reuters.com/world/y'), of('', 'https://benzinga.com/news/x'), of(7, 'https://other.example/news/x'), null];
  assert.deepEqual(readAnswer({ status: 200, text: JSON.stringify({ news }) }).kept, {
    stories: 6, sites: [['reuters.com', ' One ', 2], ['reuters.com', 'Two', 1], ['benzinga.com', '(no name)', 1], ['other.example', '(no name)', 1], ['(no address that can be read)', '(no name)', 1]],
    sections: [['reuters.com', 'markets', 2], ['reuters.com', 'world', 1], ['benzinga.com', 'news', 1]],
  });
});

test('whatever the status, a period is asked for once; a refusal ends the look, and only 200 is an answer', async () => {
  const ends = { 401: 'not known at Alpaca', 403: 'not allowed', 429: 'too many calls' };
  for (let status = 200; status < 600; status++) {
    const [{ say, isDone, kept }, asked] = await beside(says(status, PAGE), ({ ask }) => lookAtSites(KEYS, ask));
    const word = status === 200 ? 'done' : status >= 500 ? 'a fault at Alpaca' : 'a wrong question';
    assert.deepEqual([say, asked.length, isDone, kept?.length], ends[status] ? [`shape fine; ${ends[status]}`, 1, false, undefined] : [five(word), 5, status === 200, status === 200 ? 5 : undefined], String(status));
  }
});

test('an answer that is none, stops half way, never comes or is no page of news: one fixed word, and the next period is asked all the same', async () => {
  const cases = [
    [res => res.destroy(), 'no answer'], [() => undefined, 'no answer'],
    [res => { res.writeHead(200, { 'content-length': 999 }).write('{"news":['); setTimeout(() => res.destroy(), 20); }, 'cut off'], [res => { res.writeHead(200).write('{"news":['); }, 'cut off'],
    ...['sentinel', '{}', 'null', '', '{"news":{"a":1}}'].map(text => [says(200, text), 'not a page of news']), [says(200, '{"news":[]}'), 'an empty page'],
  ];
  for (const [k, [answer, word]] of cases.entries()) {
    let n = 0;
    const [got, asked] = await beside(res => (n++ ? says(200, PAGE)(res) : answer(res)), ({ ask }) => lookAtSites(KEYS, (a, h) => ask(a, h, { patienceMs: 300 })));
    assert.deepEqual([got.say, got.isDone, got.kept.length, asked.length], [`shape fine; ${word}, done, done, done, done`, false, 4, 5], String(k));
  }
  for (const env of [{}, { ALPACA_KEY_ID: 'PKA' }, { ...KEYS, ALPACA_SECRET_KEY: ' ' }]) assert.deepEqual(await lookAtSites(env, () => assert.fail('asked without a key')), { say: 'no key', isDone: false });
});

test('keys that look swapped or live are never sent, and the log does not say which it is', async () => {
  const cases = [['PKA', 'secret-long', 'shape fine'], ['secret-long', 'PKA', 'swapped?'], ['secret', 'PKLONGERTHANTHAT', 'swapped?'], ['a-longer-id', 'short', 'swapped?'], ['AKA', 'secret-long', 'a live key?'], ['CKA', 'secret-long', 'shape not known']];
  for (const [ALPACA_KEY_ID, ALPACA_SECRET_KEY, shape] of cases) {
    let asked = 0;
    const got = await lookAtSites({ ALPACA_KEY_ID, ALPACA_SECRET_KEY }, async () => { asked++; return { status: 403, text: '' }; });
    assert.doesNotMatch(got.say, /live|swapped/);
    if (shape.endsWith('?')) assert.deepEqual([got, asked], [{ say: 'the keys are not as expected, nothing was asked', isDone: false, kept: { shape } }, 0]);
    else assert.deepEqual([got.say, asked], [`${shape}; not allowed`, 1]);
  }
});

test('the file opens with the key alone and holds the sites and counts and nothing of a story; when nothing can be encrypted, nothing is asked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sites-')), at = f => path.join(dir, f), page = async () => ({ status: 200, text: PAGE });
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', at('key'), '-out', at('pem'), '-subj', '/CN=test', '-days', '2'], { stdio: 'ignore' });
    assert.deepEqual(await look(KEYS, page, at('pem'), at('cms')), { say: five('done'), isDone: true });
    assert.ok(!fs.readFileSync(at('cms')).toString('latin1').includes('.example'));
    const opened = execFileSync('openssl', ['cms', '-decrypt', '-binary', '-inform', 'DER', '-in', at('cms'), '-inkey', at('key')], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(opened), WINDOWS.map(({ about, start, end }) => ({ about, start, end, ...COUNTED })));
    assert.doesNotMatch(opened, /sentinel|SENT/);
    assert.deepEqual(await look(KEYS, () => assert.fail('asked'), at('none'), at('lost')), { say: 'could not be encrypted, so nothing was asked', isDone: false });
    assert.deepEqual(await look(KEYS, async () => ({ status: 401, text: 'sentinel' }), at('pem'), at('lost')), { say: 'shape fine; not known at Alpaca', isDone: false });
    assert.ok(!fs.existsSync(at('lost')));
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the log has the fixed words and nothing of the keys, the sites or the stories, and the run is red unless each is done', async () => {
  const file = new URL('../../feed-names.cms', import.meta.url);
  for (const [answer, said, code, calls] of [[says(200, PAGE), five('done'), 0, 5], [says(403), 'shape fine; not allowed', 1, 1], [says(421), five('a wrong question'), 1, 5], [res => res.destroy(), five('no answer'), 1, 5]]) {
    try {
      const [[out, exit], asked] = await beside(answer, async ({ here }) => {
        const stand = `import http from 'node:http'; import https from 'node:https'; https.request = (a, o, f) => http.request(a.replace('https://data.alpaca.markets', '${here}'), o, f);`;
        const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(stand)}`, new URL('../feed_names.mjs', import.meta.url).pathname], { env: { PATH: process.env.PATH, ...KEYS } });
        let all = '';
        for (const stream of [child.stdout, child.stderr]) stream.on('data', piece => { all += piece; });
        const [status] = await once(child, 'close');
        return [all, status];
      });
      assert.deepEqual([out, exit, asked.length, fs.existsSync(file)], [`${said}\n`, code, calls, code === 0]);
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
