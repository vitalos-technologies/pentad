// The hourly look whether the live version is ours (../cloudflare/live.mjs), against a stand-in for Cloudflare and for GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { client, readConfig } from '../cloudflare/lib.mjs';
import { FIRST_RECORD, before, busy, hashOf, isOnMain, look, lookTwice, ours, records, stale, wasOurs } from '../cloudflare/live.mjs';

const REPO = 'acme/pentad', EMAIL = 'someone@example.invalid', ID = { preview: 'version-of-preview', production: 'version-of-production' };
const run = (over = {}) => ({ path: '.github/workflows/ci.yml', event: 'push', head_branch: 'main', repository: { full_name: REPO }, head_repository: { full_name: REPO }, ...over });
const record = (target, id, over = {}) => ({ name: `live-${target}-${hashOf(id)}`, created_at: '2026-12-29T17:00:00Z', expired: false, run: run(), ...over });
const both = () => [record('preview', ID.preview), record('production', ID.production)];
/** GitHub: a list of artifacts, each with the run it came from. */
const github = list => async p => {
  const id = /^runs\/(\d+)$/.exec(p)?.[1];
  return id ? list[id].run : { artifacts: p.endsWith('page=1') ? list.map((a, k) => ({ ...a, workflow_run: { id: k } })) : [] };
};
const crons = readConfig().triggers.crons;
/** Cloudflare as it should be, with what `over` changes for production. */
const cloudflare = (over = {}, refuse = []) => client({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) }, async url => {
  const [, worker, what] = /scripts\/([^/]+)\/(\w+)$/.exec(url), production = worker === 'pentad';
  if (refuse.includes(what)) return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: EMAIL }] }), { status: 403 });
  const answers = {
    deployments: { deployments: [{ author_email: EMAIL, versions: [{ version_id: production ? ID.production : ID.preview, percentage: 100 }] }, { versions: [{ version_id: 'older', percentage: 100 }] }] },
    settings: { tail_consumers: null, logpush: false }, subdomain: { enabled: !production, previews_enabled: false }, schedules: { schedules: [...crons].reverse().map(cron => ({ cron })) },
  };
  return Response.json({ success: true, result: (production && over[what]) || answers[what] });
});
const see = (cf, list = both()) => look({ cf, gh: github(list), repository: REPO });

test('ours in both places: every line says so, and nothing of the answer is in it', async () => {
  const { said, foreign, bad } = await see(cloudflare());
  assert.deepEqual([foreign, bad, said.length], [false, false, 8]);
  assert.deepEqual(said.filter(l => /live version/.test(l)), ['preview: the live version is ours', 'production: the live version is ours']);
  assert.ok(said.every(l => /: the live version is ours$|: as in the repository$/.test(l)));
});

const versions = (...list) => ({ deployments: { deployments: [{ author_email: EMAIL, versions: list.map(([version_id, percentage]) => ({ version_id, percentage })) }] } });
for (const [what, over] of [
  ['another version', versions(['a-copy-with-our-BUILD', 100])], ['two versions at once', versions([ID.production, 50], ['x', 50])], ['ours for a part of the traffic', versions([ID.production, 90])], ['no version at all', { deployments: { deployments: [] } }],
  ['somebody who reads its log', { settings: { tail_consumers: [{ service: 'x' }], logpush: false } }], ['its log sent on', { settings: { logpush: true } }],
  ["Cloudflare's address open again", { subdomain: { enabled: true, previews_enabled: false } }], ['previews open', { subdomain: { enabled: false, previews_enabled: true } }],
  ['a timer too many', { schedules: { schedules: [...crons, '0 0 * * *'].map(cron => ({ cron })) } }], ['a timer too few', { schedules: { schedules: crons.slice(1).map(cron => ({ cron })) } }],
]) test(`not ours: ${what}`, async () => {
  const { said, foreign, bad } = await see(cloudflare(over));
  assert.deepEqual([foreign, bad], [true, true]);
  assert.equal(said.filter(l => /not the one we deployed|not as in the repository/.test(l)).length, 1);
  assert.ok(said.every(l => !l.includes('@') && !/[0-9a-f]{16}|version-of|copy/.test(l)));
});

test('no record is red and never good, and so is an answer that could not be read; neither is called foreign', async () => {
  for (const list of [[], [both()[0]], [both()[0], record('production', ID.production, { expired: true })]]) {
    const { said, foreign, bad } = await see(cloudflare(), list);
    assert.deepEqual([foreign, bad], [false, true]);
    assert.match(said.join(), /production: the live version has no record on GitHub/);
  }
  const refused = await see(cloudflare({}, ['deployments']));
  assert.deepEqual([refused.foreign, refused.bad], [false, true]);
  assert.match(refused.said.join(), /could not be read/);
  assert.ok(!refused.said.join().includes(EMAIL));
  const down = await look({ cf: cloudflare(), gh: async () => { throw new Error('503'); }, repository: REPO });
  assert.deepEqual([down.foreign, down.bad], [false, true]);
  // A setting this token may not read is said, and is no fault of the version.
  const closed = await see(cloudflare({}, ['schedules']));
  assert.equal(closed.bad, false);
  assert.equal(closed.said.filter(l => l.endsWith('not looked at, the token may not read it')).length, 2);
});

test('a record counts only from our own workflows on main, never from a pull request, a fork or another branch', async () => {
  assert.equal(ours(run(), REPO), true);
  for (const f of ['provision.yml', 'rollback.yml']) assert.equal(ours(run({ path: `.github/workflows/${f}`, event: 'workflow_dispatch' }), REPO), true);
  const forged = [{ event: 'pull_request' }, { event: 'pull_request_target' }, { event: 'schedule' }, { head_branch: 'theirs' }, { head_repository: { full_name: 'mallory/pentad' } }, { head_repository: null }, { repository: { full_name: 'mallory/pentad' } }, { path: '.github/workflows/other.yml' }, { path: 'x/.github/workflows/ci.yml' }];
  for (const over of forged) {
    assert.equal(ours(run(over), REPO), false, JSON.stringify(over));
    // Newer than ours and for the version that is live: still passed over.
    const list = [record('production', 'theirs', { created_at: '2026-12-29T18:00:00Z', run: run(over) }), ...both()];
    assert.equal((await records(github(list), REPO)).production, hashOf(ID.production));
    assert.equal((await see(cloudflare(versions(['theirs', 100])), list)).foreign, true);
  }
  // The newest of ours counts, in whatever order they are listed.
  const later = [...both(), record('production', 'the next one', { created_at: '2026-12-29T19:00:00Z' })];
  assert.equal((await records(github(later), REPO)).production, hashOf('the next one'));
});

test('a deploy in the middle is waited for, and one more look comes after five minutes', async () => {
  const tries = async (looks, busyFor) => {
    let n = 0, waits = 0; const paused = [];
    const seen = await lookTwice(async () => ({ bad: looks[Math.min(n++, looks.length - 1)] }), async () => waits++ < busyFor, async m => { paused.push(m); });
    return [seen.bad, paused];
  };
  assert.deepEqual(await tries([false], 9), [false, []]);
  assert.deepEqual(await tries([true, true, false], 9), [false, [1, 1]]);
  assert.deepEqual(await tries([true, false], 0), [false, [5]]);
  assert.deepEqual(await tries([true], 2), [true, [1, 1, 5]]);
  assert.equal((await tries([true], Infinity))[1].length, 41); // and not for ever
  const gh = runs => async p => { assert.match(p, /^runs\?branch=main&status=\w+&/); return { workflow_runs: p.includes('in_progress') ? runs : [] }; };
  assert.deepEqual([await busy(gh([])), await busy(gh([{ path: '.github/workflows/gate.yml' }])), await busy(gh([{ path: '.github/workflows/rollback.yml' }]))], [false, false, true]);
});

test('a look that has stopped is noticed after six hours', () => {
  const now = Date.parse('2026-12-30T03:17:00Z'), at = updated_at => ({ updated_at });
  assert.equal(stale([at('2026-12-29T21:17:00Z')], now), null);
  for (const runs of [[], [at('2026-12-29T21:16:59Z')]]) assert.match(stale(runs, now), /has not finished in the last six hours/);
});

test("Wrangler's word is taken after its last try, and nothing of the file is printed", () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'said-')), file = path.join(dir, 'said'), out = path.join(dir, 'out');
  const go = lines => { writeFileSync(file, lines.map(l => `${JSON.stringify(l)}\n`).join('')); writeFileSync(out, ''); return spawnSync(process.execPath, [new URL('../cloudflare/wrote_down.mjs', import.meta.url).pathname, 'production', file], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: out } }); };
  try {
    const well = go([{ type: 'wrangler-session' }, { type: 'deploy', version_id: 'first' }, { type: 'deploy', version_id: 'second', targets: ['https://private.example'] }]);
    assert.deepEqual([well.status, well.stdout, readFileSync(out, 'utf8')], [0, 'production: the version is on record\n', `live-production=live-production-${hashOf('second')}\n`]);
    for (const lines of [[], [{ type: 'deploy', version_id: null }]]) { const no = go(lines); assert.deepEqual([no.status, readFileSync(out, 'utf8')], [1, '']); assert.match(no.stdout, /did not say which version/); }
  } finally { rmSync(dir, { recursive: true }); }
  assert.match(execFileSync('cat', [new URL('../cloudflare/deploy.sh', import.meta.url).pathname], { encoding: 'utf8' }), /WRANGLER_OUTPUT_FILE_PATH="\$SAID" wrangler deploy/);
});

test('before new secrets are set, a version that is not ours stops everything; a first set-up goes on and records nothing', async () => {
  const known = { preview: hashOf(ID.preview), production: hashOf(ID.production) };
  assert.deepEqual((({ well, foreign }) => [well, foreign])(await before(cloudflare(), known)), [['preview', 'production'], false]);
  const theirs = await before(cloudflare(versions(['theirs', 100])), known);
  assert.deepEqual([theirs.well, theirs.foreign], [['preview'], true]);
  for (const list of [versions([ID.production, 50], ['x', 50]), { deployments: { deployments: [] } }]) assert.equal((await before(cloudflare(list), known)).foreign, true);
  assert.deepEqual((({ well, foreign }) => [well, foreign])(await before(cloudflare(), { preview: null, production: null })), [[], false]);
  assert.deepEqual((({ well, foreign }) => [well, foreign])(await before(cloudflare({}, ['deployments']), known)), [[], false]); // a token without the right: provision tells it
  const down = client({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) }, async () => new Response('{}', { status: 500 }));
  await assert.rejects(before(down, known), /HTTP 500/);
  const none = client({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) }, async () => new Response('{}', { status: 404 }));
  assert.equal((await before(none, { preview: null, production: null })).foreign, false); // no Worker yet
});

test('a version was ours when it is on record; from before the first record its commit has to be on main, and never later', async () => {
  const early = new Date(Date.parse(FIRST_RECORD) - 1000).toISOString(), late = FIRST_RECORD, build = 'b'.repeat(40);
  const says = (list, main = true) => wasOurs({ gh: github(list), repository: REPO, onMain: async b => { assert.equal(b, build); return main; } });
  const v = (id, at) => ({ id, build, at });
  assert.equal(await says(both(), false)('production', v(ID.production, late)), true);
  assert.equal(await says([...both(), record('production', 'older', { created_at: '2026-12-01T00:00:00Z' })], false)('production', v('older', late)), true); // not only the newest
  assert.equal(await says(both())('production', v(ID.preview, late)), false); // the other environment's
  assert.equal(await says([record('production', 'theirs', { run: run({ event: 'pull_request' }) })])('production', v('theirs', late)), false);
  assert.deepEqual([await says([])('production', v('x', early)), await says([], false)('production', v('x', early)), await says([])('production', v('x', late)), await says([])('production', v('x', undefined))], [true, false, false, false]);
  const compare = status => async p => { assert.equal(p, `${build}...main`); if (typeof status === 'number') throw new Error(`GitHub answered ${status}`); return { status }; };
  assert.deepEqual([await isOnMain(compare('ahead'))(build), await isOnMain(compare('identical'))(build), await isOnMain(compare('diverged'))(build), await isOnMain(compare('behind'))(build), await isOnMain(compare(404))(build)], [true, true, false, false, false]);
  await assert.rejects(isOnMain(compare(503))(build), /503/);
});
