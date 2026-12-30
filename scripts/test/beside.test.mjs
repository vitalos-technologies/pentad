// What else in the Cloudflare account could answer in our place or reach what is ours (../cloudflare/beside.mjs), against a stand-in for Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addressesAreOurs, nobodyElseHolds, nothingBeside } from '../cloudflare/beside.mjs';
import { account } from './account.mjs';

const holds = (...bindings) => account({ settings: { theirs: { bindings } } });
const live = (...bindings) => ({ deployments: { theirs: { deployments: [{ versions: [{ version_id: 'v', percentage: 100 }] }, { versions: [{ version_id: 'before' }] }] } }, versions: { v: { resources: { bindings } } } });
const HOST = 'pentad.vitalos.co.uk', domain = (hostname, service, over = {}) => ({ id: hostname, hostname, service, zone_id: 'zone', previews_enabled: false, ...over });

test('an account with other Workers, databases, domains and routes that have nothing to do with ours is well', async () => {
  assert.equal(await nothingBeside(account()), true);
  assert.equal(await nothingBeside(holds({ type: 'd1', database_id: 'id-of-theirs' }, { type: 'r2_bucket', bucket_name: 'pentad-prod-copy' }, { type: 'workflow', workflow_name: 'theirs' }, { type: 'plain_text', text: 'pentad' }, { type: 'service', service: 'x' })), true);
});

for (const [what, binding] of [
  ['production\'s database', { type: 'd1', database_id: 'id-of-pentad-prod' }], ['preview\'s database, as Cloudflare wrote it before', { type: 'd1', id: 'id-of-pentad-preview' }],
  ['our bucket', { type: 'r2_bucket', bucket_name: 'pentad-prod' }], ['a Workflow of ours', { type: 'workflow', workflow_name: 'pentad-daily-run', script_name: 'pentad' }],
]) test(`another Worker that holds ${what} is found, in its newest version and in one that is live and older`, async () => {
  assert.equal(await nobodyElseHolds(holds(binding)), false);
  assert.equal(await nobodyElseHolds(account(live(binding))), false);
});

test('what our own two hold is theirs to hold, and a Worker taken away meanwhile holds nothing', async () => {
  const own = { type: 'd1', database_id: 'id-of-pentad-prod' };
  assert.equal(await nobodyElseHolds(account({ settings: { pentad: { bindings: [own] }, theirs: 404 } })), true);
  assert.equal(await nobodyElseHolds(account({ deployments: { theirs: 404 } })), true); // one that was never put live
});

for (const [what, over] of [
  ['our address leads to another Worker', { domains: [domain(HOST, 'theirs')] }], ['our address is there no more', { domains: [] }], ['a second address leads to our Worker', { domains: [domain(HOST, 'pentad'), domain('other.vitalos.co.uk', 'pentad')] }],
  ['an address of its own leads to preview', { domains: [domain(HOST, 'pentad'), domain('p.vitalos.co.uk', 'pentad-preview')] }], ['its previews are open', { domains: [domain(HOST, 'pentad', { previews_enabled: true })] }],
  ...[`${HOST}/*`, `${HOST}/api/health`, `https://${HOST}/*`, '*vitalos.co.uk/*', '*.vitalos.co.uk/x', 'PENTAD.vitalos.co.uk*', '*/*'].map(pattern => [`a route ${pattern} leads to another Worker`, { routes: [{ id: 'r', pattern, script: 'theirs' }] }]),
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
  for (const p of ['workers/scripts', 'workers/scripts/theirs/settings', 'workers/scripts/theirs/deployments', 'd1/database', 'workers/domains', 'zones/zone/workers/routes']) {
    assert.equal(await nothingBeside(account({ refuse: { [p]: 403 } })), 'refused', p);
    assert.equal(await nothingBeside(account({ refuse: { [p]: 429 } })), 'unread', p);
  }
  assert.equal(await nothingBeside(account({ refuse: { 'workers/domains': 403 }, settings: { theirs: { bindings: [{ type: 'r2_bucket', bucket_name: 'pentad-prod' }] } } })), false);
  // An answer with something missing: a Worker without its bindings, a list without our own in it, a database without its id.
  for (const over of [{ settings: { theirs: {} } }, { workers: ['theirs', 'pentad'] }, { databases: [{ name: 'pentad-prod', uuid: 'x' }] }, { databases: ['pentad-prod', 'pentad-preview'].map(name => ({ id: name, name })) }]) assert.equal(await nothingBeside(account(over)), 'unread', JSON.stringify(over));
});

test('it only reads', async () => {
  const cf = account();
  await nothingBeside(cf);
  assert.ok(cf.asked.length > 6 && cf.asked.every(([method]) => method === 'GET'));
});
