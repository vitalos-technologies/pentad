// The hourly look whether the live version is ours (../cloudflare/live.mjs), against a stand-in for Cloudflare and for GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { client, readConfig } from '../cloudflare/lib.mjs';
import { answerOf } from './account.mjs';
import { FIRST_RECORD, NIGHT, allOurs, before, busy, hashOf, isOnMain, lastLooks, look, lookTwice, madeBeside, ours, records, sameCode, since, stale, wasOurs } from '../cloudflare/live.mjs';

const REPO = 'acme/pentad', EMAIL = 'someone@example.invalid', ID = { preview: 'version-of-preview', production: 'version-of-production' };
const run = (over = {}) => ({ path: '.github/workflows/ci.yml', event: 'push', head_branch: 'main', repository: { full_name: REPO }, head_repository: { full_name: REPO }, ...over });
const record = (target, id, over = {}) => ({ name: `live-${target}-${hashOf(id)}`, created_at: '2026-12-29T17:00:00Z', expired: false, run: run(), ...over });
const both = () => [record('preview', ID.preview), record('production', ID.production)];
/** When the last look that ended well began, and a deployment before and after it. */
const LAST = '2026-12-29T16:00:00Z', EARLIER = '2026-12-29T15:00:00Z', SINCE = '2026-12-29T16:30:00Z';
/** GitHub: a list of artifacts, each with the run it came from, and the looks there were. */
const aLook = (created_at, over = {}) => ({ ...run({ path: '.github/workflows/live-version.yml', event: 'schedule' }), created_at, updated_at: created_at, conclusion: 'success', ...over });
/** GitHub's list of runs, with what it can be asked to leave out. */
const listOf = (p, runs) => { const q = new URLSearchParams(p.split('?')[1]); return { workflow_runs: runs.filter(r => (!q.get('event') || r.event === q.get('event')) && (!q.get('status') || r.conclusion === q.get('status')) && r.head_branch === q.get('branch')).slice(0, Number(q.get('per_page'))) }; };
const github = (list, last = LAST, more = []) => async p => {
  if (p.startsWith('workflows/live-version.yml/runs?')) return listOf(p, [...more, ...(last ? [aLook(last)] : [])]);
  const id = /^runs\/(\d+)$/.exec(p)?.[1];
  return id ? list[id].run : { artifacts: p.endsWith('page=1') ? list.map((a, k) => ({ ...a, workflow_run: { id: k } })) : [] };
};
const OLDER = { id: 'd1', created_on: EARLIER, versions: [{ version_id: 'older', percentage: 100 }] };
const crons = readConfig().triggers.crons;
/** Cloudflare as it should be, with what `over` changes for production. */
const cloudflare = (over = {}, refuse = []) => client({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) }, async url => {
  const around = url.replace(/^.*?\/v4\/(accounts\/a{32}\/)?/, '').split('?')[0];
  if (/^(workers\/(scripts|domains)|d1\/database|zones\/.*)$|\/theirs\//.test(around)) { const answer = answerOf(around, over.around); return typeof answer === 'number' ? new Response('{}', { status: answer }) : Response.json({ success: true, result: answer }); }
  const [, version] = /\/versions\/([\w-]+)$/.exec(url) ?? [];
  if (version) return Response.json({ success: true, result: { author_email: EMAIL, resources: { script: { etag: over.etag ?? 'the code' } } } });
  const [, worker, what] = /scripts\/([^/]+)\/(\w+)(?:\?page=\d+&per_page=100)?$/.exec(url), production = worker === 'pentad';
  if (refuse.includes(what)) return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: EMAIL }] }), { status: 403 });
  const answers = {
    deployments: { deployments: [{ id: 'd2', created_on: SINCE, author_email: EMAIL, versions: [{ version_id: production ? ID.production : ID.preview, percentage: 100 }] }, OLDER] },
    settings: { tail_consumers: null, logpush: false }, subdomain: { enabled: !production, previews_enabled: false }, schedules: { schedules: [...crons].reverse().map(cron => ({ cron })) },
  };
  return Response.json({ success: true, result: (production && over[what]) || answers[what] });
});
const see = (cf, list = both()) => look({ cf, gh: github(list), repository: REPO });

test('ours in both places: every line says so, and nothing of the answer is in it', async () => {
  const { said, foreign, bad } = await see(cloudflare());
  assert.deepEqual([foreign, bad, said.length], [false, false, 11]);
  assert.deepEqual(said.filter(l => /live version/.test(l)), ['preview: the live version is ours', 'production: the live version is ours']);
  assert.ok(said.every(l => /: the live version is ours$|: as in the repository$|: every version since the last good look: ours$|^what could answer in our place: as it should be$/.test(l)));
});
test('what else could answer in our place is told in one fixed sentence: a find is one like any other, and what could not be read is not well', async () => {
  for (const [around, says, foreign, bad] of [
    [{ routes: [{ id: 'r', pattern: '*vitalos.co.uk/*', script: 'theirs' }] }, 'not as it should be', true, true],
    [{ refuse: { 'zones/zone/workers/routes': 403 } }, 'not looked at, the token may not read it', false, true], [{ refuse: { 'workers/domains': 429 } }, 'could not be read', false, true],
  ]) {
    const seen = await see(cloudflare({ around }));
    assert.deepEqual([seen.said.at(-1), seen.foreign, seen.bad, seen.said.length], [`what could answer in our place: ${says}`, foreign, bad, 11]);
    assert.ok(!/theirs|vitalos|zone/.test(seen.said.join()));
  }
});

const versions = (...list) => ({ deployments: { deployments: [{ id: 'd2', created_on: SINCE, author_email: EMAIL, versions: list.map(([version_id, percentage]) => ({ version_id, percentage })) }, OLDER] } });
for (const [what, over] of [
  ['another version', versions(['a-copy-with-our-BUILD', 100])], ['two versions at once', versions([ID.production, 50], ['x', 50])], ['ours for a part of the traffic', versions([ID.production, 90])], ['no version at all', { deployments: { deployments: [] } }],
  ['somebody who reads its log', { settings: { tail_consumers: [{ service: 'x' }], logpush: false } }], ['its log sent on', { settings: { logpush: true } }],
  ['somebody who streams its log', { settings: { streaming_tail_consumers: [{ service: 'x' }] } }], ['its log sent elsewhere', { settings: { observability: { enabled: true, logs: { destinations: ['x'] } } } }], ['its traces sent elsewhere', { settings: { observability: { traces: { destinations: ['x'] } } } }],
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

/** Production's deployments, the newest first: [version, when]. The one that is live is ours unless the list says otherwise. */
const history = (...list) => ({ deployments: { deployments: [...list.map(([version_id, created_on], k) => ({ id: `h${k}`, created_on, versions: [{ version_id, percentage: 100 }] })), OLDER] } });
const at = minute => `2026-12-29T16:${String(minute).padStart(2, '0')}:00Z`;
const line = said => said.find(l => /^production: every version|^production: what was live/.test(l));
test('one that was live since the last good look and is not on record is not ours, also when the one that is live now is', async () => {
  const between = history([ID.production, at(40)], ['theirs', at(30)]);
  const { said, foreign, bad } = await see(cloudflare(between));
  assert.deepEqual([foreign, bad, line(said)], [true, true, 'production: every version since the last good look: not all on record']);
  assert.ok(said.includes('production: the live version is ours'));
  // On record, whoever of ours made it and in whatever order, it is well; from anybody else's run it isn't.
  const kept = (name, over) => [...both(), { ...record('production', 'theirs', over), ...(name && { name }) }];
  assert.equal((await see(cloudflare(between), kept(null, { created_at: '2026-12-29T16:31:00Z' }))).bad, false);
  const made = `made-production-${hashOf('x')}.${hashOf('theirs')}`;
  assert.equal((await see(cloudflare(between), kept(made))).bad, false);
  assert.equal((await see(cloudflare(between), kept(made.replace('production', 'preview')))).foreign, true);
  assert.equal((await see(cloudflare(between), kept(made, { run: run({ event: 'pull_request' }) }))).foreign, true);
  assert.equal((await see(cloudflare(between), kept(made, { expired: true }))).foreign, true);
  // One made beside ours never counts as the one that is live.
  assert.equal((await see(cloudflare(history(['theirs', at(40)])), kept(made))).foreign, true);
  // Two at once were never ours, whatever is on record.
  const split = history([ID.production, at(40)]); split.deployments.deployments.splice(1, 0, { id: 's', created_on: at(35), versions: [{ version_id: ID.production, percentage: 50 }, { version_id: ID.production, percentage: 50 }] });
  assert.equal((await see(cloudflare(split))).foreign, true);
});
test('a version of ours that was put live again by somebody else is noticed, although what they had live between was taken off the list', async () => {
  // Ours at 16:10, its record at 16:11. Somebody else's came at 16:25, ours was put back at 16:30, and theirs was deleted from the list.
  const list = [record('preview', ID.preview), record('production', ID.production, { created_at: at(11) })];
  assert.equal((await see(cloudflare(history([ID.production, at(10)])), list)).bad, false);
  const again = await see(cloudflare(history([ID.production, at(30)], [ID.production, at(10)])), list);
  assert.deepEqual([again.foreign, line(again.said)], [true, 'production: every version since the last good look: not all on record']);
  // Our own way back puts it on record anew.
  assert.equal((await see(cloudflare(history([ID.production, at(30)], [ID.production, at(10)])), [...list, record('production', ID.production, { created_at: at(31) })])).bad, false);
});
test('what was live before the last good look is not asked about again', async () => {
  assert.equal((await see(cloudflare(history([ID.production, at(40)], ['theirs', '2026-12-29T15:59:59Z'])))).bad, false);
  assert.equal((await see(cloudflare(history([ID.production, at(40)], ['theirs', LAST])))).foreign, true); // that very moment counts
});
test('it counts from the newest look that ended well, and a red one after it moves nothing', async () => {
  const between = cloudflare(history([ID.production, at(40)], ['theirs', at(20)]));
  const go = conclusion => look({ cf: between, gh: github(both(), LAST, [aLook(at(30), { conclusion })]), repository: REPO });
  for (const red of ['failure', 'cancelled', 'skipped']) assert.equal((await go(red)).foreign, true, red);
  assert.equal((await go('success')).foreign, false);
});
test('a list that does not reach back that far, or no good look to count from, is red and called no find', async () => {
  const short = history([ID.production, at(40)]); short.deployments.deployments.pop();
  const odd = history([ID.production, 'soon']);
  for (const [cf, last] of [[cloudflare(short), LAST], [cloudflare(odd), LAST], [cloudflare(), null]]) {
    const { said, foreign, bad } = await look({ cf, gh: github(both(), last), repository: REPO });
    assert.deepEqual([foreign, bad, line(said)], [false, true, 'production: every version since the last good look: could not be told']);
  }
});
test('page after page is read, and never without end', async () => {
  const rows = Array.from({ length: 250 }, (_, k) => ({ id: `r${k}`, created_on: new Date(Date.parse(LAST) + (240 - k) * 1000).toISOString(), versions: [] })), asked = [];
  const cf = { request: async (_, p) => { const q = new URLSearchParams(p.split('?')[1]), n = Number(q.get('page')); asked.push(n); return { deployments: rows.slice((n - 1) * 100, n * 100) }; } };
  assert.equal((await since(cf, 'pentad', Date.parse(LAST))).length, 241);
  assert.deepEqual(asked, [1, 2, 3]);
  // One that gives the same page again and again, as an answer without paging would.
  let n = 0;
  assert.equal(await since({ request: async () => { n++; return { deployments: rows.slice(0, 10) }; } }, 'pentad', Date.parse(LAST)), null);
  assert.equal(n, 2);
});
test('on the word of whoever went through it, the look leaves out what was live before, says so, and still looks at what is live', async () => {
  const go = (over, list = both()) => look({ cf: cloudflare(over), gh: github(list), repository: REPO, settled: true });
  const well = await go(history([ID.production, at(40)], ['theirs', at(30)]));
  assert.deepEqual([well.foreign, well.bad, line(well.said)], [false, false, 'production: what was live before now is left out, on the word of whoever started this look']);
  assert.equal((await go(history(['theirs', at(40)]))).foreign, true);
});
test('versions with the same code made beside the one on record go on record with it', async () => {
  const cf = cloudflare(history([ID.production, at(40)], ['beside', at(35)], ['beside', at(34)]));
  assert.deepEqual(await madeBeside(cf, 'pentad', at(33), ID.production, hashOf('the code')), ['beside']);
  assert.deepEqual(await madeBeside(cf, 'pentad', at(33), ID.production, hashOf('other code')), []);
  assert.deepEqual(await madeBeside(cloudflare({}, ['deployments']), 'pentad', at(33), ID.production, hashOf('the code')), []);
  assert.equal(await allOurs({ cf, gh: github(both()), repository: REPO, target: 'production', worker: 'pentad', moment: Date.parse(at(33)) }), false);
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
  const back = run({ path: '.github/workflows/rollback.yml', event: 'workflow_dispatch' });
  assert.deepEqual([await busy(gh([]), REPO), await busy(gh([run({ path: '.github/workflows/gate.yml' })]), REPO), await busy(gh([back]), REPO), await busy(gh([run({ event: 'pull_request', head_repository: { full_name: 'mallory/pentad' } })]), REPO)], [false, false, true, false]);
  // The night's checks deploy nothing, so an alarm doesn't wait for them. A deploy by hand it does wait for, and a merge of any name.
  const ci = (event, display_title) => run({ path: '.github/workflows/ci.yml', event, display_title });
  assert.deepEqual([await busy(gh([ci('workflow_dispatch', NIGHT)]), REPO), await busy(gh([ci('workflow_dispatch', 'ci')]), REPO), await busy(gh([ci('push', NIGHT)]), REPO)], [false, true, true]);
});

test('a look that has stopped, or is red each time, is noticed after six hours', () => {
  const now = Date.parse('2026-12-30T03:17:00Z'), at = (updated_at, conclusion = 'success') => ({ updated_at, conclusion });
  assert.equal(stale([at('2026-12-30T03:00:00Z', 'failure'), at('2026-12-29T21:17:00Z')], now), null);
  for (const runs of [[], [at('2026-12-29T21:16:59Z')], ...['failure', 'cancelled', 'skipped', 'startup_failure', null].map(c => [at('2026-12-30T03:00:00Z', c)])]) assert.match(stale(runs, now), /has not ended well in the last six hours/);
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

test('after more than one try the versions of the others go on record as made, and after none that went through too; those of another commit never', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'made-')), file = path.join(dir, 'said'), out = path.join(dir, 'out'), fake = path.join(dir, 'fake.mjs'), sha = 'c'.repeat(40);
  // Cloudflare: "last" and "try1" are of this deploy, "copied" has its commit's name and other code, "theirs" came between them from elsewhere, "old" was there before.
  writeFileSync(fake, `const rows = [['last', '16:03'], ['copied', '16:02'], ['theirs', '16:02'], ['try1', '16:01'], ['old', '15:00']];
    globalThis.fetch = async url => { const v = /versions\\/(\\w+)$/.exec(url)?.[1]; return Response.json({ success: true, result: v ? { resources: { script: { etag: v === 'copied' ? 'other code' : 'the code' }, bindings: [{ name: 'BUILD', type: 'plain_text', text: v === 'theirs' ? 'd'.repeat(40) : '${sha}' }] } }
      : { deployments: rows.map(([id, t]) => ({ id, created_on: '2026-12-29T' + t + ':00Z', versions: [{ version_id: id, percentage: 100 }] })) } }); };`);
  const go = (lines, status) => { writeFileSync(file, lines.map(l => `${JSON.stringify(l)}\n`).join('')); writeFileSync(out, ''); return spawnSync(process.execPath, ['--import', fake, new URL('../cloudflare/wrote_down.mjs', import.meta.url).pathname, 'production', file, '2026-12-29T16:00:00Z', status], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_OUTPUT: out, BUILD_SHA: sha, CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) } }); };
  try {
    const second = go([{ type: 'deploy', version_id: 'last' }], '0');
    assert.deepEqual([second.status, readFileSync(out, 'utf8')], [0, `live-production=live-production-${hashOf('last')}\nmade-production=made-production-${hashOf('try1')}\n`]);
    const none = go([], '3');
    assert.deepEqual([none.status, readFileSync(out, 'utf8')], [0, `made-production=made-production-${hashOf('last')}.${hashOf('copied')}.${hashOf('try1')}\n`]);
    // GitHub takes the lines that tell it what to hide out of the log. Nothing else may name a version or the account.
    for (const r of [second, none]) {
      const [masks, shown] = [true, false].map(m => r.stdout.split('\n').filter(l => l.startsWith('::add-mask::') === m).join('\n'));
      assert.match(masks, /^::add-mask::a{32}$/m);
      assert.doesNotMatch(shown, /[0-9a-f]{16}|last|try1/);
    }
  } finally { rmSync(dir, { recursive: true }); }
});

test('before new secrets are set: which are ours, with their code, and which are not; a first set-up is neither', async () => {
  const known = { preview: hashOf(ID.preview), production: hashOf(ID.production) }, none = { preview: null, production: null }, code = hashOf('the code');
  const says = async (cf, k = known) => { const { well, foreign, said } = await before(cf, k); assert.ok(!said.join().includes('@')); return [well, foreign]; };
  assert.deepEqual(await says(cloudflare()), [[`preview=${code}`, `production=${code}`], []]);
  for (const list of [versions(['theirs', 100]), versions([ID.production, 50], ['x', 50]), { deployments: { deployments: [] } }]) assert.deepEqual(await says(cloudflare(list)), [[`preview=${code}`], ['production']]);
  assert.deepEqual(await says(cloudflare(), none), [[], []]);
  assert.deepEqual(await says(cloudflare({}, ['deployments'])), [[], []]); // a token without the right: provision tells it
  const answers = status => client({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) }, async () => new Response('{}', { status }));
  await assert.rejects(says(cloudflare({ etag: '' })), /does not say which code is live, so nothing is changed/);
  // Somebody deleted the Worker: a first set-up, although there is a record.
  for (const k of [known, none]) assert.deepEqual(await says(answers(404), k), [[], []]);
  await assert.rejects(before(answers(500), known), /HTTP 500/);
});
test('after provision a version goes on record only with the code it had before', async () => {
  const code = hashOf('the code');
  assert.equal(await sameCode(cloudflare(versions(['with-a-new-secret', 100])), 'pentad', code), 'with-a-new-secret');
  assert.equal(await sameCode(cloudflare({ ...versions(['theirs', 100]), etag: 'other code' }), 'pentad', code), null);
  assert.equal(await sameCode(cloudflare({ ...versions(['theirs', 100]), etag: '' }), 'pentad', 'null'), null);
  for (const said of [undefined, '', 'null']) assert.equal(await sameCode(cloudflare(), 'pentad', said), null);
  assert.equal(await sameCode(cloudflare(versions([ID.production, 50], ['x', 50])), 'pentad', code), null);
});
test('a Worker that is gone is not ours to the hourly look', async () => {
  const cf = cloudflare(), gone = { request: async (method, p) => { if (p.includes('scripts/pentad/')) throw Object.assign(new Error('x'), { status: 404 }); return cf.request(method, p); } };
  const { said, foreign, bad } = await see(gone);
  assert.deepEqual([foreign, bad], [true, true]);
  assert.match(said.join(), /production: the live version is not the one we deployed/);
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

test('runs that were skipped, however many, push no real look out of the list', async () => {
  const hour = h => new Date(Date.parse('2026-12-30T03:00:00Z') - h * 3_600_000).toISOString(), made = (h, conclusion) => ({ created_at: hour(h), updated_at: hour(h), conclusion });
  const all = [...Array.from({ length: 200 }, () => made(0, 'skipped')), made(1, 'failure'), made(2, 'success'), made(3, 'failure')].map(r => aLook(r.created_at, r));
  const gh = async p => listOf(p, all);
  assert.deepEqual((await lastLooks(gh, REPO)).map(r => r.conclusion), ['failure', 'success', 'failure']);
  assert.equal(stale(await lastLooks(gh, REPO), Date.parse('2026-12-30T03:00:00Z')), null);
});
test('a green run of a stranger is no look, however many there are: from a fork whose branch is called main, too', async () => {
  const theirs = [{ event: 'pull_request', head_repository: { full_name: 'mallory/pentad' } }, { event: 'pull_request' }, { event: 'push' }, { event: 'workflow_dispatch', head_repository: { full_name: 'mallory/pentad' } }, { event: 'workflow_dispatch', path: '.github/workflows/other.yml' }];
  const between = cloudflare(history([ID.production, at(40)], ['theirs', at(20)]));
  for (const over of theirs) {
    const green = Array.from({ length: over.event === 'pull_request' ? 150 : 1 }, () => aLook(at(30), over));
    assert.equal((await look({ cf: between, gh: github(both(), LAST, green), repository: REPO })).foreign, true, JSON.stringify(over));
    assert.deepEqual(await lastLooks(github([], null, green), REPO), []);
  }
  assert.equal((await look({ cf: between, gh: github(both(), LAST, [aLook(at(30), { event: 'workflow_run' })]), repository: REPO })).foreign, false); // one of ours does count
});
