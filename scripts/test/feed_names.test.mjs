// The one look at the names of Alpaca's feeds: one request, one fixed word in the public log, and the names only in the encrypted file.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ADDRESS, feedNames, look } from '../feed_names.mjs';

const KEYS = { ALPACA_KEY_ID: ' sentinel-a\n', ALPACA_SECRET_KEY: 'sentinel-b' };
const story = (source, k) => ({ id: k, headline: 'sentinel headline', summary: 'sentinel summary', author: 'sentinel author', url: 'https://sentinel.example', symbols: ['SENT'], source });
const page = () => Response.json({ news: ['feed one', 'feed two', 'feed one', '', undefined, 7].map(story), next_page_token: 'sentinel-next' });
const asking = answer => { const asked = []; return { asked, fetcher: async (url, o) => { asked.push([url, o]); return answer(); } }; };

test('one page is asked for once, and only the names and how many stories came from each are kept', async () => {
  const { asked, fetcher } = asking(page);
  assert.deepEqual(await feedNames(KEYS, fetcher), { say: 'done', kept: { stories: 6, feeds: [['(no name)', 3], ['feed one', 2], ['feed two', 1]] } });
  assert.equal(asked.length, 1); // there is a next page, and it is not asked for
  assert.equal(asked[0][0], ADDRESS);
  assert.deepEqual([asked[0][1].redirect, asked[0][1].method, asked[0][1].headers['apca-api-key-id']], ['manual', undefined, 'sentinel-a']);
  const { origin, pathname, searchParams } = new URL(ADDRESS);
  assert.deepEqual([origin, pathname, Object.fromEntries(searchParams)], ['https://data.alpaca.markets', '/v1beta1/news', { limit: '50', sort: 'desc', include_content: 'false' }]);
});

test('whatever goes wrong is one fixed word, after one request, and nothing is kept', async () => {
  const words = { 401: 'refused', 403: 'refused', 429: 'too many calls', 500: 'not a page of news', 302: 'not a page of news' };
  for (const [status, say] of Object.entries(words)) {
    const { asked, fetcher } = asking(() => new Response('sentinel words', { status: Number(status) }));
    assert.deepEqual([await feedNames(KEYS, fetcher), asked.length], [{ say }, 1], status);
  }
  for (const body of ['sentinel', '{}', 'null', '{"news":{"a":1}}']) assert.deepEqual(await feedNames(KEYS, async () => new Response(body)), { say: 'not a page of news' });
  const { asked, fetcher } = asking(() => { throw new Error('no route to sentinel'); });
  assert.deepEqual([await feedNames(KEYS, fetcher), asked.length], [{ say: 'no answer' }, 1]);
  for (const env of [{}, { ALPACA_KEY_ID: 'a' }, { ...KEYS, ALPACA_SECRET_KEY: ' ' }]) assert.deepEqual(await feedNames(env, () => assert.fail('asked without a key')), { say: 'refused' });
});

test('the file opens with the key alone and holds nothing of a story; without a certificate there is none, and it does not say done', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeds-')), at = f => path.join(dir, f);
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', at('key'), '-out', at('pem'), '-subj', '/CN=test', '-days', '2'], { stdio: 'ignore' });
    assert.equal(await look(KEYS, async () => page(), at('pem'), at('cms')), 'done');
    assert.ok(!fs.readFileSync(at('cms')).toString('latin1').includes('feed one'));
    const opened = execFileSync('openssl', ['cms', '-decrypt', '-binary', '-inform', 'DER', '-in', at('cms'), '-inkey', at('key')], { encoding: 'utf8' });
    assert.match(opened, /feed one/);
    assert.doesNotMatch(opened, /sentinel|SENT/);
    assert.equal(await look(KEYS, async () => page(), at('none'), at('lost')), 'could not be encrypted');
    assert.equal(await look(KEYS, async () => new Response('', { status: 401 }), at('pem'), at('lost')), 'refused');
    assert.ok(!fs.existsSync(at('lost')));
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the log has the one word and nothing of the key, the feeds or the stories, and the run is red unless it is done', () => {
  const file = new URL('../../feed-names.cms', import.meta.url);
  for (const [answer, said, code] of [["Response.json({news:[{source:'sentinel feed'}]})", 'done', 0], ["new Response('sentinel words',{status:403})", 'refused', 1], ["(()=>{throw new Error('no route to '+u)})()", 'no answer', 1]]) {
    const stand = `globalThis.fetch=async u=>${answer}`;
    try {
      const r = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(stand)}`, new URL('../feed_names.mjs', import.meta.url).pathname], { encoding: 'utf8', env: { PATH: process.env.PATH, ...KEYS } });
      assert.deepEqual([r.stdout, r.stderr, r.status, fs.existsSync(file)], [`${said}\n`, '', code, code === 0]);
    } finally { fs.rmSync(file, { force: true }); }
  }
});

test('the workflow: by hand only, from the default branch, once, with one step that has the keys', () => {
  const flow = fs.readFileSync(new URL('../../.github/workflows/feed-names.yml', import.meta.url), 'utf8').replace(/^ *#.*$/gm, '');
  assert.match(flow, /\non:\n {2}workflow_dispatch:\npermissions:\n {2}contents: read\n/);
  assert.match(flow, /\n {4}if: github\.ref_name == github\.event\.repository\.default_branch && github\.run_attempt == 1\n {4}environment: pentad\n/);
  assert.doesNotMatch(flow, /\b(?:make|pnpm|npm|npx|corepack|wrangler)\b/); // nothing is installed beside a key
  const keyed = flow.split(/\n {6}- /).filter(s => /secrets\./.test(s));
  assert.deepEqual(keyed.map(s => /^run: (.*)\n/.exec(s)?.[1]), ['node scripts/feed_names.mjs']);
  assert.deepEqual([...flow.matchAll(/secrets\.(\w+)/g)].map(m => m[1]), ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY']);
  assert.deepEqual([...flow.matchAll(/\n +path: (.*)/g)].map(m => m[1]), ['feed-names.cms']); // the encrypted file and no other
});
