// What else in the Cloudflare account could answer in our place or reach what is ours (../cloudflare/beside.mjs), against a stand-in for Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addressesAreOurs, nobodyElseHolds, nothingBeside } from '../cloudflare/beside.mjs';
import { account, answerOf } from './account.mjs';

/** Another project's Worker with these versions, the newest first; each is its list of bindings. */
const theirs = (...lists) => account({ versions: { theirs: lists.map((bindings, k) => ({ id: `v${k}`, bindings })) } });
const holds = (...bindings) => theirs(bindings), PLAIN = [{ type: 'plain_text', text: 'x' }];
const HOST = 'pentad.vitalos.co.uk', domain = (hostname, service, over = {}) => ({ id: hostname, hostname, service, zone_id: 'zone', previews_enabled: false, ...over });

test('an account with other Workers, databases, domains and routes that have nothing to do with ours is well', async () => {
  assert.equal(await nothingBeside(account()), true);
  assert.equal(await nothingBeside(holds({ type: 'd1', database_id: 'id-of-theirs' }, { type: 'r2_bucket', bucket_name: 'pentad-prod-copy' }, { type: 'workflow', workflow_name: 'theirs' }, { type: 'plain_text', text: 'pentad' }, { type: 'service', service: 'x' })), true);
});

for (const [what, binding] of [
  ['production\'s database', { type: 'd1', database_id: 'id-of-pentad-prod' }], ['preview\'s database, as Cloudflare wrote it before', { type: 'd1', id: 'id-of-pentad-preview' }],
  ['our bucket', { type: 'r2_bucket', bucket_name: 'pentad-prod' }], ['a Workflow of ours', { type: 'workflow', workflow_name: 'pentad-daily-run', script_name: 'pentad' }],
  ['a line to our Worker', { type: 'service', service: 'pentad' }],
]) test(`another Worker that holds ${what} is found, in its newest version and in any older one, live or not`, async () => {
  assert.equal(await nobodyElseHolds(holds(binding)), false);
  assert.equal(await nobodyElseHolds(theirs(PLAIN, PLAIN, [binding])), false);
  assert.equal(await nobodyElseHolds(theirs(...Array(120).fill(PLAIN), [binding])), false); // on the second page
});

test('a Worker taken away meanwhile holds nothing, and a version without a list holds nothing while another one shows its own', async () => {
  assert.equal(await nobodyElseHolds(account({ versions: { theirs: 404 } })), true);
  assert.equal(await nobodyElseHolds(theirs(undefined, PLAIN)), true);
});

test('the look proves itself on our own two each time: what it does not find there it could not find elsewhere', async () => {
  const own = answerOf('workers/workers/pentad/versions')[0].bindings;
  for (const bindings of [undefined, [], own.slice(1), own.slice(0, 2), [own[0], own[2]], own.map(b => ({ ...b, database_id: undefined, database: b.database_id })), own.map(b => ({ ...b, database_id: 'id-of-pentad-preview' }))]) {
    assert.equal(await nothingBeside(account({ versions: { pentad: [{ id: 'v', bindings }] } })), 'unread', JSON.stringify(bindings));
  }
  assert.equal(await nothingBeside(account({ versions: { 'pentad-preview': [{ id: 'v', resources: { bindings: own } }] } })), 'unread'); // one level off
  // An older version of ours that held less changes nothing.
  assert.equal(await nothingBeside(account({ versions: { pentad: [{ id: 'v2', bindings: own }, { id: 'v1', bindings: [] }] } })), true);
});

for (const [what, over] of [
  ['our address leads to another Worker', { domains: [domain(HOST, 'theirs')] }], ['our address is there no more', { domains: [] }], ['a second address leads to our Worker', { domains: [domain(HOST, 'pentad'), domain('other.vitalos.co.uk', 'pentad')] }],
  ['an address of its own leads to preview', { domains: [domain(HOST, 'pentad'), domain('p.vitalos.co.uk', 'pentad-preview')] }], ['its previews are open', { domains: [domain(HOST, 'pentad', { previews_enabled: true })] }],
  ...[`${HOST}/*`, `${HOST}/api/health`, `https://${HOST}/*`, '*vitalos.co.uk/*', '*.vitalos.co.uk/x', 'PENTAD.vitalos.co.uk*', '*/*'].map(pattern => [`a route ${pattern} leads to another Worker`, { routes: [{ id: 'r', pattern, script: 'theirs' }] }]),
  ...['x.vitalos.co.uk/*:pentad', 'x.vitalos.co.uk/*:pentad-preview', '*vitalos.co.uk/*:pentad', `${HOST}/*:pentad-preview`].map(r => [`a route ${r.replace(':', ' leads to ')}`, { routes: [{ id: 'r', pattern: r.split(':')[0], script: r.split(':')[1] }] }]),
  ['a route leads past every Worker', { routes: [{ id: 'r', pattern: `${HOST}/*` }] }],
]) test(`found: ${what}`, async () => {
  assert.equal(await addressesAreOurs(account(over)), false);
  assert.equal(await nothingBeside(account(over)), false);
});

test('a route to our own Worker, and routes of other addresses, are well', async () => {
  const routes = [`${HOST}/*:pentad`, 'vitalos.co.uk/*:theirs', 'www.vitalos.co.uk/pentad.vitalos.co.uk:theirs', '*.pentad.vitalos.co.uk/*:theirs', 'pentadxvitalos.co.uk/*:theirs'].map((r, id) => { const [pattern, script] = r.split(':'); return { id, pattern, script }; });
  assert.equal(await addressesAreOurs(account({ routes })), true);
});

test('what could not be read is never taken for good, and a find counts more than it', async () => {
  for (const p of ['workers/workers', 'workers/workers/pentad/versions', 'workers/workers/theirs/versions', 'd1/database', 'workers/domains', 'zones/zone/workers/routes']) {
    assert.equal(await nothingBeside(account({ refuse: { [p]: 403 } })), 'refused', p);
    assert.equal(await nothingBeside(account({ refuse: { [p]: 429 } })), 'unread', p);
  }
  assert.equal(await nothingBeside(account({ refuse: { 'workers/domains': 403 }, versions: { theirs: [{ id: 'v', bindings: [{ type: 'r2_bucket', bucket_name: 'pentad-prod' }] }] } })), false);
  // An answer with something missing: no list in any version of another Worker, something else in its place, a list without our own in it, a database without its id.
  for (const over of [{ versions: { theirs: [{ id: 'v' }, { id: 'w' }] } }, { versions: { theirs: [{ id: 'v', bindings: {} }] } }, { workers: ['theirs', 'pentad'] }, { workers: ['pentad', 'pentad-preview', 'theirs', undefined] }, { databases: [{ name: 'pentad-prod', uuid: 'id-of-pentad-prod' }] }, { databases: ['pentad-prod', 'pentad-preview'].map(name => ({ id: name, name })) }]) assert.equal(await nothingBeside(account(over)), 'unread', JSON.stringify(over));
});

test('it only reads', async () => {
  const cf = account();
  await nothingBeside(cf);
  assert.ok(cf.asked.length > 6 && cf.asked.every(([method]) => method === 'GET'));
});
