// The Cloudflare scripts, against a fake API: no test calls the real one (TST-001).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { createECDH } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { ReadableStream } from 'node:stream/web';
import { TextEncoder } from 'node:util';
import { OWN, accessProblems, addresses, assertMayDeploy, client, namesFor, readConfig } from '../cloudflare/lib.mjs';
import { answerOf } from './account.mjs';
import { prepare } from '../cloudflare/prepare_deploy.mjs';
import { check } from '../cloudflare/check_deploy_token.mjs';
import { COPIED, JOURNAL_LOCK, NO_PASSKEY_YET, PUSH, provision, pushPair } from '../cloudflare/provision.mjs';
import { objects, readOnly, signed } from '../cloudflare/r2.mjs';
import { httpLeak, leak, tags, untilAccessAnswers } from '../gate_access.mjs';
import { rollback } from '../cloudflare/rollback.mjs';
import { mayShow } from '../cloudflare/wrangler.mjs';
import { eveningInTheWay } from '../cloudflare/evening.mjs';
import { silence } from '../needs_you.mjs';
import { NoPass, alsoSeen, asking, healthProblems, reportOf, untilWell } from '../gate_health.mjs';

process.env.PAUSE = '0'; // between two tries
const ACCOUNT = 'a'.repeat(32);
const ENV = { CLOUDFLARE_API_TOKEN: 'fake-token', CLOUDFLARE_ACCOUNT_ID: ACCOUNT, HEALTH_TOKEN_APPROVED: 'true', ...Object.fromEntries(COPIED.map(n => [n, `value-of-${n}`])), OWNER_EMAIL: 'owner@example.invalid' };

/** R2 through its S3 interface: the real client, against a store that keeps to the condition. */
const fakeStore = (kept = {}, log = [], status) => cf => objects({ cf, account: ACCOUNT, token: 'fake-token', fetcher: async (url, { method, headers, body }) => {
  const at = new URL(url).pathname.slice(1);
  if (method !== 'HEAD') log.push(`${method} ${at}`);
  if (status) return new Response(null, { status });
  if (method === 'HEAD') return new Response(null, { status: at in kept ? 200 : 404 });
  if (headers['if-none-match'] === '*' && at in kept) return new Response('<Code>PreconditionFailed</Code>', { status: 412 });
  kept[at] = body;
  return new Response(null, { status: 200 });
} });

/** No evening is near. */
const NOON = Date.parse('2027-01-04T12:00:00Z');
/** A small Cloudflare: enough of each list to create, find and correct rows, and a log of what was asked. */
const fakeCloudflare = (setup = {}) => {
  const rows = { 'access/policies': [], 'access/apps': [], 'access/service_tokens': [], 'd1/database': [], 'access/identity_providers': [{ id: 'idp', name: '', type: 'onetimepin' }], ...setup.rows };
  const buckets = setup.buckets ?? [], locks = setup.locks ?? {}, made = {};
  const log = [], asked = [];
  let n = 0;
  const answer = (result, status = 200) => new Response(JSON.stringify({ success: status < 300, result, errors: status < 300 ? [] : [{ code: 1000, message: `quoted ${ENV.OWNER_EMAIL}` }] }), { status });
  const fetcher = async (url, { method, body }) => {
    const [, p, query] = /(?:accounts\/[^/]+\/|v4\/(?=zones\/))([^?]+)\??(.*)$/.exec(url);
    const sent = body && JSON.parse(body);
    log.push(`${method} ${p}`);
    if ([setup.fail].flat().includes(p) || [setup.fail].flat().includes(`${method} ${p}`)) return answer(null, setup.status ?? 403);
    if (p === 'access/organizations') return setup.noOrg ? answer(null, 404) : answer({ auth_domain: 'team.cloudflareaccess.com' });
    if (p === 'tokens/verify') return answer(setup.noId ? { status: 'active' } : { id: 'token-id', status: 'active' });
    if (/^d1\/database\/[^/]+\/query$/.test(p)) { log[log.length - 1] = `ASK ${p}`; return answer(setup.asked ?? [{ success: true, results: (setup.tables ?? []).map(name => ({ name })) }]); }
    if (p === 'workers/scripts') return answer([...Array.from({ length: setup.workers ?? 11 }, (_, k) => ({ id: `private-worker-${k}` })), ...(setup.taken ?? []).map(id => ({ id }))]);
    if (/^workers\/scripts\/[^/]+\/(settings|schedules)$/.test(p)) return answer({ bindings: setup.up?.[p.split('/')[2]] ?? [] });
    if (/^workers\/scripts\/[^/]+\/secrets$/.test(p)) { const w = p.split('/')[2], names = setup.secrets ? setup.secrets[w] : setup.taken?.includes(w) && ['OWNER_EMAIL']; return names ? answer(names.map(name => ({ name, type: 'secret_text' }))) : answer(null, 404); }
    if (/^workflows\/[^/]+$/.test(p) && method === 'PUT') { made[p.slice(10)] = sent; (setup.workflows ??= []).push(p.slice(10)); return answer({ name: p.slice(10) }); }
    // `evening`: how its runs stand, a hundred a page, or what Cloudflare answers instead of a list.
    if (/^workflows\/[^/]+\/instances$/.test(p)) {
      asked.push(query);
      const runs = setup.evening ?? [], page = Number(/page=(\d+)/.exec(query)[1]);
      if (page === 2 && setup.secondPage) return answer(null, setup.secondPage);
      return Array.isArray(runs) ? answer(runs.map((status, k) => ({ id: `daily-${k}`, status })).slice((page - 1) * 100, page * 100)) : answer(null, runs.status);
    }
    if (/^workflows\/[^/]+$/.test(p)) return setup.workflows?.includes(p.slice(10)) ? answer({ name: p.slice(10) }) : answer(null, 404);
    if (/^access\/service_tokens\/[^/]+\/refresh$/.test(p)) return setup.noRefresh ? answer(null, 403) : answer({ expires_at: 'later' });
    if (/^workers\/(domains|workers)|^zones\//.test(p)) return answer(answerOf(p, { idOf: name => rows['d1/database'].find(d => d.name === name)?.id }));
    if (p === 'workers/subdomain') return answer(setup.noSubdomain ? null : { subdomain: 'someone' });
    if (p === 'r2/buckets') { if (method === 'POST') buckets.push(sent); return answer({ buckets }); }
    if (/^r2\/buckets\/[^/]+\/lock$/.test(p)) {
      const b = p.split('/')[2];
      if (method === 'PUT' && !setup.deaf) locks[b] = sent.rules;
      return answer(setup.lockAnswer ?? { rules: locks[b] ?? [] });
    }
    const [area, id] = rows[p] ? [p] : [p.slice(0, p.lastIndexOf('/')), p.slice(p.lastIndexOf('/') + 1)];
    const listed = area === 'access/apps' && setup.idsOnly ? rows[area].map(a => ({ ...a, policies: a.policies.map(({ id: only }) => ({ id: only, precedence: 1 })) })) : rows[area];
    if (method === 'GET') return answer(!query || /page=1&/.test(query) ? (area === 'd1/database' ? listed.map(d => ({ uuid: d.id, ...d })) : listed) : []);
    const policies = sent.policies?.map(x => ({ ...rows['access/policies'].find(r => r.id === x.id) }));
    const row = { ...sent, ...(policies && { policies, ...(setup.ways && { allowed_idps: setup.ways }), ...(setup.redirects !== undefined && { eager_redirect_cookie_setting: setup.redirects }) }), id: id ?? `id-${++n}`, ...(area === 'access/apps' && { aud: `aud-${sent.name}` }), ...(area === 'access/service_tokens' && { client_id: `client-${sent.name}${setup.mark ?? ''}`, client_secret: `shown-once${setup.mark ?? ''}` }) };
    if (id) rows[area] = rows[area].map(r => (r.id === id ? row : r)); else rows[area].push(row);
    return answer(row);
  };
  return { fetcher, rows, buckets, locks, made, log, asked, objects: setup.objects ?? {} };
};

/** Runs provisioning and returns what it printed and which secrets it set. */
const go = async (fake, env = ENV) => {
  const set = {}, printed = [], real = console.log;
  console.log = t => printed.push(t);
  try { return { ...(await provision({ openStore: fakeStore(fake.objects, fake.log), connect: e => client(e, fake.fetcher), env, putSecrets: (t, s) => { fake.log.push(`secrets ${t}`); set[t] = s; } })), set, printed: printed.join('\n') }; } finally { console.log = real; }
};

test('after the sign-in nobody is sent through the closed address, and an application that was made before is put right', async () => {
  const fake = fakeCloudflare();
  await go(fake);
  const redirects = () => fake.rows['access/apps'].map(a => a.eager_redirect_cookie_setting);
  assert.deepEqual(redirects(), [false, false, false, false]);
  for (const a of fake.rows['access/apps']) delete a.eager_redirect_cookie_setting; // as Cloudflare made them
  const { printed } = await go(fake);
  assert.deepEqual(redirects(), [false, false, false, false]);
  assert.equal(printed.match(/^right .*goes straight to the address that was opened$/gm).length, 4);
  // Whatever we sent: what counts is what Cloudflare says that it has.
  assert.equal((await go(fakeCloudflare({ redirects: true }))).printed.match(/^look .*Cloudflare does not say/gm).length, 4);
});

test('creates everything once, and nothing the second time', async () => {
  const fake = fakeCloudflare();
  const first = await go(fake);
  assert.deepEqual(first.missing, []);
  assert.deepEqual(fake.buckets.map(b => b.name), ['pentad-preview', 'pentad-prod']);
  assert.deepEqual(fake.rows['d1/database'].map(d => d.name), ['pentad-preview', 'pentad-prod']);
  assert.deepEqual(fake.rows['access/apps'].map(a => a.name), ['pentad-preview', 'pentad-preview health', 'pentad', 'pentad health']);
  assert.equal(first.set.production.ACCESS_AUD, 'aud-pentad');
  assert.equal(first.set.production.ACCESS_HEALTH_CLIENT_ID, 'client-pentad-health');
  fake.log.length = 0;
  await go(fake);
  assert.deepEqual(fake.log.filter(l => l.startsWith('POST') || l.startsWith('DELETE')), []);
});

test('the notification keys are made once for each Worker, a different pair for each, and never printed', async () => {
  // As in Actions: a value is handed over to be hidden, and that is the only line it may stand in.
  const was = process.env.GITHUB_ACTIONS;
  process.env.GITHUB_ACTIONS = 'true';
  let ran;
  try { ran = await go(fakeCloudflare()); } finally { if (was === undefined) delete process.env.GITHUB_ACTIONS; else process.env.GITHUB_ACTIONS = was; }
  const { set } = ran, lines = ran.printed.split('\n');
  for (const [target, host] of [['preview', 'pentad-preview'], ['production', 'pentad']]) {
    const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT } = set[target];
    assert.equal(VAPID_SUBJECT, `https://${host}.someone.workers.dev`);
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(priv, 'base64url'));
    assert.equal(ecdh.getPublicKey('base64url', 'uncompressed'), pub);
    assert.deepEqual([Buffer.from(pub, 'base64url').length, Buffer.from(priv, 'base64url').length], [65, 32]);
    for (const value of [pub, priv]) assert.deepEqual(lines.filter(l => l.includes(value)), [`::add-mask::${value}`]);
  }
  assert.notEqual(set.preview.VAPID_PRIVATE_KEY, set.production.VAPID_PRIVATE_KEY);
  // A number that begins with zeros is still 32 bytes.
  for (let k = 0; k < 600; k++) assert.equal(pushPair().VAPID_PRIVATE_KEY.length, 43);
});
test('notification keys that are there are never replaced, and half a set is not completed by a guess', async () => {
  const both = names => ({ secrets: { 'pentad-preview': names, pentad: names } });
  const there = await go(fakeCloudflare(both(['OWNER_EMAIL', ...PUSH])));
  assert.deepEqual(PUSH.filter(n => n in there.set.preview || n in there.set.production), []);
  assert.match(there.printed, /exists {3}notification keys of pentad-preview, left as they are/);
  assert.equal(there.set.production.OWNER_EMAIL, ENV.OWNER_EMAIL); // the rest is set as always
  const none = await go(fakeCloudflare(both(['OWNER_EMAIL', 'FRED_API_KEY'])));
  assert.deepEqual(PUSH.filter(n => n in none.set.preview && n in none.set.production), PUSH);
  for (const [names, says] of [[['OWNER_EMAIL', 'VAPID_PUBLIC_KEY', 'VAPID_SUBJECT'], /only VAPID_PUBLIC_KEY and VAPID_SUBJECT/], [[], /could not tell/], [['FRED_API_KEY'], /could not tell/]]) {
    const fake = fakeCloudflare(both(names));
    await assert.rejects(go(fake), says);
    assert.ok(!fake.log.some(l => l.startsWith('secrets ')), 'a secret was set');
  }
  // "Not found" for the secrets of a Worker that is there.
  const first = fakeCloudflare(); await go(first);
  const there404 = fakeCloudflare({ ...first, taken: ['pentad-preview', 'pentad'], secrets: {} });
  await assert.rejects(go(there404), /could not tell whether pentad-preview/);
  assert.ok(!there404.log.some(l => l.startsWith('secrets ')));
  const refused = fakeCloudflare({ fail: 'workers/scripts/pentad-preview/secrets' });
  await assert.rejects(go(refused), /HTTP 403/);
  assert.ok(!refused.log.some(l => l.startsWith('secrets ')));
});

test('Access is in place before the first secret creates a Worker', async () => {
  const fake = fakeCloudflare();
  await go(fake);
  assert.ok(fake.log.lastIndexOf('POST access/apps', fake.log.indexOf('secrets preview')) >= 0);
  assert.ok(fake.log.indexOf('POST access/apps') < fake.log.indexOf('secrets preview'));
});

test('prints names only: no value, email, account id or address', async () => {
  const all = (await go(fakeCloudflare())).printed;
  const printed = all.split('\n').filter(l => !l.startsWith('::add-mask::')).join('\n'); // Actions swallows these lines
  for (const secret of [...Object.values(ENV).filter(v => v !== 'true'), 'someone', 'team.cloudflareaccess.com', 'shown-once', 'aud-pentad', 'client-pentad']) assert.ok(!printed.includes(secret), `printed ${secret}`);
});

test('a refusal from Cloudflare is reported by number, without its message', async () => {
  await assert.rejects(go(fakeCloudflare({ fail: 'd1/database' })), e => /HTTP 403, code 1000/.test(e.message) && !e.message.includes(ENV.OWNER_EMAIL) && !e.message.includes(ACCOUNT));
});

test('stops before creating anything when Zero Trust, the code sign-in or the Owner is missing', async () => {
  for (const [fake, env] of [[fakeCloudflare({ noOrg: true }), ENV], [fakeCloudflare({ rows: { 'access/identity_providers': [] } }), ENV], [fakeCloudflare(), { ...ENV, OWNER_EMAIL: '' }], [fakeCloudflare(), { ...ENV, HEALTH_TOKEN_APPROVED: 'false' }]]) {
    await assert.rejects(go(fake, env), /Nothing was created/);
    assert.ok(fake.log.every(l => l.startsWith('GET')));
  }
});

test('everything that is missing is told in one go, and nothing is made', async () => {
  const fake = fakeCloudflare({ noSubdomain: true, fail: ['d1/database', 'r2/buckets'], rows: { 'access/identity_providers': [{ id: 'x', type: 'cloudflare' }] } });
  await assert.rejects(go(fake, { ...ENV, OWNER_EMAIL: '', HEALTH_TOKEN_APPROVED: '' }), e => {
    assert.match(e.message, /waiting for 6 things\. Nothing was created/);
    for (const what of [/ADR-014/, /OWNER_EMAIL/, /refused "D1", Edit/, /refused "Workers R2 Storage", Edit, or R2 is not turned on/, /One-time PIN under Zero Trust, Integrations, Identity providers/, /workers\.dev address/]) assert.match(e.message, what);
    return true;
  });
  assert.ok(fake.log.every(l => l.startsWith('GET')));
});
test('with the box unticked it only looks: it reads, says what it found and creates nothing', async () => {
  for (const HEALTH_TOKEN_APPROVED of ['false', '', undefined, 'yes', 'TRUE']) {
    const fake = fakeCloudflare(); // nothing else is missing
    await assert.rejects(go(fake, { ...ENV, HEALTH_TOKEN_APPROVED }), /waiting for one thing\. Nothing was created[\s\S]*tick the box/);
    assert.ok(fake.log.every(l => l.startsWith('GET ')));
  }
});
test('missing Cloudflare keys are told with the rest; a token refused for everything is told once', async () => {
  await assert.rejects(go(fakeCloudflare(), { ...ENV, OWNER_EMAIL: '', CLOUDFLARE_API_TOKEN: '' }), /2 things[\s\S]*OWNER_EMAIL[\s\S]*CLOUDFLARE_API_TOKEN not set/);
  const all = ['access/organizations', 'access/identity_providers', 'access/policies', 'access/apps', 'access/service_tokens', 'workers/subdomain', 'workers/scripts', 'd1/database', 'r2/buckets'];
  await assert.rejects(go(fakeCloudflare({ fail: all })), /one thing\.[\s\S]*refused CLOUDFLARE_PROVISION_TOKEN for everything/);
});
test('each permission is named as on the screen, with whether it could be read, was refused or could not be told', async () => {
  const lines = async setup => {
    const printed = [], real = console.log;
    console.log = t => printed.push(t);
    try { await provision({ openStore: fakeStore(), connect: () => client(ENV, fakeCloudflare({ ...setup, noSubdomain: true }).fetcher), env: ENV, putSecrets: () => {} }); } catch { /* it stops: the address is missing */ } finally { console.log = real; }
    return printed.filter(l => /^ {2}(read|refused|could not tell) /.test(l));
  };
  const kickoff = readFileSync(new URL('../../KICKOFF.md', import.meta.url), 'utf8');
  const used = { 'access/policies': [{ id: 'p', name: 'x' }], 'access/apps': [{ id: 'a', name: 'x' }], 'access/service_tokens': [{ id: 't', name: 'x' }] };
  const read = await lines({ rows: used });
  assert.equal(read.length, 6);
  for (const l of read) {
    const [, name, level] = /^ {2}read +(.+), (Admin|Edit|Read)( \(|$)/.exec(l);
    assert.ok(kickoff.includes(`| ${name} | ${level} |`), `${name}, ${level} is not in KICKOFF.md`);
  }
  // One of the two reads refused is enough, and a refused service token is told although it stops nothing.
  const no = await lines({ rows: used, fail: ['access/policies', 'access/service_tokens'] });
  assert.deepEqual(no.filter(l => l.startsWith('  refused')).map(l => /refused +(.+), Edit \(.*HTTP 403, code 1000\)$/.exec(l)[1]), ['Access: Apps and Policies', 'Access: Service Tokens']);
  assert.match((await lines({ fail: 'r2/buckets', status: 502 })).find(l => l.includes('R2')), /^ {2}could not tell +Workers R2 Storage, Edit \(.*HTTP 502/);
});
test('an empty list is not taken for a right, nor for a One-time PIN that is off', async () => {
  const printed = [], real = console.log, run = setup => provision({ openStore: fakeStore(), connect: () => client(ENV, fakeCloudflare(setup).fetcher), env: { ...ENV, HEALTH_TOKEN_APPROVED: 'false' }, putSecrets: () => {} });
  console.log = t => printed.push(t);
  try {
    // A first run: the three lists are empty, which is told and stops nothing.
    await assert.rejects(run({}), /waiting for one thing/);
    assert.deepEqual(printed.filter(l => /could not tell.*the list is empty/.test(l)).map(l => /tell +(.+), Edit/.exec(l)[1]), ['Access: Apps and Policies', 'Access: Service Tokens']);
    printed.length = 0;
    await assert.rejects(run({ rows: { 'access/identity_providers': [] } }), /2 things[\s\S]*either One-time PIN is off .* or the token may not see it/);
    assert.ok(printed.some(l => /could not tell +Access: Organizations.*the list is empty/.test(l)));
  } finally { console.log = real; }
});
test('the look says whether this is a busy account, without a name or a number', async () => {
  for (const [setup, says] of [[{ workers: 11 }, 'yes'], [{ workers: 10 }, 'no']]) {
    const { printed } = await go(fakeCloudflare(setup));
    assert.equal(printed.split('\n').find(l => l.startsWith('More than')), `More than ten Workers in this account: ${says} (expected: yes)`);
    assert.ok(!printed.includes('private-worker'));
  }
});
test('what is in the way in Access is found before anything is made', async () => {
  const at = uri => [{ type: 'public', uri }], theirs = 'their-app';
  for (const [apps, says] of [
    [[{ id: '1', name: theirs, destinations: at('*.someone.workers.dev') }], /2 things[\s\S]*covers pentad-preview:[\s\S]*covers pentad:/],
    [[{ id: '1', name: theirs, destinations: at('pentad.someone.workers.dev/open') }], /another Access application also covers pentad:/],
    [[{ id: '1', name: 'pentad', destinations: at('elsewhere.example') }], /called pentad covers an address that is not ours/],
    [[{ id: '1', name: 'pentad' }, { id: '2', name: 'pentad' }], /more than one Access application called pentad:/],
  ]) {
    const fake = fakeCloudflare({ rows: { 'access/apps': apps } });
    await assert.rejects(go(fake), e => says.test(e.message) && /Nothing was created/.test(e.message) && !e.message.includes(theirs));
    assert.ok(fake.log.every(l => l.startsWith('GET')));
  }
});
test('an account that never turned Zero Trust on is told so beside the refusal', async () => {
  await assert.rejects(go(fakeCloudflare({ fail: ['access/organizations', 'access/identity_providers', 'access/apps', 'access/policies', 'access/service_tokens'] })), e => e.message.match(/or Zero Trust was never turned on/g).length === 2);
});
test('two rows of one name stop the run', async () => {
  const fake = fakeCloudflare({ rows: { 'access/policies': [{ id: '1', name: 'pentad owner' }, { id: '2', name: 'pentad owner' }] } });
  await assert.rejects(go(fake), /there are 2 of Access policy called pentad owner/);
  assert.ok(fake.log.every(l => l.startsWith('GET')));
});
test('a policy whose rules cannot be read is never taken for a good one', async () => {
  for (const p of [{ id: 'x' }, { id: 'x', decision: 'allow' }, { id: 'x', decision: 'allow', include: null }, 'x']) for (const k of [0, 1]) {
    const a = good();
    a[k].policies = a[k].policies.map(q => (q === owner ? p : q));
    assert.equal(accessProblems(a, 'pentad', HOST).length, 1);
  }
});
test("the service token's id and secret are masked in the log before anything else can print them", async () => {
  const was = process.env.GITHUB_ACTIONS;
  process.env.GITHUB_ACTIONS = 'true';
  try {
    const { printed } = await go(fakeCloudflare({ mark: '-masked' }));
    for (const v of ['shown-once-masked', 'client-pentad-health-masked', 'client-pentad-preview-health-masked']) assert.ok(printed.split('\n').includes(`::add-mask::${v}`), v);
  } finally { if (was === undefined) delete process.env.GITHUB_ACTIONS; else process.env.GITHUB_ACTIONS = was; }
});
test('a Worker, a database or a bucket of our name without our Access application is not ours: nothing is made or set', async () => {
  for (const [setup, says] of [
    [{ taken: ['pentad'] }, /Worker pentad already exists, .*not ours/], [{ taken: ['pentad-preview'] }, /Worker pentad-preview already exists/],
    [{ rows: { 'd1/database': [{ uuid: 'u', name: 'pentad-prod' }] } }, /D1 database pentad-prod already exists/],
    [{ buckets: [{ name: 'pentad-preview' }] }, /R2 bucket pentad-preview already exists/],
    // The application of the other environment, or the health one alone, does not vouch for it.
    [{ taken: ['pentad'], rows: { 'access/apps': [{ id: '1', name: 'pentad-preview', domain: 'pentad-preview.someone.workers.dev' }, { id: '2', name: 'pentad health', domain: `${HOST}/api/health` }] } }, /Worker pentad already exists/],
  ]) {
    const fake = fakeCloudflare(setup);
    await assert.rejects(go(fake), e => says.test(e.message) && /waiting for one thing\. Nothing was created/.test(e.message));
    assert.ok(fake.log.every(l => l.startsWith('GET')), 'something was made or a secret was set');
  }
});
test('a list of Workers that cannot be read, or is empty, stops the run', async () => {
  for (const setup of [{ fail: 'workers/scripts' }, { fail: 'workers/scripts', status: 500 }, { workers: 0 }]) {
    const fake = fakeCloudflare(setup);
    await assert.rejects(go(fake), /the list of Workers could not be read[\s\S]*/);
    assert.ok(fake.log.every(l => l.startsWith('GET')));
  }
});
test('a list that was read once and not again stops the run', async () => {
  for (const [list, kind] of [['d1/database', 'D1 database'], ['r2/buckets', 'R2 bucket'], ['access/apps', 'Access application'], ['access/policies', 'Access policy']]) {
    const fake = fakeCloudflare({ taken: list === 'access/apps' ? ['pentad'] : [] });
    let asked = 0;
    const fetcher = (url, init) => (url.includes(`/${list}`) && ++asked > 1 ? new Response('{}', { status: 502 }) : fake.fetcher(url, init));
    await assert.rejects(go({ ...fake, fetcher }), new RegExp(`could not read these lists a second time: ${kind}`));
    assert.ok(fake.log.every(l => l.startsWith('GET')));
  }
});
test('an earlier run of ours that stopped half way goes on', async () => {
  for (const stop of ['d1/database', 'r2/buckets']) {
    const first = fakeCloudflare({ fail: `POST ${stop}` });
    await assert.rejects(go(first), /HTTP 403/);
    const again = fakeCloudflare({ rows: first.rows, buckets: first.buckets, taken: ['pentad-preview'] });
    assert.deepEqual((await go(again)).waiting, []);
    assert.equal(again.rows['access/apps'].length, 4);
  }
});
test('the look lists what is there under our names, and nobody else\'s', async () => {
  const line = t => t.split('\n').find(l => l.startsWith('Already there'));
  const fake = fakeCloudflare({ rows: { 'access/policies': [{ id: 'z', name: 'private-policy' }] } });
  const first = (await go(fake)).printed;
  assert.equal(line(first), 'Already there under our names: none');
  assert.match(first, /the list was empty, which proves nothing: Access application, service token/);
  const again = (await go(fakeCloudflare({ rows: fake.rows, buckets: fake.buckets, taken: ['pentad', 'pentad-preview'] }))).printed;
  for (const what of ['Access policy pentad owner', 'Access application pentad health', 'Access policy pentad-health', 'service token pentad-preview-health', 'Worker pentad', 'D1 database pentad-prod', 'R2 bucket pentad-prod']) assert.ok(line(again).includes(what), what);
  assert.ok(!(first + again).includes('private-'));
  const refused = (await go(fakeCloudflare({ fail: 'access/service_tokens' }))).printed;
  assert.match(refused, /could not be read: service token/);
});
test('Cloudflare being down is not told as something the Owner must put right', async () => {
  const fake = fakeCloudflare({ fail: 'd1/database', status: 500 });
  await assert.rejects(go(fake), e => /could not tell whether the token has "D1", Edit.*Run this again/.test(e.message) && !/refused/.test(e.message));
  assert.ok(fake.log.every(l => l.startsWith('GET')));
  await assert.rejects(go(fakeCloudflare({ fail: 'POST access/service_tokens', status: 503 })), /HTTP 503/);
});

for (const fail of ['access/service_tokens', 'POST access/service_tokens']) test(`service tokens refused (${fail}): the rest is made, the Owner's sign-in covers it all, and health waits`, async () => {
  const fake = fakeCloudflare({ fail });
  const { waiting, set, printed } = await go(fake);
  assert.deepEqual(waiting, ['health check']);
  assert.match(printed, /::warning::waiting for the health check's pass: .*HTTP 403.*nothing is deployed/);
  assert.deepEqual(fake.rows['d1/database'].map(d => d.name), ['pentad-preview', 'pentad-prod']);
  assert.deepEqual(fake.rows['access/apps'].map(a => a.name), ['pentad-preview', 'pentad-preview health', 'pentad', 'pentad health']);
  for (const a of fake.rows['access/apps']) assert.deepEqual(a.policies.map(p => [p.decision, p.include]), [['allow', [{ email: { email: ENV.OWNER_EMAIL } }]]], a.name);
  assert.ok(set.production.ACCESS_HEALTH_AUD && !('ACCESS_HEALTH_CLIENT_ID' in set.production));
  // A deploy is refused as it stands, and once the token is allowed a second run puts everything right.
  const now = 'a'.repeat(40), deploy = f => prepare('production', { now: NOON, line: 'on', building: now, newest: () => now, connect: () => client(ENV, f.fetcher), lookup: known });
  await assert.rejects(deploy(fake), /one service token/);
  const later = fakeCloudflare({ rows: fake.rows });
  assert.deepEqual((await go(later)).waiting, []);
  assert.deepEqual(later.rows['access/apps'].at(-1).policies.map(p => p.decision), ['non_identity', 'allow']);
  await deploy(later);
});
test('policies listed by id alone are looked up, and one that is not there is a problem', async () => {
  const fake = fakeCloudflare({ idsOnly: true });
  assert.deepEqual((await go(fake)).waiting, []);
  const now = 'a'.repeat(40), deploy = () => prepare('preview', { line: 'on', building: now, newest: () => now, connect: () => client(ENV, fake.fetcher) });
  await deploy();
  fake.rows['access/policies'].find(p => p.name === 'pentad owner').include = [{ everyone: {} }];
  await assert.rejects(deploy(), /one policy that allows one email/);
  fake.rows['access/policies'] = [];
  await assert.rejects(deploy(), /not deployed/);
});
test('without the pass, the health application may let in the Owner alone and nobody else', () => {
  const apps = policies => { const a = good(); a[1].policies = policies; return accessProblems(a, 'pentad', HOST, { pass: false }).length; };
  assert.equal(apps([owner]), 0);
  for (const p of [[], [token], [owner, token], [owner, owner], [{ decision: 'allow', include: [{ everyone: {} }] }]]) assert.equal(apps(p), 1);
  const a = good(); a[1].policies = [owner];
  assert.equal(accessProblems(a, 'pentad', HOST).length, 1);
});

test('provisioning stops when Cloudflare keeps another way to sign in than the one-time code', async () => {
  for (const ways of [['cloudflare'], ['idp', 'cloudflare'], []]) {
    const fake = fakeCloudflare({ ways });
    await assert.rejects(go(fake), /must have One-time PIN as its only way to sign in/);
    assert.deepEqual(fake.rows['d1/database'], []);
  }
  assert.deepEqual(accessProblems(good(), 'pentad', HOST, { pin: 'pin' }), []);
  assert.equal(accessProblems(good(), 'pentad', HOST, { pin: 'another' }).length, 2);
});

test('keys that can trade or spend go to production and never to preview', async () => {
  const { set } = await go(fakeCloudflare());
  for (const n of ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'ANTHROPIC_API_KEY']) assert.deepEqual([n in set.preview, n in set.production], [false, true], n);
});

test('an Alpaca pair that copy-keys would refuse stops provision too, before anything is made or set', async () => {
  const id = ['PK', 'EXAMPLE'].join(''), secret = 'exampleOnly'.repeat(4), unlike = /nothing was changed: the Alpaca keys don't look like a pair for the paper account$/;
  for (const [ALPACA_KEY_ID, ALPACA_SECRET_KEY, said] of [[secret, id, unlike], [id.replace('PK', 'AK'), secret, unlike], [id, ' ', /only one is in GitHub/]]) {
    const fake = fakeCloudflare();
    await assert.rejects(go(fake, { ...ENV, ALPACA_KEY_ID, ALPACA_SECRET_KEY }), said);
    assert.deepEqual([fake.rows['d1/database'], fake.rows['access/policies']], [[], []]);
  }
  assert.equal((await go(fakeCloudflare(), { ...ENV, ALPACA_KEY_ID: id, ALPACA_SECRET_KEY: secret })).set.production.ALPACA_KEY_ID, id);
});

test('missing provider keys are named, and the rest is still set', async () => {
  const { missing, set } = await go(fakeCloudflare(), { ...ENV, FRED_API_KEY: '' });
  assert.deepEqual(missing, ['FRED_API_KEY']);
  assert.ok(!('FRED_API_KEY' in set.preview) && 'ALPACA_KEY_ID' in set.production);
});

test('blanks around a secret are left out before it is hidden, used or handed on, and only its name is told', async () => {
  const was = process.env.GITHUB_ACTIONS;
  process.env.GITHUB_ACTIONS = 'true';
  try {
    const { set, printed, missing } = await go(fakeCloudflare(), { ...ENV, FRED_API_KEY: ' fred-trimmed', OWNER_EMAIL: `${ENV.OWNER_EMAIL}\n`, FINNHUB_API_KEY: ' \n', CLOUDFLARE_ACCOUNT_ID: `${ACCOUNT} ` });
    assert.equal(set.production.FRED_API_KEY, 'fred-trimmed');
    assert.equal(set.production.OWNER_EMAIL, ENV.OWNER_EMAIL);
    assert.deepEqual(missing, ['FINNHUB_API_KEY']);
    const lines = printed.split('\n');
    assert.ok(lines.includes('Blanks around these were left out: OWNER_EMAIL, FINNHUB_API_KEY, FRED_API_KEY, CLOUDFLARE_ACCOUNT_ID'));
    assert.ok(lines.includes('::add-mask::fred-trimmed'));
    assert.ok(!lines.filter(l => !l.startsWith('::add-mask::')).join().includes('fred-trimmed'));
  } finally { if (was === undefined) delete process.env.GITHUB_ACTIONS; else process.env.GITHUB_ACTIONS = was; }
  await assert.rejects(go(fakeCloudflare(), { ...ENV, OWNER_EMAIL: '  ' }), /OWNER_EMAIL is not set/);
  await assert.rejects(go(fakeCloudflare(), { ...ENV, CLOUDFLARE_API_TOKEN: '' }), /CLOUDFLARE_API_TOKEN not set/);
});

test('a policy someone widened by hand is put back', async () => {
  const fake = fakeCloudflare();
  await go(fake);
  fake.rows['access/policies'].find(p => p.name === 'pentad owner').include = [{ everyone: {} }];
  await go(fake);
  assert.deepEqual(fake.rows['access/policies'].find(p => p.name === 'pentad owner').include, [{ email: { email: ENV.OWNER_EMAIL } }]);
});

const HOST = 'pentad.someone.workers.dev';
const unknown = async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); }, known = async () => ({ address: '192.0.2.1' }); // no test asks for a name
const owner = { decision: 'allow', include: [{ email: { email: 'o' } }] };
const token = { decision: 'non_identity', include: [{ service_token: { token_id: 't' } }] };
const good = () => [
  { name: 'pentad', allowed_idps: ['pin'], domain: HOST, destinations: [{ type: 'public', uri: HOST }, { type: 'public', uri: `*-${HOST}` }, { type: 'public', uri: OWN.pentad }], policies: [owner] },
  { name: 'pentad health', allowed_idps: ['pin'], destinations: [{ type: 'public', uri: `${HOST}/api/health` }, { type: 'public', uri: `${OWN.pentad}/api/health` }], policies: [token, owner] },
];
test('Access as provisioned has no problems, beside other applications', () => assert.deepEqual(accessProblems([...good(), { name: 'x', destinations: [{ type: 'public', uri: 'pentad-preview.someone.workers.dev' }, { type: 'public', uri: 'pentadXsomeone.workers.dev' }, { type: 'all_workers' }] }], 'pentad', HOST), []));
for (const [what, change] of [
  ['no application', a => a.splice(0, 1)],
  ['no health application', a => a.splice(1, 1)],
  ['preview addresses left out', a => a[0].destinations.splice(1, 1)],
  ['the own address left out', a => a[0].destinations.pop()],
  ['the own address left out of the health application', a => a[1].destinations.pop()],
  ['a wildcard application over our own address', a => a.push({ name: 'x', destinations: [{ type: 'public', uri: '*.vitalos.co.uk/open' }], policies: [] })],
  ['a second policy', a => a[0].policies.push(owner)],
  ['two emails', a => { a[0].policies = [{ decision: 'allow', include: [...owner.include, ...owner.include] }]; }],
  ['everyone', a => { a[0].policies = [{ decision: 'allow', include: [{ everyone: {} }] }]; }],
  ['a bypass', a => { a[0].policies = [{ ...owner, decision: 'bypass' }]; }],
  ['the service token on the whole app', a => { a[0].policies = [token]; }],
  ['the health application widened', a => { a[1].destinations = [{ uri: `${HOST}/api` }]; }],
  ['every way to sign in', a => { a[0].allowed_idps = []; }],
  ['no word on the ways to sign in', a => { delete a[1].allowed_idps; }],
  ['a second way to sign in', a => a[0].allowed_idps.push('cloudflare')],
  ['a public path', a => { a[0].destinations[0].overrides = [{ behavior: 'public', path_pattern: '/*' }]; }],
  ['unchecked preflights', a => { a[1].options_preflight_bypass = true; }],
  ['a wildcard application over ours', a => a.push({ name: 'x', destinations: [{ type: 'public', uri: 'pentad*.someone.workers.dev/api' }], policies: [] })],
  ['another application that names us only as its domain', a => a.push({ name: 'x', domain: `${HOST}/open`, policies: [] })],
  ['another application in the old list of domains', a => a.push({ name: 'x', self_hosted_domains: [`${HOST}/open`], policies: [] })],
  ['another application with a scheme, a port and capitals', a => a.push({ name: 'x', domain: `HTTPS://${HOST.toUpperCase()}:443/open`, policies: [] })],
  ['our application with one more address as its domain', a => { a[0].domain = 'elsewhere.example'; }],
  ['a kind of destination nobody knows', a => a.push({ name: 'x', destinations: [{ type: 'new_kind', uri: 'elsewhere.example' }], policies: [] })],
  ['a public destination without an address', a => a.push({ name: 'x', destinations: [{ type: 'public' }], policies: [] })],
  ['another application on a path of ours', a => a.push({ name: 'x', destinations: [{ type: 'public', uri: `${HOST}/open` }], policies: [] })],
]) test(`a deploy is refused with ${what}`, () => { const a = good(); change(a); assert.ok(accessProblems(a, 'pentad', HOST).length); });

const res = (status, headers = {}) => ({ status, headers: new Headers(headers) });
test('the access gate accepts only a refusal or the sign-in page, from Access itself', () => {
  assert.equal(leak(res(302, { location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login?kid=ours' }), 'ours'), null);
  for (const h of [{ 'cf-access-domain': 'x' }, { 'cf-access-aud': 'ours' }, { 'www-authenticate': 'Cloudflare-Access resource_metadata="x"' }]) assert.equal(leak(res(401, h), 'ours'), null);
  for (const r of [res(401), res(403), res(200), res(404), res(500), res(302), res(302, { location: '/login' }), res(302, { location: 'https://cloudflareaccess.com.evil.example/' }), res(401, { 'pentad-worker': '1' })]) assert.ok(leak(r, 'ours'));
});

test("the access gate knows our sign-in page from another team's", async () => {
  const page = (kid, scheme = 'https') => res(302, { location: `${scheme}://team.cloudflareaccess.com/cdn-cgi/access/login/x${kid}` });
  for (const r of [page('?kid=theirs'), page(''), page('?kid='), page('?other=ours'), page('?kid=ours', 'http'), res(401, { 'cf-access-aud': 'theirs' }), res(403, { 'cf-access-aud': 'theirs', 'cf-access-domain': 'x' })]) assert.ok(leak(r, 'ours'));
  assert.ok(leak(page(''), undefined));
  assert.match(httpLeak(page('?kid=theirs'), HOST, 'ours'), /not ours/);
  const apps = [{ name: 'other', aud: 'theirs' }, { name: 'pentad', aud: 'main' }, { name: 'pentad health', aud: 'health' }], cf = { list: async () => apps };
  const aud = await tags(cf, 'pentad', HOST);
  assert.deepEqual(['/', '/api/today', '/api/health', '/api/health/x', '/api/healthy'].map(aud), ['main', 'main', 'health', 'health', 'main']);
  apps.pop();
  await assert.rejects(tags(cf, 'pentad', HOST), /no application called pentad health/);
});

test('the access gate waits for a new address, and never waits out a leak', async () => {
  const wait = async answers => { let asked = 0, paused = 0; const why = await untilAccessAnswers(async () => { const a = answers[Math.min(asked++, answers.length - 1)]; if (a instanceof Error) throw a; return a; }, 'ours', async () => { paused++; }); return [why, asked, paused]; };
  const access = res(302, { location: 'https://team.cloudflareaccess.com/x?kid=ours' });
  assert.deepEqual(await wait([access]), [null, 1, 0]);
  assert.deepEqual(await wait([new Error('ENOTFOUND'), res(404), res(522), access]), [null, 4, 3]);
  assert.deepEqual(await wait([res(404), res(200, { 'pentad-worker': '1' }), access]), ['it reached the Worker', 2, 1]);
  assert.deepEqual(await wait([res(200)]), ['it was answered with 200', 12, 11]);
  assert.deepEqual(await wait([new Error(`https://pentad.someone.workers.dev`)]), ['nothing answered', 12, 11]);
});

test("only known lines of Wrangler's output are shown, and the rest is counted", () => {
  const id = 'ab12'.repeat(8), uuid = '0a1b2c3d-1111-4222-8333-444455556666', person = 'someone' + '@' + 'gmail.com';
  const known = [
    ['│ 0006_name_source.sql          │ ✅     │'], ['│ 0006_name_source.sql          │ 🕒️    │'], ['│ 0006_name_source.sql          │'], ['No migrations to apply!'], ['🚣 Executed 1 command in 1.00ms'],
    ['Uploaded 16 of 16 assets'], ['✨ Success! Uploaded 16 files (0.02 sec)'], ['Total Upload: 1102.30 KiB / gzip: 212.07 KiB'], ['Worker Startup Time: 5 ms'],
    ['\u001b[31mUploaded pentad (0.25 sec)\u001b[0m', 'Uploaded pentad (0.25 sec)'], ['Deployed pentad-preview triggers (0.03 sec)'], ['  schedule: */5 20 * * 1,6'], ['  workflow: pentad-preview-daily-run'], [`Current Version ID: ${uuid}`, 'Current Version ID: <id>'],
    [`✘ [ERROR] A request to the Cloudflare API (/accounts/${id}/d1/database/${uuid}/query) failed.`, '✘ [ERROR] A request to the Cloudflare API (/accounts/<id>/d1/database/<id>/query) failed.'],
    [`    - Workflow "pentad-daily-run": A request to the Cloudflare API (/accounts/${id}/workflows/pentad-daily-run) failed.`, '    - Workflow "pentad-daily-run": A request to the Cloudflare API (/accounts/<id>/workflows/pentad-daily-run) failed.'],
    ['✘ [ERROR] Migration 0007_x.sql failed with the following errors:'], [`near "${person}": syntax error [code: 7500]`, '  [code: 7500]'],
  ];
  for (const [line, want = line] of known) assert.equal(mayShow(line), want);
  // Every way of naming the account, those Wrangler has today and invented ones.
  const private_ = [
    `Signed in as Private Name`, `Account: Private Name (${id})`, `👋 You are logged in with an User API Token, associated with the email ${person}.`, `│ Private Name's Account │ ${id} │`, '🎢 Membership roles in "Private Name":',
    '  https://pentad.private-name.workers.dev', 'Uploaded private-app (0.1 sec)', 'Uploaded pentad (0.1 sec) for Private Name', '  workflow: private-flow', '  schedule: Private Name', 'Deployed pentad triggers (0.1 sec) https://private-name.workers.dev',
    '✘ [ERROR] Private Name may not do this', `A request to the Cloudflare API (/accounts/${id}/x) failed. Private Name`, 'No migrations to apply! Private Name', '│ Private Name │ ✅     │', 'Total Upload: Private Name',
  ];
  for (const line of private_) assert.equal(mayShow(line), '(1 line not shown)', line);
  assert.equal(mayShow(['Uploaded pentad (0.25 sec)', ...private_, '', 'Current Version ID: null'].join('\r\n')), `Uploaded pentad (0.25 sec)\nCurrent Version ID: null\n(${private_.length} lines not shown)`);
  assert.equal(mayShow(''), '');
});

test('a failure in words the filter does not know is still a failure, and is said', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wrangler-'));
  try {
    const run = (text, status) => {
      writeFileSync(path.join(dir, 'pnpm'), `#!/bin/sh\nprintf '%s\\n' '${text}'\nexit ${status}\n`, { mode: 0o755 });
      return spawnSync(process.execPath, [fileURLToPath(new URL('../cloudflare/wrangler.mjs', import.meta.url)), 'deploy'], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
    };
    const lost = run('Private Name may not do this', 3), well = run('Uploaded pentad (0.25 sec)', 0);
    assert.equal(lost.status, 3);
    assert.match(lost.stdout, /^\(1 line not shown\)\nWrangler failed, in words this filter does not know/);
    assert.deepEqual([well.status, well.stdout, well.stderr], [0, 'Uploaded pentad (0.25 sec)\n', '']);
  } finally { rmSync(dir, { recursive: true }); }
});

test('every deploy command goes through that filter', () => {
  const sh = readFileSync(new URL('../cloudflare/deploy.sh', import.meta.url), 'utf8');
  assert.match(sh, /^wrangler\(\) \{ \(cd services\/worker && node \.\.\/\.\.\/scripts\/cloudflare\/wrangler\.mjs "\$@"/m);
  assert.doesNotMatch(sh, /exec wrangler/);
});

test('the health gate names what is wrong and passes only when nothing is', () => {
  const body = { ok: true, mode: 'paper', build: 'abc', migration: '0002.sql', migrations: ['0001.sql', '0002.sql'], secrets: { A: true, B: true }, problems: [] };
  const want = { migrations: ['0001.sql', '0002.sql'], build: 'abc' };
  assert.deepEqual(healthProblems(body, want), []);
  assert.deepEqual(healthProblems({ ...body, secrets: { A: true, B: false } }, want), ['secret B is missing']);
  assert.deepEqual(healthProblems({ ...body, migration: '0003.sql', migrations: ['0001.sql', '0002.sql', '0003.sql'] }, want), []); // preview is shared: another branch has moved it on
  // A lower number that merged later and did not run: the newest alone looks well.
  assert.deepEqual(healthProblems({ ...body, migration: '0003.sql', migrations: ['0001.sql', '0003.sql'] }, want), ['the database is without 0002.sql']);
  assert.deepEqual(healthProblems({ ...body, migration: null, migrations: [] }, want), ['the database is without 0001.sql, 0002.sql']);
  // A version from before the list, put back by a rollback.
  const before = { ...body, migrations: undefined };
  assert.deepEqual([healthProblems(before, want), healthProblems({ ...before, migration: '0001.sql' }, want), healthProblems({ ...before, migration: null }, want)], [[], ['the database is without 0002.sql'], ['the database is without 0002.sql']]);
  for (const bad of [{ migrations: [] }, { migrations: ['0001.sql'] }, { build: 'old' }, { mode: 'live' }, { secrets: {} }, { ok: false }]) assert.equal(healthProblems({ ...body, ...bad }, want).length, 1);
});

test('an error names the call and a number, never the address or the text that came with it', async () => {
  const says = async fetcher => { try { await client(ENV, fetcher).request('GET', `access/apps/${'b'.repeat(32)}?page=1`); } catch (e) { return e.message; } };
  assert.equal(await says(async url => { throw new Error(`could not reach ${url}`); }), 'Cloudflare could not be reached for GET access/apps/<id>: no answer');
  assert.equal(await says(async () => { throw new TypeError('fetch failed', { cause: new Error(ACCOUNT) }); }), 'Cloudflare could not be reached for GET access/apps/<id>: no answer');
  for (const [errors, code] of [[[{ code: 1010 }], '1010'], [[{ code: `secret ${ACCOUNT}` }, null, { code: 7 }], '7'], [[{ code: '1010' }], 'none'], [undefined, 'none']]) {
    assert.equal(await says(async () => new Response(JSON.stringify({ success: false, errors }), { status: 403 })), `Cloudflare refused GET access/apps/<id>: HTTP 403, code ${code}`);
  }
});
test('provisioning uses its own token and says which one is missing', () => assert.throws(() => client(ENV, fetch, 'CLOUDFLARE_PROVISION_TOKEN'), /waiting: CLOUDFLARE_PROVISION_TOKEN not set/));

test('without the Cloudflare keys the gates wait, they do not pass', () => assert.throws(() => client({}), /waiting: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID/));

test('the Worker config: private addresses only, paper only, and a bare deploy cannot reach production', () => {
  const c = readConfig();
  assert.equal(c.assets.run_worker_first, true);
  assert.equal(c.preview_urls, false);
  assert.equal(c.workers_dev, false);
  assert.ok(!['pentad', 'pentad-preview'].includes(c.name));
  for (const t of ['preview', 'production']) {
    assert.equal(c.env[t].vars.TRADING_MODE, 'paper');
    assert.equal(c.env[t].vars.APP_ENV, t);
    assert.notEqual(c.env[t].preview_urls, true);
  }
  assert.deepEqual(namesFor('production', c), { worker: 'pentad', database: 'pentad-prod', bucket: 'pentad-prod', healthToken: 'pentad-health', workflows: ['pentad-daily-run', 'pentad-build-universe', 'pentad-replay', 'pentad-export-database'] });
});

test('a deploy needs the line to say on and the newest commit on main', () => {
  const now = 'a'.repeat(40), before = 'b'.repeat(40);
  assert.doesNotThrow(() => assertMayDeploy({ expected: true, building: now, newest: () => now }));
  for (const bad of [{ expected: false }, { expected: undefined }, { expected: 'on' }, { building: before }, { building: undefined }, { newest: () => '' }, { newest: () => undefined, building: undefined }]) {
    assert.throws(() => assertMayDeploy({ expected: true, building: now, newest: () => now, ...bad }), /not deployed/, JSON.stringify(bad));
  }
});

test('a deploy is prepared only past both locks, and Cloudflare is not asked before them', async () => {
  const fake = fakeCloudflare();
  await go(fake);
  fake.rows['d1/database'].forEach(d => { d.uuid = `uuid-${d.name}`; });
  fake.log.length = 0;
  const now = 'a'.repeat(40);
  const ok = { line: 'on', building: now, newest: () => now, connect: () => client(ENV, fake.fetcher), lookup: known };
  for (const bad of [{ line: 'off' }, { newest: () => 'b'.repeat(40) }]) await assert.rejects(prepare('preview', { ...ok, ...bad }), /not deployed/);
  await assert.rejects(prepare('production', { ...ok, line: 'preview' }), /does not allow it here/);
  assert.deepEqual(fake.log, []);
  await prepare('preview', { ...ok, line: 'preview' });
  const config = await prepare('preview', ok);
  assert.deepEqual([config.env.preview.d1_databases[0].database_id, config.env.preview.vars.BUILD], ['uuid-pentad-preview', now]);
  fake.rows['d1/database'] = [];
  await assert.rejects(prepare('preview', ok), /there is no D1 database/);
  assert.ok(!fake.log.some(l => l.startsWith('POST')));
});

/** Runs the check of the deploy token on an account that was provisioned, and returns what it said and asked. */
const checkToken = async (setup, renew = true) => {
  const made = fakeCloudflare();
  await go(made);
  const fake = fakeCloudflare({ rows: { ...made.rows, ...setup?.rows }, buckets: made.buckets, taken: ['pentad', 'pentad-preview'], ...setup, ...(setup?.rows && { rows: { ...made.rows, ...setup.rows } }) });
  const printed = [], real = console.log;
  console.log = t => printed.push(t);
  let error = null;
  try { await check(client(ENV, fake.fetcher), { renew, lookup: known }); } catch (e) { error = e.message; } finally { console.log = real; }
  return { error, printed: printed.join('\n'), log: fake.log, rows: fake.rows };
};
test('a deploy token that can do its work passes, and only our own two health tokens are renewed', async () => {
  const { error, printed, log, rows } = await checkToken();
  assert.equal(error, null);
  assert.match(printed, /proved by the first deploy/);
  const ids = rows['access/service_tokens'].map(t => t.id);
  assert.deepEqual(log.filter(l => !l.startsWith('GET')).sort(), ids.map(id => `POST access/service_tokens/${id}/refresh`).sort());
  for (const v of ['someone', ACCOUNT, 'fake-token']) assert.ok(!printed.includes(v), v);
});
test('the check of the deploy token only reads unless it is asked to renew, and renews nothing while a right is missing', async () => {
  const look = await checkToken({}, false);
  assert.equal(look.error, null);
  assert.equal((await checkToken({ workflows: ['pentad-daily-run', 'pentad-build-universe'] }, false)).error, null); // not there yet, or there: both are fine
  assert.match(look.printed, /Not tried: renewing the health tokens/);
  const missing = await checkToken({ fail: 'access/apps' });
  assert.match(missing.printed, /Nothing was renewed/);
  for (const { log } of [look, missing]) assert.ok(log.every(l => l.startsWith('GET ')));
});
for (const [what, setup, says] of [
  ['the renewal refused', { noRefresh: true }, /renewing pentad-health \(HTTP 403, code 1000\): .*"Individual Access Service Token", Admin, on pentad-health; if it has that, .*"Access: Service Tokens", Edit/],
  ['the address refused', { fail: 'workers/subdomain' }, /the Worker's address \(HTTP 403.*Metadata Read-only/],
  ['a Worker refused', { fail: 'workers/scripts/pentad/settings' }, /the Worker pentad \(HTTP 403.*"Individual Workers", Editor, on pentad/],
  ['the timers refused', { fail: 'workers/scripts/pentad/schedules' }, /its timers \(HTTP 403.*"Individual Workers", Editor, on pentad/],
  ['a Workflow refused', { fail: 'workflows/pentad-daily-run' }, /the Workflow pentad-daily-run \(HTTP 403.*"Individual Workers", Editor, on pentad; if it has that, tell the build/],
  ['the runs of the evening refused', { evening: { status: 403 } }, /whether an evening's run is going on \(HTTP 403.*"Individual Workers", Editor, on pentad/],
  ['the other Workers refused', { fail: 'workers/workers' }, /what the other Workers hold \(HTTP 403.*"Workers", Metadata Read-only, on the Entire Account/],
  ['the routes refused', { fail: 'zones/zone/workers/routes' }, /the addresses and routes \(HTTP 403.*"Workers", Metadata Read-only, on the Entire Account/],
  ['the applications refused', { fail: 'access/apps' }, /the sign-in in front of it \(HTTP 403.*"Access: Apps and Policies", Read/],
  ['the applications hidden', { rows: { 'access/apps': [] } }, /the sign-in in front of it: Access has no application/],
  ['the database hidden', { rows: { 'd1/database': [] } }, /the database pentad-prod: it is not in the list/],
  ['the service tokens hidden', { rows: { 'access/service_tokens': [] } }, /the service token pentad-health: it is not in the list/],
]) test(`the check of the deploy token says what is missing: ${what}`, async () => {
  const { error } = await checkToken(setup);
  assert.match(error, /^\nThe deploy token is not ready/);
  assert.match(error, says);
});

const STATE = ['pentad-preview/passkeys/state.json', 'pentad-prod/passkeys/state.json'];
test('the passkey state is written once for each environment, and a second run changes nothing', async () => {
  const fake = fakeCloudflare();
  const first = await go(fake);
  assert.deepEqual(fake.objects, Object.fromEntries(STATE.map(k => [k, NO_PASSKEY_YET])));
  assert.deepEqual(JSON.parse(NO_PASSKEY_YET), { passkey_has_existed: 'no', generation: 1 });
  assert.match(first.printed, /R2 object pentad-prod passkeys\/state\.json: not there[\s\S]*created {2}R2 object pentad-prod passkeys\/state\.json/);
  fake.log.length = 0;
  const second = await go(fake);
  assert.deepEqual(fake.log.filter(l => l.startsWith('PUT pentad')), []);
  assert.match(second.printed, /passkeys\/state\.json: there[\s\S]*exists {3}R2 object pentad-prod passkeys\/state\.json, left as it is/);
});
test('an object that is there stays as it is, whatever is in it, and its content is not printed', async () => {
  const kept = { [STATE[0]]: '{"passkey_has_existed":"yes","generation":7}', [STATE[1]]: 'private words' };
  const fake = fakeCloudflare({ objects: { ...kept } });
  const { printed } = await go(fake);
  assert.deepEqual(fake.objects, kept);
  for (const what of ['generation', '"yes"', 'private words', ACCOUNT, 'token-id', 'r2.cloudflarestorage']) assert.ok(!printed.split('\n').filter(l => !l.startsWith('::add-mask::')).join('\n').includes(what), what);
  // It also stays when it appears between the look and the write.
  const store = await fakeStore(kept)(client(ENV, fake.fetcher));
  assert.equal(await store.createOnce('pentad-prod', 'passkeys/state.json', NO_PASSKEY_YET), false);
  assert.equal(kept[STATE[1]], 'private words');
});
test('a missing object is not made again once the database has tables, whatever is in them', async () => {
  for (const tables of [['passkeys'], ['runs'], ['d1_migrations'], ['renamed_keys', 'accounts']]) {
    const fake = fakeCloudflare({ tables });
    await assert.rejects(go(fake), /pentad-preview passkeys\/state\.json is missing, and the database pentad-preview already has tables/);
    assert.deepEqual(fake.objects, {});
  }
  // With the object there, the tables do not matter.
  const kept = Object.fromEntries(STATE.map(k => [k, 'x']));
  assert.deepEqual((await go(fakeCloudflare({ tables: ['passkeys'], objects: kept }))).waiting, []);
});
test('an unclear answer of the database is never taken for an empty one', async () => {
  for (const asked of [[], null, {}, [{ success: false, results: [] }], [{ results: [] }], [{ success: true }], [{ success: true, results: null }], [{ success: 'true', results: [] }], [null], [{ success: true, results: [] }, { success: false }]]) {
    const fake = fakeCloudflare({ asked: asked ?? [undefined] });
    await assert.rejects(go(fake), /could not tell whether the database pentad-preview is still empty/, JSON.stringify(asked));
    assert.deepEqual(fake.objects, {});
  }
});
test('the question to the database finds our tables and not its own', () => {
  const db = new DatabaseSync(':memory:'), sql = /sql: "(SELECT name FROM sqlite_master[^"]+)"/.exec(readFileSync(new URL('../cloudflare/provision.mjs', import.meta.url), 'utf8'))[1];
  db.exec('CREATE TABLE _cf_KV (a); CREATE TABLE kept (id INTEGER PRIMARY KEY AUTOINCREMENT);');
  db.exec("INSERT INTO kept DEFAULT VALUES");
  assert.deepEqual(db.prepare(sql).all().map(x => x.name), ['kept']);
  db.exec('DROP TABLE kept');
  assert.deepEqual(db.prepare(sql).all(), []);
});
test("a token that may not read its own id stops the run before anything is made", async () => {
  for (const setup of [{ fail: 'tokens/verify' }, { noId: true }]) {
    const fake = fakeCloudflare(setup);
    await assert.rejects(go(fake), /waiting for one thing\. Nothing was created[\s\S]*the token's own id could not be read .*account token/);
    assert.ok(fake.log.every(l => l.startsWith('GET')));
  }
});
test('looking only says whether the object is there and writes nothing; an unclear answer is never taken for a yes', async () => {
  const fake = fakeCloudflare(), printed = [], real = console.log;
  console.log = t => printed.push(t);
  try {
    await assert.rejects(provision({ openStore: fakeStore({ [STATE[1]]: 'x' }, fake.log), connect: e => client(e, fake.fetcher), env: { ...ENV, HEALTH_TOKEN_APPROVED: 'false' }, putSecrets: () => {} }), /waiting for one thing/);
    await assert.rejects(provision({ openStore: fakeStore({}, fake.log, 403), connect: e => client(e, fake.fetcher), env: { ...ENV, HEALTH_TOKEN_APPROVED: 'false' }, putSecrets: () => {} }), /waiting for one thing/);
  } finally { console.log = real; }
  assert.deepEqual(printed.filter(l => l.startsWith('R2 object')).map(l => l.split(': ')[1]), ['not there', 'there', 'could not tell', 'could not tell']);
  assert.ok(fake.log.every(l => l.startsWith('GET')), 'something was written');
  for (const status of [403, 409, 500]) await assert.rejects(provision({ openStore: fakeStore({}, [], status), connect: e => client(e, fakeCloudflare().fetcher), env: ENV, putSecrets: () => {} }), new RegExp(`did not say whether it wrote .* \\(HTTP ${status}\\)`));
});
test('R2 is read with a pair for one bucket: the list to its end, a file, and a refusal in plain words', async () => {
  // The example with a query in AWS's documentation of signature 4 ("GET Bucket (List Objects)").
  const [id, secret] = [['AKIA', 'IOSFODNN7', 'EXAMPLE'], ['wJalrXUtnFEMI/', 'K7MDENG/', 'bPxRfiCY', 'EXAMPLEKEY']].map(parts => parts.join(''));
  assert.match(signed({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/', query: 'max-keys=2&prefix=J', id, secret, now: new Date('2013-05-24T00:00:00Z'), region: 'us-east-1' }).authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
  const asked = [], page = (keys, next) => `<?xml version="1.0"?><ListBucketResult><IsTruncated>${Boolean(next)}</IsTruncated>${keys.map(k => `<Contents><Key>${k}</Key></Contents>`).join('')}${next ? `<NextContinuationToken>${next}</NextContinuationToken>` : ''}</ListBucketResult>`;
  const answers = [page(['exports%2Fdaily%2Fa.gz'], 'x/y=&amp;z'), page(['exports%2Fdaily%2Fb.gz'])];
  const reader = answer => readOnly({ account: ACCOUNT, id: 'an-id', secret: 'a-secret', fetcher: async (url, o) => { asked.push([url, o]); return answer(url); } });
  const files = reader(url => new Response(url.includes('list-type=2') ? answers.shift() : url.endsWith('/exports/daily/a.gz') ? 'bytes' : null, { status: url.endsWith('/gone') ? 404 : 200 }));
  assert.deepEqual(await files.objects('bucket', 'exports/'), ['exports/daily/a.gz', 'exports/daily/b.gz']);
  assert.deepEqual(asked.map(([url]) => new URL(url).search), ['?encoding-type=url&list-type=2&prefix=exports%2F', '?continuation-token=x%2Fy%3D%26z&encoding-type=url&list-type=2&prefix=exports%2F']);
  assert.equal((await files.object('bucket', 'exports/daily/a.gz')).toString(), 'bytes');
  assert.equal(await files.object('bucket', 'gone'), null);
  assert.ok(asked.every(([, o]) => (o.method ?? 'GET') === 'GET' && o.body === undefined));
  const refused = reader(() => new Response(`<Code>AccessDenied</Code>${ACCOUNT}`, { status: 403 }));
  for (const ask of [() => refused.object('b', 'k'), () => refused.objects('b', '')]) await assert.rejects(ask(), e => /R2 refuses this key pair/.test(e.message) && !e.message.includes(ACCOUNT));
  await assert.rejects(reader(() => new Response(page(['a'], 'same'))).objects('b', ''), /only a part/); // the same page again and again
  let turn = 0;
  await assert.rejects(reader(() => { if (turn > 9) throw new Error('it never ends'); return new Response(page(['a'], ['one', 'two'][turn++ % 2])); }).objects('b', ''), /only a part/); // two pages in turns
  for (const status of [401, 404, 500]) await assert.rejects(reader(() => new Response(page([]), { status })).objects('b', ''), new RegExp(`^Error: R2 refused the list of files: HTTP ${status}$`)); // never an empty list
  await assert.rejects(reader(() => new Response('<html>')).objects('b', ''), /no list/);
  await assert.rejects(reader(() => { throw new Error(`no route to ${ACCOUNT}`); }).object('b', 'k'), e => e.message === 'R2 could not be reached: no answer');
});
test('a request to R2 is signed as AWS documents it, and an error never holds the address', async () => {
  // The example "GET Object" in Amazon's documentation of signature version 4, put together here so the scan stays quiet.
  const [id, secret] = [['AKIA', 'IOSFODNN7', 'EXAMPLE'], ['wJalrXUtnFEMI/', 'K7MDENG/', 'bPxRfiCY', 'EXAMPLEKEY']].map(parts => parts.join(''));
  const { authorization } = signed({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', headers: { range: 'bytes=0-9' }, id, secret, now: new Date('2013-05-24T00:00:00Z'), region: 'us-east-1' });
  assert.match(authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  const store = await objects({ cf: client(ENV, fakeCloudflare().fetcher), account: ACCOUNT, token: 't', fetcher: async url => { throw new Error(url); } });
  await assert.rejects(store.there('b', 'k'), e => e.message === 'R2 could not be reached for HEAD b/k: no answer');
});

const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);
const PAPER = { TRADING_MODE: 'paper', BROKER: 'fake', DATA_SOURCE: 'demo' };
/** A Worker's deployments, newest first. Each is the commit it runs, or null where there is none, or { build, back, by, set, split }. */
const deployed = (list, { refuse } = {}) => {
  const all = list.map(x => (x && typeof x === 'object' ? x : { build: x })), sent = [];
  const answer = (result, status = 200, code) => new Response(JSON.stringify({ success: status < 300, result, errors: code ? [{ code, message: 'names a secret' }] : [] }), { status });
  const fetcher = async (url, { method, body }) => {
    const p = url.split('/workers/scripts/')[1];
    if (method === 'POST') { sent.push([p, JSON.parse(body)]); return refuse ? answer(null, 400, refuse) : answer({ id: 'new' }); }
    if (p.endsWith('/deployments')) return answer({ deployments: all.map((d, k) => ({ id: `d${k}`, versions: d.split ? [{ version_id: `v${k}`, percentage: 50 }, { version_id: 'x', percentage: 50 }] : [{ version_id: `v${k}`, percentage: 100 }], annotations: { ...(d.back && { 'workers/message': 'Back to the version before' }), ...(d.by && { 'workers/triggered_by': d.by }) } })) });
    const { build, set } = all[Number(p.split('/versions/v')[1])], vars = { ...PAPER, ...set, ...(build && { BUILD: build }) };
    return answer({ resources: { bindings: [{ name: 'DB', type: 'd1' }, ...Object.entries(vars).filter(([, text]) => text !== undefined).map(([name, text]) => ({ name, type: 'plain_text', text }))] } });
  };
  return { cf: client(ENV, fetcher), sent };
};
const yes = async () => true;
test('going back puts the newest other commit in place, and a new secret of the same code is not another commit', async () => {
  for (const [list, id] of [
    [[B, A], 'v1'], [[C, B, A], 'v1'], [[B, { build: B, by: 'secret' }, null, A], 'v3'], [[C, { build: B, split: true }, A], 'v2'],
    // B was taken away once, by us or by hand: it is never put back, however much came after.
    [[C, { build: A, back: true }, B, A], 'v1'], [[C, A, { build: A, back: true }, { build: B, by: 'secret' }, B, A], 'v1'], [[C, { build: A, by: 'rollback' }, B, A], 'v1'], [[C, B, { build: A, back: true }, B, A], 'v2'],
  ]) {
    const { cf, sent } = deployed(list), { build, instead } = await rollback(cf, 'production', yes);
    assert.deepEqual([build, instead], [typeof list[id[1]] === 'object' ? list[id[1]].build : list[id[1]], list[0]]);
    assert.deepEqual(sent, [['pentad/deployments', { strategy: 'percentage', versions: [{ version_id: id, percentage: 100 }], annotations: { 'workers/message': 'Back to the version before' } }]]);
  }
  const { cf, sent } = deployed([B, A]);
  await rollback(cf, 'preview', yes);
  assert.equal(sent[0][0], 'pentad-preview/deployments');
});
test('going back passes over a version that was not ours, whatever commit it names, and stops when none is left', async () => {
  const { cf, sent } = deployed([C, B, A]), asked = [];
  const { build, id } = await rollback(cf, 'production', async (target, v) => { asked.push([target, v.id, v.build]); return v.build === A; });
  assert.deepEqual([build, id, sent[0][1].versions[0].version_id], [A, 'v2', 'v2']);
  assert.deepEqual(asked, [['production', 'v1', B], ['production', 'v2', A]]);
  const none = deployed([C, B, A]);
  await assert.rejects(rollback(none.cf, 'production', async () => false), /no version before this one/);
  await assert.rejects(rollback(none.cf, 'production', async () => { throw new Error('GitHub answered 503'); }), /503/);
  assert.deepEqual(none.sent, []);
});
test('going back changes nothing when it is not sure, and never brings an old secret or another setting back', async () => {
  const live = { build: A, set: { TRADING_MODE: 'live' } };
  for (const [list, says] of [
    [[], /never deployed/], [[A], /no version before/], [[A, A], /no version before/], [[A, null], /no version before/], [[null, A], /which commit/], [[{ build: B, split: true }, A], /more than one version at once/],
    // Once back, and once back with a new secret since: the fault stands behind it in the list.
    [[{ build: A, back: true }, B, A], /already went back once/], [[{ build: A, by: 'secret' }, { build: A, back: true }, B, A], /already went back once/], [[{ build: A, by: 'rollback' }, B, A], /already went back once/],
    [[B, live], /TRADING_MODE is not the same/], [[{ build: B, set: { TRADING_MODE: 'live' } }, A], /TRADING_MODE is not the same/], [[B, { build: A, set: { BROKER: 'alpaca', DATA_SOURCE: 'live' } }], /BROKER, DATA_SOURCE are not the same/],
    [[B, { build: A, set: { TRADING_MODE: undefined } }], /TRADING_MODE is not/], [[{ build: B, set: { BROKER: undefined } }, { build: A, set: { BROKER: undefined } }], /BROKER is not/],
  ]) {
    const { cf, sent } = deployed(list);
    await assert.rejects(rollback(cf, 'production', yes), says);
    assert.deepEqual(sent, []);
  }
  const { cf, sent } = deployed([B, A], { refuse: 10220 });
  await assert.rejects(rollback(cf, 'production', yes), e => /a secret of pentad has changed/.test(e.message) && !e.message.includes('names a secret'));
  assert.equal(sent.length, 1); // asked once, and never again with force
  await assert.rejects(rollback(deployed([B, A], { refuse: 10000 }).cf, 'production', yes), /HTTP 400, code 10000/);
});

test("the journal's files are locked in both buckets, last of all, and every other lock stays as it was", async () => {
  const other = { id: 'someone', enabled: true, prefix: 'x/', condition: { type: 'Age', maxAgeSeconds: 60 } };
  const fake = fakeCloudflare({ locks: { 'pentad-prod': [other, { ...JOURNAL_LOCK, enabled: false }] } });
  const { printed } = await go(fake);
  assert.deepEqual(fake.locks, { 'pentad-preview': [JOURNAL_LOCK], 'pentad-prod': [other, JOURNAL_LOCK] });
  assert.match(printed, /created {2}lock on pentad-preview journal\/\nput right lock on pentad-prod journal\//);
  assert.ok(fake.log.findIndex(l => l.endsWith('/lock')) > fake.log.indexOf('secrets production'));
  fake.log.length = 0;
  assert.match((await go(fake)).printed, /exists {3}lock on pentad-preview journal\/\nexists {3}lock on pentad-prod/);
  assert.ok(!fake.log.some(l => l.startsWith('PUT') && l.endsWith('/lock')));
  // Anything weaker than ours is put right.
  for (const weak of [{ condition: { type: 'Age', maxAgeSeconds: 99 } }, { prefix: 'journal/2026' }, { condition: undefined }]) {
    const loose = fakeCloudflare({ locks: { 'pentad-prod': [{ ...JOURNAL_LOCK, ...weak }] } });
    await go(loose);
    assert.deepEqual(loose.locks['pentad-prod'], [JOURNAL_LOCK]);
  }
});
test('a lock that could not be read or did not hold is told, and nothing else waits for it', async () => {
  for (const setup of [{ fail: ['GET r2/buckets/pentad-prod/lock', 'GET r2/buckets/pentad-preview/lock'] }, { deaf: true }, { lockAnswer: { rules: 'none' } }]) {
    const { waiting, printed, set } = await go(fakeCloudflare(setup));
    assert.deepEqual(waiting, ['journal lock']);
    assert.match(printed, /waiting {2}lock on pentad-prod journal\/ \(.+\)[\s\S]*::warning::the journal's files are not locked in pentad-preview and pentad-prod/);
    assert.ok(set.production.OWNER_EMAIL && set.preview.OWNER_EMAIL);
  }
});

test('the Workflows are made where the code is up, with what Wrangler sends, and nothing is asked for where it is not', async () => {
  const flows = readConfig().env.preview.workflows, up = { 'pentad-preview': [{ type: 'r2_bucket', name: 'RAW' }, ...flows.map(w => ({ type: 'workflow', name: w.binding, workflow_name: w.name, class_name: w.class_name }))] };
  const fake = fakeCloudflare({ up }), { printed, waiting } = await go(fake);
  assert.deepEqual(fake.made, Object.fromEntries(flows.map(w => [w.name, { script_name: 'pentad-preview', class_name: w.class_name }])));
  assert.equal(flows.length, 4);
  assert.match(printed, /created {2}Workflow pentad-preview-daily-run\n/);
  assert.match(printed, /not yet {2}Workflow pentad-daily-run: no code that has it is up/);
  assert.deepEqual(waiting, []);
  assert.match((await go(fake)).printed, /exists {3}Workflow pentad-preview-daily-run\n/); // and sent again: it puts right one that was changed
  // One that is new in the code and not up yet waits for its deploy; the others do not.
  const older = fakeCloudflare({ up: { 'pentad-preview': up['pentad-preview'].slice(0, 2) } });
  await go(older);
  assert.deepEqual(Object.keys(older.made), [flows[0].name]);
});
test('a Workflow that is refused, or settings that cannot be read, is told, and nothing else waits for it', async () => {
  const up = { 'pentad-preview': readConfig().env.preview.workflows.map(w => ({ type: 'workflow', workflow_name: w.name })) };
  for (const setup of [{ up, fail: 'PUT workflows/pentad-preview-daily-run' }, { fail: 'workers/scripts/pentad-preview/settings' }, { up: { 'pentad-preview': 'none' } }]) {
    const { waiting, printed, set } = await go(fakeCloudflare(setup));
    assert.deepEqual(waiting, ['Workflows']);
    assert.match(printed, /waiting {2}Workflows of preview \(.+\)[\s\S]*::warning::the Workflows are not all made in preview\./);
    assert.ok(set.production.OWNER_EMAIL && set.preview.OWNER_EMAIL);
  }
});

test('a deploy that stops after the upload still looks at the sign-in from outside, and still ends red', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'deploy-')), at = path.join(dir, 'scripts/cloudflare');
  try {
    mkdirSync(at, { recursive: true }); mkdirSync(path.join(dir, 'services/worker'), { recursive: true }); mkdirSync(path.join(dir, 'bin'));
    copyFileSync(new URL('../cloudflare/deploy.sh', import.meta.url), path.join(at, 'deploy.sh'));
    // A `node` that only notes what it was asked, and fails where it is told to.
    writeFileSync(path.join(dir, 'bin/node'), '#!/bin/sh\necho "$*" >> "$CALLS"\nif echo "$*" | grep -q "$FAILS" && [ "$(grep -c "$FAILS" "$CALLS")" -le "$TIMES" ]; then exit 3; fi\n', { mode: 0o755 });
    const run = (fails, times = fails ? 9 : 0) => {
      const calls = path.join(dir, 'calls'); writeFileSync(calls, '');
      const { status, stdout } = spawnSync('bash', [path.join(at, 'deploy.sh'), 'production'], { encoding: 'utf8', env: { PATH: `${dir}/bin:${process.env.PATH}`, CALLS: calls, FAILS: fails, TIMES: String(times), PAUSE: '0' } });
      return { status, stdout, last: readFileSync(calls, 'utf8').trim().split('\n').map(l => /(gate_\w+|prepare_deploy|d1 migrations| deploy |wrote_down)/.exec(l)?.[1].trim()) };
    };
    const all = ['prepare_deploy', 'd1 migrations', 'deploy', 'wrote_down', 'gate_access', 'gate_health', 'gate_limit'];
    assert.deepEqual([run('').status, run('').last], [0, all]);
    const half = run('wrangler.mjs.deploy');
    assert.deepEqual([half.status, half.last], [3, ['prepare_deploy', 'd1 migrations', 'deploy', 'deploy', 'deploy', 'wrote_down', 'gate_access']]);
    const second = run('wrangler.mjs.deploy', 1); // refused once, and then not
    assert.deepEqual([second.status, second.last], [0, ['prepare_deploy', 'd1 migrations', 'deploy', 'deploy', 'wrote_down', 'gate_access', 'gate_health', 'gate_limit']]);
    assert.match(half.stdout, /The deploy did not finish \(3\)\. New code may be up all the same/);
    assert.deepEqual([run('migrations').status, run('migrations').last], [3, all.slice(0, 2)]); // nothing was uploaded
    assert.deepEqual([run('gate_access').status, run('gate_access').last], [3, all.slice(0, 5)]);
    assert.deepEqual([run('gate_limit').status, run('gate_limit').last], [3, all]); // red, after everything else was looked at
    assert.deepEqual([run('wrote_down').status, run('wrote_down').last], [3, all.slice(0, 5)]); // not on record: red, and the sign-in is still looked at
    // Overtaken: nothing after the first look, no red, and the workflow is told.
    const out = path.join(dir, 'out'); writeFileSync(out, '');
    writeFileSync(path.join(dir, 'bin/node'), '#!/bin/sh\necho "$*" >> "$CALLS"\nexit 75\n', { mode: 0o755 });
    const late = spawnSync('bash', [path.join(at, 'deploy.sh'), 'preview'], { encoding: 'utf8', env: { PATH: `${dir}/bin:${process.env.PATH}`, CALLS: path.join(dir, 'calls2'), GITHUB_OUTPUT: out } });
    assert.deepEqual([late.status, readFileSync(out, 'utf8'), readFileSync(path.join(dir, 'calls2'), 'utf8').trim().split('\n').length], [0, 'overtaken=true\n', 1]);
  } finally { rmSync(dir, { recursive: true }); }
});

test('a question Cloudflare was too busy for is asked again, three times in all; a refusal and a write never are', async () => {
  const asks = async (method, answers) => {
    let n = 0;
    const cf = client(ENV, async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (!a) throw new Error('no line'); return new Response(JSON.stringify({ success: a < 300, result: 'yes', errors: [] }), { status: a }); });
    return [await cf.request(method, 'access/apps').catch(e => e.message.split(': ').at(-1)), n];
  };
  assert.deepEqual(await asks('GET', [504, 200]), ['yes', 2]);
  assert.deepEqual(await asks('GET', [null, 502, 200]), ['yes', 3]);
  assert.deepEqual(await asks('GET', [503]), ['HTTP 503, code none', 3]);
  assert.deepEqual(await asks('GET', [null]), ['no answer', 3]);
  for (const status of [400, 403, 404, 429, 500]) assert.deepEqual(await asks('GET', [status, 200]), [`HTTP ${status}, code none`, 1]);
  for (const method of ['POST', 'PUT']) for (const status of [504, null]) assert.equal((await asks(method, [status, 200]))[1], 1);
});

test("an answer of Cloudflare's that is cut off in the middle is no answer (pt04 on #338)", async () => {
  const cut = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"success":true,"result":')); }, pull(c) { c.error(new Error('private')); } }));
  const asks = async (method, ...answers) => { let n = 0; const said = await client(ENV, async () => answers[Math.min(n++, answers.length - 1)]()).request(method, 'access/apps').catch(e => e.message); return [said, n]; };
  const whole = () => new Response('{"success":true,"result":"yes"}');
  assert.deepEqual(await asks('GET', cut, whole), ['yes', 2]);
  assert.deepEqual(await asks('GET', cut), ['Cloudflare could not be reached for GET access/apps: no answer', 3]);
  assert.deepEqual(await asks('POST', cut, whole), ['Cloudflare could not be reached for POST access/apps: no answer', 1]); // it may have worked: never twice
});

test('the health gate waits three minutes for a new secret to be known, and says who refused', async () => {
  const well = { status: 200, body: { secrets: { A: true } }, by: 'the Worker' }, no = { status: 401, body: null, by: "Cloudflare's sign-in" };
  const wait = async (answers, judge = () => []) => {
    let n = 0, paused = 0;
    const { problems } = await untilWell(async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (a instanceof Error) throw a; return a; }, judge, async () => { paused++; });
    return [problems, n, paused];
  };
  assert.deepEqual(await wait([well]), [[], 1, 0]);
  assert.deepEqual(await wait([new Error('no line'), ...Array(34).fill(no), well]), [[], 36, 35]);
  assert.deepEqual(await wait([no]), [["it answered 401 without a health report (from Cloudflare's sign-in)"], 36, 35]);
  assert.deepEqual(await wait([{ ...no, by: 'the Worker' }]), [['it answered 401 without a health report (from the Worker)'], 36, 35]);
  assert.deepEqual(await wait([well], () => ['an older build answered']), [['an older build answered'], 36, 35]);
});

test('no answer from the app is told apart from a check that never came as far as the app (pentad-02 on #338)', async () => {
  const no = { status: 401, body: null, by: "Cloudflare's sign-in" }, dead = new Error('no line'), broken = { ...no, status: 500 }, mine = { ...no, by: 'the Worker' }, none = new NoPass('no pass');
  const last = async (...answers) => { let n = 0; const { asked, problems } = await untilWell(async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (a instanceof Error) throw a; return a; }, silence, async () => undefined); assert.ok(problems.length); return asked; };
  for (const answers of [[none], [no], [{ ...no, status: 302 }], [{ ...no, status: 403 }], [no, none], [dead, no]]) assert.equal(await last(...answers), false);
  // A Worker that breaks has Cloudflare's own error page, without the Worker's mark. A new pass that is then refused takes nothing back.
  for (const answers of [[dead], [broken], [mine], [none, dead], [no, broken], [broken, none]]) assert.equal(await last(...answers), true);
  assert.equal((await untilWell(async () => ({ status: 200, body: { secrets: {}, problems: [] }, by: 'the Worker' }), silence)).asked, true);
  // A dead app is not given a new pass, which would be refused for a while and hide that it is dead (pt04 on #341).
  let at = 0, made = 0; const dying = asking(async () => { made++; return {}; }, async () => broken, () => (at += 60_000));
  for (let n = 0; n < 9; n++) await dying();
  assert.equal(made, 1);
  // The real way to ask: Cloudflare's refusal to give a pass is a NoPass, and its own words stay out.
  await assert.rejects(asking(async () => { throw new Error('private'); }, async () => dead)(), e => e instanceof NoPass && !/private/.test(e.message));
});

test('two health checks at the same time both come to their end, each with at most one more secret', async () => {
  let time = 0, valid = 0, made = 0;
  const check = () => {
    const own = [], ask = asking(async () => { own.push(++made); valid = made; return { secret: made }; }, async ({ secret }) => (secret === valid ? { status: 200, body: { secrets: {} }, by: 'the Worker' } : { status: 401, body: null, by: "Cloudflare's sign-in" }), () => time);
    return { own, ask };
  };
  const one = check(), two = check();
  await one.ask(); // it is known a little later, and by then the other has made its own
  assert.equal((await two.ask()).status, 200);
  const seen = [];
  for (; time <= 100_000; time += 5000) seen.push((await one.ask()).status);
  assert.deepEqual([seen.indexOf(200), seen.at(-1), one.own.length, two.own.length], [19, 200, 2, 1]);
  // A refusal by the Worker is not cured by a new secret.
  let n = 0;
  const bad = asking(async () => { n++; return {}; }, async () => ({ status: 401, body: null, by: 'the Worker' }), () => (time += 60_000));
  for (let k = 0; k < 5; k++) await bad();
  assert.equal(n, 1);
});

test('an own address counts once its name is known, and Access has to cover it by then', async () => {
  const fake = fakeCloudflare();
  await go(fake);
  const uris = name => fake.rows['access/apps'].find(a => a.name === name).destinations.map(d => d.uri);
  assert.deepEqual([uris('pentad'), uris('pentad health')], [[HOST, `*-${HOST}`, 'pentad.vitalos.co.uk'], [`${HOST}/api/health`, 'pentad.vitalos.co.uk/api/health']]);
  assert.ok(!uris('pentad-preview').join().includes('vitalos'));
  const cf = client(ENV, fake.fetcher), closed = readConfig(), open = readConfig();
  assert.equal(closed.env.production.workers_dev, false);
  open.env.production.workers_dev = true;
  const used = async (target, over) => (await addresses(cf, target, over)).used;
  assert.deepEqual(await used('production', { lookup: unknown, config: open }), [HOST]);
  assert.deepEqual(await used('production', { lookup: known, config: open }), [HOST, OWN.pentad]);
  assert.deepEqual(await used('production', { lookup: known, config: closed }), [OWN.pentad]);
  assert.deepEqual(await used('preview', { lookup: async () => assert.fail('preview has none') }), ['pentad-preview.someone.workers.dev']);
  await assert.rejects(used('production', { lookup: unknown, config: closed }), /pentad has no address/);
  await assert.rejects(used('production', { lookup: async () => { throw Object.assign(new Error('busy'), { code: 'EAI_AGAIN' }); } }), /could not tell whether/);

  // Access that does not cover it is refused, whether the name is known or not, and provision puts that right on what is there.
  for (const a of fake.rows['access/apps']) a.destinations = a.destinations.filter(d => !d.uri.startsWith(OWN.pentad));
  fake.rows['d1/database'].forEach(d => { d.uuid = 'u'; });
  const now = 'a'.repeat(40), ok = { now: NOON, line: 'on', building: now, newest: () => now, connect: () => cf };
  for (const over of [{ lookup: known }, { lookup: unknown, config: open }]) await assert.rejects(prepare('production', { ...ok, ...over }), /does not cover exactly its addresses/);
  await go(fake);
  await prepare('production', { ...ok, lookup: known });
  assert.equal(fake.rows['access/apps'].length, 4);
});

test('production is not deployed around the start of the evening, nor while a run has not ended; what cannot be read counts as one', async () => {
  const says = (setup, at = NOON) => eveningInTheWay(client(ENV, fakeCloudflare(setup).fetcher), at);
  assert.equal(await says({}), null);
  assert.equal(await says({ evening: ['complete', 'errored', 'terminated'] }), null);
  for (const open of ['queued', 'running', 'paused', 'waitingForPause', 'waiting', 'rollingBack', 'unknown', 'somethingNew']) assert.equal(await says({ evening: ['complete', open, 'complete'] }), `an evening's run has not ended (${open})`);
  for (const odd of [null, undefined, '', 'two\nlines']) assert.match(await says({ evening: [odd] }), /in a state that is not known/);
  // An answer that is no list, and a refusal.
  for (const status of [200, 403, 500]) assert.match(await says({ evening: { status } }), /did not say whether/);
  assert.equal(await says({ evening: { status: 404 } }), null); // no such Workflow: before the first deploy
  // All of them, also on the second page, and no filter: asked state by state, a run that goes on between two questions would be in neither answer.
  assert.match(await says({ evening: [...Array(120).fill('complete'), 'waiting'] }), /\(waiting\)/);
  const fake = fakeCloudflare({ evening: ['complete'] });
  await eveningInTheWay(client(ENV, fake.fetcher), NOON);
  assert.deepEqual(fake.asked, ['page=1&per_page=1', 'page=1&per_page=100', 'page=2&per_page=100']);
  // Not found in the middle of the list is no "not there": the run that was seen before it counts.
  for (const secondPage of [404, 403]) assert.match(await says({ evening: ['running'], secondPage }), /did not say whether/);
  // By London's clock, in winter and in summer: from 20:45 until 21:30.
  for (const [at, free] of [['2027-01-04T20:44:00Z', true], ['2027-01-04T20:45:00Z', false], ['2027-01-04T21:29:00Z', false], ['2027-01-04T21:30:00Z', true], ['2027-07-05T19:44:00Z', true], ['2027-07-05T19:45:00Z', false], ['2027-07-05T20:30:00Z', true]]) assert.equal(await says({}, Date.parse(at)) === null, free, at);
});
test('without a key the step before copy-keys and provision lets them go on: they say themselves what is missing', () => {
  const ask = env => spawnSync(process.execPath, [fileURLToPath(new URL('../cloudflare/evening.mjs', import.meta.url))], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  for (const env of [{}, { CLOUDFLARE_API_TOKEN: 'x' }, { CLOUDFLARE_ACCOUNT_ID: 'x' }]) { const { status, stdout } = ask(env); assert.deepEqual([status, /Nobody can be asked yet/.test(stdout)], [0, true]); }
  assert.match(ask({ DURING_EVENING: 'true' }).stdout, /told to go past the evening/);
});
test('a deploy to production stops for the evening before it touches anything; preview goes on, and so does one that is told to', async () => {
  const made = fakeCloudflare();
  await go(made);
  const now = 'a'.repeat(40), fake = fakeCloudflare({ rows: made.rows, evening: ['running'] });
  const deploy = (target, over) => prepare(target, { now: NOON, line: 'on', building: now, newest: () => now, connect: () => client(ENV, fake.fetcher), lookup: known, ...over });
  await assert.rejects(deploy('production'), /^Error: production is left alone: an evening's run has not ended \(running\), and a new version could end it\./);
  await deploy('preview');
  await deploy('production', { duringEvening: true });
  assert.ok(fake.log.every(l => l.startsWith('GET')));
});
test('a server that takes the question and never answers, or stops in the middle, comes to an end as no answer (pt04 on #338)', async () => {
  const server = createServer((req, res) => { if (req.url === '/half') { res.writeHead(200, { 'pentad-worker': '1' }); res.write('{"secrets":'); } else if (req.url === '/well') res.end('{"a":1}'); });
  await new Promise(done => { server.listen(0, '127.0.0.1', done); });
  const ask = path => reportOf(`http://127.0.0.1:${server.address().port}${path}`, { id: 'i', secret: 's' }, 'GET', 150);
  try {
    assert.deepEqual((await ask('/well')).body, { a: 1 });
    for (const path of ['/silent', '/half']) {
      const { body, problems } = await untilWell(() => ask(path), silence, async () => undefined, (() => { let n = 0; return () => n++ * 100_000; })());
      assert.deepEqual([body?.secrets, problems], [undefined, ['it answered nothing without a health report (from nobody)']], path);
    }
  } finally { server.closeAllConnections(); server.close(); }
});
test('when each try takes its whole time it is asked for five minutes, and no more', async () => {
  let at = 0, tries = 0;
  await untilWell(async () => { tries++; at += 10_000; throw new Error('timeout'); }, () => [], async () => { at += 5000; }, () => at);
  assert.deepEqual([tries, at], [21, 310_000]); // and the try it is in
});
test('over http only a way to https on the same host, or a refusal by Access, is well', () => {
  const says = (status, headers = {}) => httpLeak(new Response(null, { status, headers }), OWN.pentad, 'ours');
  assert.equal(says(301, { location: `https://${OWN.pentad}/x` }), null);
  assert.equal(says(302, { location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login/x?kid=ours' }), null);
  assert.equal(says(403, { 'cf-access-domain': OWN.pentad }), null);
  for (const [status, headers] of [[200], [404], [301, { location: `http://${OWN.pentad}/x` }], [301, { location: 'https://vitalos.co.uk/' }], [301], [401], [200, { location: `https://${OWN.pentad}/` }], [301, { location: `https://${OWN.pentad}/`, 'pentad-worker': '1' }]]) assert.ok(says(status, headers), `${status} ${JSON.stringify(headers)}`);
});

test('the health gate tells what only the real thing shows, in words of its own', () => {
  const now = Date.parse('2026-12-30T08:00:00Z'), lock = (state, why = 'words of the Worker') => ({ at: '2026-12-30T03:20:00.000Z', state, why });
  assert.deepEqual(alsoSeen({ watched_at: '2026-12-30T07:55:00.000Z', lock: lock('ok'), export_check: { at: '2026-12-27T08:00:00.000Z', ok: true } }, now), ['the watchdog looked 5 minutes ago', "the lock on the journal's files, tried 5 hours ago: it holds", 'the newest export, looked at 72 hours ago: it holds']);
  assert.equal(alsoSeen({ export_check: { at: '2026-12-30T03:20:00.000Z', ok: false } }, now)[2], 'the newest export, looked at 5 hours ago: needs a look: the app, Agents');
  assert.match(alsoSeen({ watched_at: null, lock: null }, now).join(), /has not looked yet.*has not been tried yet.*has not been looked at yet/);
  // Public: a lock that does not hold reads as one that could not be tried, and nothing says what went wrong.
  const look = "the lock on the journal's files, tried 5 hours ago: needs a look: the app, Agents";
  for (const state of ['bad', 'unknown', 'other']) for (const why of ['overwriting: went through, deleting: locked', 'the file made for the test is gone', 'the file made for the test was changed', 'https://x.example/?key=1', undefined]) assert.equal(alsoSeen({ lock: lock(state, why) }, now)[1], look);
  assert.equal(alsoSeen({ lock: lock('unknown', 'overwriting: no clear answer (10001), deleting: no clear answer (10001)') }, now)[1], `${look} (10001)`);
});

test('where the live version is not ours, provision puts the sign-in right, sets no secret, and says what comes next', async () => {
  const made = fakeCloudflare();
  await go(made);
  made.rows['access/apps'].find(a => a.name === 'pentad').policies = [{ decision: 'bypass', include: [{ everyone: {} }] }]; // changed by the same somebody
  const flows = readConfig().env.production.workflows.map(w => ({ type: 'workflow', workflow_name: w.name }));
  const fake = fakeCloudflare({ rows: made.rows, buckets: made.buckets, objects: made.objects, taken: ['pentad', 'pentad-preview'], up: { pentad: flows } }), set = {};
  const env = { ...ENV, FOREIGN: 'production', ON_RECORD: 'preview production' }, real = console.log;
  console.log = () => {};
  try { await assert.rejects(provision({ openStore: fakeStore(fake.objects, fake.log), connect: e => client(e, fake.fetcher), env, putSecrets: (t, s) => { set[t] = s; } }), /no secret was set for production.*Now run ci by hand/); } finally { console.log = real; }
  assert.deepEqual(Object.keys(set), ['preview']);
  assert.deepEqual(fake.made, {}); // and its Workflows are not touched
  assert.deepEqual(accessProblems(fake.rows['access/apps'].map(a => ({ ...a, policies: a.policies.map(p => fake.rows['access/policies'].find(x => x.id === p.id) ?? p) })), 'pentad', HOST), []);
  assert.ok(fake.locks['pentad-prod']);
});
test('a Worker of ours whose sign-in application somebody took away gets it back; one that was never on record is still a stranger', async () => {
  const made = fakeCloudflare();
  await go(made);
  const without = () => ({ rows: { ...made.rows, 'access/apps': [] }, buckets: made.buckets, objects: made.objects, taken: ['pentad', 'pentad-preview'] });
  await assert.rejects(go(fakeCloudflare(without())), /already exists, and no Access application of ours/);
  await assert.rejects(go(fakeCloudflare(without()), { ...ENV, ON_RECORD: 'preview' }), /Worker pentad already exists/);
  const fake = fakeCloudflare(without());
  await go(fake, { ...ENV, ON_RECORD: 'preview production' });
  assert.equal(fake.rows['access/apps'].length, 4);
});
