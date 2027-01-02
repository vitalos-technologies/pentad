// The providers' keys on their way from GitHub to the Worker, with the deploy token (../cloudflare/copy_keys.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, copyKeys } from '../cloudflare/copy_keys.mjs';
import { COPIED, shapeOf } from '../cloudflare/provision.mjs';

const A = 'a'.repeat(64), OURS = `preview=${A} production=${A}`, ALL = Object.fromEntries(KEYS.map(n => [n, `value-of-${n}`]));
/** What went where, with which token, and what was printed. */
function go(env, refuse = null) {
  const put = [], printed = [], real = console.log;
  console.log = t => printed.push(String(t));
  let stopped = null;
  try { copyKeys({ CLOUDFLARE_API_TOKEN: 'deploy-token', ...env }, (target, keys, _, token) => { put.push([target, keys, token]); if (target === refuse) throw new Error(`refused for ${target}`); }); } catch (e) { stopped = e.message; } finally { console.log = real; }
  return { put, stopped, printed: printed.filter(l => !l.startsWith('::add-mask::')).join('\n') };
}

test('preview first and without the keys that can order or spend, then production with all six; names are printed and no value', () => {
  const { put, printed, stopped } = go({ OURS, ...ALL });
  assert.equal(stopped, null);
  assert.deepEqual(put.map(([t, k, token]) => [t, Object.keys(k), token]), [['preview', ['FINNHUB_API_KEY', 'FRED_API_KEY', 'COINGECKO_API_KEY', 'BLS_API_KEY'], 'deploy-token'], ['production', KEYS, 'deploy-token']]);
  assert.deepEqual(put[1][1], ALL);
  assert.match(printed, /^preview: copied FINNHUB.*\nproduction: copied ANTHROPIC/);
  assert.doesNotMatch(printed, /value-of/);
});
test('nothing of the sign-in, the notifications or an address is ever among them, whatever the environment holds', () => {
  const others = ['OWNER_EMAIL', 'SEC_CONTACT_EMAIL', 'ACCESS_AUD', 'ACCESS_TEAM_DOMAIN', 'ACCESS_HEALTH_AUD', 'ACCESS_HEALTH_CLIENT_ID', 'VAPID_PRIVATE_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_SUBJECT'];
  const { put } = go({ OURS, ...ALL, ...Object.fromEntries(others.map(n => [n, 'x'])) });
  assert.ok(put.every(([, keys]) => Object.keys(keys).every(k => KEYS.includes(k))));
  assert.deepEqual([...KEYS, 'OWNER_EMAIL', 'SEC_CONTACT_EMAIL'].sort(), [...COPIED].sort()); // a key that provision learns has to be decided here too
});
test('where the live version is not known as ours nothing goes anywhere, not even to the other one', () => {
  for (const known of [undefined, '', `preview=${A}`, `production=${A}`, `preview=${A} production=null`, 'preview= production=']) {
    const { put, stopped } = go({ OURS: known, ...ALL });
    assert.deepEqual(put, []);
    assert.match(stopped, /^nothing was copied: the live version of/);
  }
});
test('half of the Alpaca pair, or no key at all, copies nothing', () => {
  assert.match(go({ OURS, ...ALL, ALPACA_SECRET_KEY: ' ' }).stopped, /they belong together/);
  assert.deepEqual(go({ OURS, ...ALL, ALPACA_KEY_ID: '' }).put, []);
  assert.match(go({ OURS }).stopped, /holds none/);
});
test('a pair that looks swapped, or not like one for the paper account, copies nothing and says the same of both', () => {
  const id = ['PK', 'EXAMPLE'].join(''), secret = 'exampleOnly'.repeat(4), said = "nothing was copied: the Alpaca keys don't look like a pair for the paper account";
  for (const [ALPACA_KEY_ID, ALPACA_SECRET_KEY] of [[secret, id], [id.replace('PK', 'AK'), secret]]) {
    const { put, stopped, printed } = go({ OURS, ...ALL, ALPACA_KEY_ID, ALPACA_SECRET_KEY });
    assert.deepEqual([put, stopped, printed], [[], said, '']);
  }
  assert.equal(go({ OURS, ...ALL, ALPACA_KEY_ID: id, ALPACA_SECRET_KEY: secret }).put.length, 2);
});
test('a refusal on preview leaves production as it was', () => {
  const { put, stopped } = go({ OURS, ...ALL }, 'preview');
  assert.deepEqual(put.map(p => p[0]), ['preview']);
  assert.match(stopped, /refused for preview/);
});
test('blanks around a pasted key are left out, and a key that GitHub does not hold is named and left alone', () => {
  const { put, printed } = go({ OURS, FRED_API_KEY: ' key\n' });
  assert.deepEqual(put, [['preview', { FRED_API_KEY: 'key' }, 'deploy-token'], ['production', { FRED_API_KEY: 'key' }, 'deploy-token']]);
  assert.match(printed, /not in GitHub, so left as they are: ANTHROPIC_API_KEY, ALPACA_KEY_ID/);
});

test('what can be seen of two keys: swapped ones, a live one, and an id of no known kind', () => {
  const cases = [['PKA', 'secret-long', 'shape fine'], ['secret-long', 'PKA', 'swapped?'], ['secret', 'PKLONGERTHANTHAT', 'swapped?'], ['a-longer-id', 'short', 'swapped?'], ['AKA', 'secret-long', 'a live key?'], ['CKA', 'secret-long', 'shape not known']];
  for (const [id, secret, shape] of cases) assert.equal(shapeOf(id, secret), shape, id);
});
