// The hour that starts itself: one row at a time, never without the hour, and a broken row is begun again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NIGHT } from '../cloudflare/live.mjs';
import { goes, keepsTheHour, next, nightIsDue, starter } from '../hourly.mjs';

const HOUR = 3_600_000;
process.env.GITHUB_REPOSITORY = 'acme/pentad';
const HERE = { path: '.github/workflows/hourly.yml', head_branch: 'main', repository: { full_name: 'acme/pentad' }, head_repository: { full_name: 'acme/pentad' } };
const gh = (...runs) => async p => { const [, file, event] = /^workflows\/(hourly|ci)\.yml\/runs\?branch=main&event=(\w+)&/.exec(p); if (file === 'ci') return { workflow_runs: event === 'schedule' ? [{ ...HERE, path: '.github/workflows/ci.yml', event, created_at: new Date(0).toISOString() }] : [] }; return { workflow_runs: runs.map(r => ({ ...HERE, ...r })).filter(r => r.event === event) }; };
const a = (id, status = 'waiting', event = 'workflow_dispatch') => ({ id, status, event, created_at: new Date(id < 3 ? -2 * HOUR : 0).toISOString() });
const after = async (runs, o = {}) => { const started = []; return { ...(await next({ gh: gh(...runs), id: 5, began: 0, now: HOUR, start: async f => { started.push(f); if (o.broken === f) throw new Error('x'); }, ...o })), started }; };

test('what a merge or the timer begins goes on only when no older run waits; the row and a hand always do', async () => {
  for (const event of ['workflow_run', 'schedule']) {
    assert.equal(await goes(gh(a(5), a(4, 'completed')), 5, event, HOUR), true, 'a broken row is begun again');
    for (const status of ['waiting', 'queued', 'in_progress', 'pending']) assert.equal(await goes(gh(a(5), a(4, status)), 5, event, HOUR), false, status);
    assert.equal(await goes(gh(a(6), a(5)), 5, event, HOUR), true, 'of two begun at once the older goes on');
  }
  // One that waits for a person's approval, or hangs, would wait for up to thirty days.
  assert.equal(await goes(gh(a(5), a(2)), 5, 'workflow_run', HOUR), true, 'a stuck run keeps no row from beginning');
  assert.equal(await goes(gh(a(5), a(2), a(4)), 5, 'workflow_run', HOUR), false);
  assert.equal(await goes(gh(a(5), a(4)), 5, 'workflow_dispatch', HOUR), true);
  // A stranger's run holds nothing up.
  for (const theirs of [{ event: 'pull_request' }, { head_repository: { full_name: 'mallory/pentad' } }]) assert.equal(await goes(gh({ ...a(4), ...theirs }), 5, 'workflow_run', HOUR), true);
});

test('nothing begins until the environment is there with its hour, and an answer that did not come is no "no"', async () => {
  const says = answer => keepsTheHour(async name => { assert.equal(name, 'hourly'); if (typeof answer === 'number') throw new Error(`GitHub answered ${answer}`); return answer; });
  const rules = (...r) => ({ name: 'hourly', protection_rules: r });
  assert.equal(await says(rules({ type: 'branch_policy' }, { type: 'wait_timer', wait_timer: 60 })), true);
  for (const no of [404, {}, rules(), rules({ type: 'branch_policy' }), rules({ type: 'wait_timer', wait_timer: 5 }), rules({ type: 'required_reviewers' })]) assert.equal(await says(no), false);
  for (const status of [403, 500]) await assert.rejects(says(status), new RegExp(String(status)));
});

test('after the hour the next one is started and then the look; without the hour nothing is', async () => {
  assert.deepEqual((await after([a(5, 'in_progress')])).started, ['hourly.yml', 'live-version.yml']);
  for (const o of [{ now: 5000 }, { now: 49 * 60_000 }, { began: NaN }, { now: -HOUR }]) {
    const started = [];
    await assert.rejects(next({ gh: gh(), id: 5, began: 0, now: HOUR, start: async f => started.push(f), ...o }), /no wait timer/);
    assert.deepEqual(started, []);
  }
});

test('of two rows the newer goes on, and one that will stop by itself does not end the row', async () => {
  assert.deepEqual((await after([a(6), a(5)])).started, ['live-version.yml']);
  for (const other of [a(4), a(6, 'completed'), a(6, 'queued', 'workflow_run'), a(6, 'queued', 'schedule')]) assert.deepEqual((await after([other, a(5)])).started, ['hourly.yml', 'live-version.yml']);
});

test('the look is started also when the row could not go on, and what failed is said', async () => {
  const row = await after([], { broken: 'hourly.yml' });
  assert.deepEqual([row.started, row.bad], [['hourly.yml', 'live-version.yml'], ['the next hour']]);
  assert.deepEqual((await after([], { broken: 'live-version.yml' })).bad, ['the look']);
  assert.deepEqual((await after([], { gh: async () => { throw new Error('GitHub answered 502'); } })), { said: ['the look at the live version is started'], bad: ['the next hour', "the night's checks"], started: ['live-version.yml'] });
});

test('GitHub is asked three times, for main and nothing else', async () => {
  const asked = [], start = (...answers) => starter({ GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' }, async (url, o) => { asked.push([url, o.method, o.body]); const s = answers.shift(); if (!s) throw new Error('x'); return new Response(null, { status: s }); }, async () => {});
  await start(null, 502, 204)('hourly.yml');
  assert.deepEqual(asked, Array(3).fill(['https://api.github.com/repos/o/r/actions/workflows/hourly.yml/dispatches', 'POST', '{"ref":"main"}']));
  await assert.rejects(start(403, 403, 403, 204)('hourly.yml'), /403/);
});

test('the night\'s checks: once in the small hours when none began for twenty hours, and at any hour after twenty-six', async () => {
  const at = iso => Date.parse(`2026-12-30T${iso}:00Z`), ci = (began, over = {}) => ({ ...HERE, path: '.github/workflows/ci.yml', event: 'schedule', created_at: began, ...over });
  const due = (now, ...runs) => nightIsDue(async p => ({ workflow_runs: runs.filter(r => p.includes(`event=${r.event}&`)) }), at(now));
  const ours = began => ci(began, { event: 'workflow_dispatch', display_title: NIGHT });
  assert.deepEqual([await due('04:10', ci('2026-12-29T03:17:00Z')), await due('04:10', ci('2026-12-30T03:20:00Z')), await due('04:10', ours('2026-12-29T04:30:00Z')), await due('05:00', ours('2026-12-30T04:30:00Z'))], [true, false, true, false]);
  assert.deepEqual([await due('03:30', ci('2026-12-29T03:17:00Z')), await due('07:30', ci('2026-12-29T06:00:00Z')), await due('12:00', ci('2026-12-29T09:59:00Z')), await due('12:00')], [false, false, true, true]);
  // A deploy by hand is no night, and a stranger's run is none either.
  assert.equal(await due('04:10', ci('2026-12-30T01:00:00Z', { event: 'workflow_dispatch', display_title: 'ci' })), true);
  assert.equal(await due('04:10', ci('2026-12-30T01:00:00Z', { head_repository: { full_name: 'mallory/pentad' } })), true);
});
test('due, they are started as the night and never with a deploy; a night that is told apart by its name has that name in ci', async () => {
  const started = [], day = 86_400_000;
  const { said, bad } = await next({ gh: async p => (p.includes('/ci.yml/') ? { workflow_runs: [] } : gh()(p)), id: 5, began: 10 * day, now: 10 * day + HOUR, start: async (file, inputs) => { started.push([file, inputs]); } });
  assert.deepEqual([started, bad], [[['hourly.yml', undefined], ['live-version.yml', undefined], ['ci.yml', { deploy: 'night' }]], []]);
  assert.equal(said.at(-1), "the night's checks are started");
  const ci = fs.readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(ci.includes(`run-name: \${{ inputs.deploy == 'night' && '${NIGHT}' || '' }}\n`) && ci.includes('options: [preview, production, night]\n'));
});
