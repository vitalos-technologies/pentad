// The hour that starts itself: one row at a time, never without the hour, and a broken row is begun again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goes, keepsTheHour, next, starter } from '../hourly.mjs';

const HOUR = 3_600_000;
process.env.GITHUB_REPOSITORY = 'acme/pentad';
const HERE = { path: '.github/workflows/hourly.yml', head_branch: 'main', repository: { full_name: 'acme/pentad' }, head_repository: { full_name: 'acme/pentad' } };
const gh = (...runs) => async p => { const event = /^workflows\/hourly\.yml\/runs\?branch=main&event=(\w+)&/.exec(p)[1]; return { workflow_runs: runs.map(r => ({ ...HERE, ...r })).filter(r => r.event === event) }; };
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
  assert.deepEqual((await after([], { gh: async () => { throw new Error('GitHub answered 502'); } })), { said: ['the look at the live version is started'], bad: ['the next hour'], started: ['live-version.yml'] });
});

test('GitHub is asked three times, for main and nothing else', async () => {
  const asked = [], start = (...answers) => starter({ GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' }, async (url, o) => { asked.push([url, o.method, o.body]); const s = answers.shift(); if (!s) throw new Error('x'); return new Response(null, { status: s }); }, async () => {});
  await start(null, 502, 204)('hourly.yml');
  assert.deepEqual(asked, Array(3).fill(['https://api.github.com/repos/o/r/actions/workflows/hourly.yml/dispatches', 'POST', '{"ref":"main"}']));
  await assert.rejects(start(403, 403, 403, 204)('hourly.yml'), /403/);
});
