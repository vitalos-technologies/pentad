import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import test from 'node:test';
import { checkKey } from '../check_key.mjs';

const KEYS = { ALPACA_KEY_ID: 'sentinel-a', ALPACA_SECRET_KEY: 'sentinel-b', ANTHROPIC_API_KEY: 'sentinel-c', FRED_API_KEY: 'sentinel-d' };
const asked = [], says = status => async (url, o) => { asked.push([new URL(url).host, o]); if (status === null) throw new Error(`no route to ${url}`); return new Response(status === 204 ? null : 'sentinel words of the provider', { status }); };
const ask = (PROVIDER, status, env = KEYS) => checkKey({ ...env, PROVIDER }, says(status));

test('200 works, a refusal is refused, and anything else says nothing about the key', async () => {
  for (const p of ['alpaca', 'anthropic', 'fred']) {
    for (const [status, said] of [[200, 'works'], [401, 'refused'], [403, 'refused'], [429, 'no answer'], [500, 'no answer'], [302, 'no answer'], [404, 'no answer'], [null, 'no answer']]) assert.equal(await ask(p, status), said, `${p} ${status}`);
  }
  assert.deepEqual([await ask('fred', 400), await ask('anthropic', 400), await ask('alpaca', 400)], ['refused', 'no answer', 'no answer']);
  assert.ok(asked.every(([, o]) => o.redirect === 'manual'));
});

test('one provider is asked and no other, and nobody without a choice or without its key', async () => {
  asked.length = 0;
  await ask('fred', 200);
  assert.deepEqual(asked.map(([host]) => host), ['api.stlouisfed.org']);
  for (const p of ['choose one', '', undefined, 'finnhub', 'constructor', 'ALPACA']) assert.equal(await ask(p, 200), 'choose a provider');
  assert.equal(await ask('alpaca', 200, { ALPACA_KEY_ID: 'only one of the two' }), 'refused');
  assert.equal(asked.length, 1);
});

test('blanks around a key are left out, as provision leaves them out, and a key of nothing else is none', async () => {
  const seen = [], look = async (url, o) => { seen.push(new URL(url).searchParams.get('api_key') ?? o.headers['x-api-key']); return new Response('', { status: 200 }); };
  for (const [PROVIDER, name] of [['fred', 'FRED_API_KEY'], ['anthropic', 'ANTHROPIC_API_KEY']]) assert.equal(await checkKey({ PROVIDER, [name]: ' sentinel\n' }, look), 'works');
  assert.deepEqual(seen, ['sentinel', 'sentinel']);
  await checkKey({ PROVIDER: 'fred', FRED_API_KEY: ' sen tinel ' }, look); // a blank inside stays: the provider has to say that this is no key
  assert.equal(seen.pop(), 'sen tinel');
  assert.equal(await checkKey({ PROVIDER: 'fred', FRED_API_KEY: ' \n' }, look), 'refused');
  assert.equal(seen.length, 2);
});

test('Alpaca is asked for the paper account\'s clock with GET, and for nothing that could change or show an account', async () => {
  asked.length = 0; const urls = [];
  await checkKey({ ...KEYS, PROVIDER: 'alpaca' }, async (url, o) => { urls.push([url, o.method ?? 'GET', o.body]); return new Response('', { status: 200 }); });
  assert.deepEqual(urls, [['https://paper-api.alpaca.markets/v2/clock', 'GET', undefined]]);
});

test('the log has the one word and nothing of the key or the provider, and is red unless it works', () => {
  for (const [status, said, code] of [[200, 'works', 0], [401, 'refused', 1], [null, 'no answer', 1]]) {
    const stand = `globalThis.fetch=async u=>{if(${status}===null)throw new Error('no route to '+u);return new Response('sentinel words',{status:${status}})}`;
    const r = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(stand)}`, new URL('../check_key.mjs', import.meta.url).pathname], { encoding: 'utf8', env: { ...KEYS, PROVIDER: 'fred' } });
    assert.deepEqual([r.stdout, r.stderr, r.status], [`${said}\n`, '', code]);
  }
});

test('the workflow: by hand only, from the default branch, nothing chosen beforehand, and one key at a time', () => {
  const flow = fs.readFileSync(new URL('../../.github/workflows/check-key.yml', import.meta.url), 'utf8');
  assert.deepEqual([/^on:\n {2}workflow_dispatch:\n/m.test(flow), /schedule|pull_request|push:/.test(flow)], [true, false]);
  assert.match(flow, /if: github\.ref_name == github\.event\.repository\.default_branch/);
  // Alpaca came on the Owner's word for this one question (30 Dec 2026).
  assert.match(flow, /options: \[choose one, alpaca, anthropic, fred\]/);
  assert.doesNotMatch(flow, /default: /);
  // As with the step that asks the models: nothing is installed beside a key, one step has them, and the job as a whole does not.
  assert.doesNotMatch(flow.replace(/^ *#.*$/gm, ''), /\b(?:make|pnpm|npm|npx|corepack)\b/);
  assert.doesNotMatch(flow.slice(0, flow.indexOf('steps:')), /secrets\./);
  assert.equal(flow.split(/\n {6}- /).slice(1).filter(s => /secrets\./.test(s)).length, 1);
  const secrets = [...flow.matchAll(/^ +(\w+): (\$\{\{.*secrets\..*)$/gm)];
  assert.deepEqual(secrets.map(m => m[1]), ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'ANTHROPIC_API_KEY', 'FRED_API_KEY']);
  for (const [, name, value] of secrets) assert.match(value, new RegExp(`^\\$\\{\\{ inputs\\.provider == '${name.split('_')[0].toLowerCase()}' && secrets\\.${name} \\|\\| '' \\}\\}$`));
});
