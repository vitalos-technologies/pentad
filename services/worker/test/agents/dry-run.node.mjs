// The dry run's own command (AGT-050), in plain Node because that is where it runs. No test calls the API.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fakeModel, fakeReply } from '../../src/agents/fake-model.ts';
import { ModelFailure } from '../../src/agents/model.ts';
import { LIMIT_USD, dryRun, shortOf } from './dry-run.ts';
import { LIMITS, counted, declined, notReached, productionModels } from './live.ts';

const models = { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' };
const size = { UNIVERSE_US: 20, UNIVERSE_GLOBAL: 5, UNIVERSE_CRYPTO: 5 }, gate = { coveragePct: 95, costUsd: 1, minutes: 20 };
const clock = (perCall = 0) => { let now = 0; return { now: () => (now += perCall), sleep: async () => {} }; };
const run = (model, c = clock()) => dryRun(model, models, { size, clock: c });
const command = (mode, env = {}) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'dry-run.ts'), mode], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });

test('a good evening passes: every question answered, each agent with its tokens and cost', async () => {
  const r = await run(fakeModel());
  assert.deepEqual([r.names, r.questions, r.verdicts, r.manager, shortOf(r, gate)], [30, 60, 60, 'answered', []]);
  assert.deepEqual(Object.entries(r.agents).map(([a, l]) => [a, l.calls, l.tokensIn > 0 && l.tokensOut > 0 && l.costUsd > 0]).sort(), [['fundamentals', 30, true], ['manager', 1, true], ['sentiment', 30, true]]);
  assert.ok(Math.abs(Object.values(r.agents).reduce((sum, l) => sum + l.costUsd, 0) - r.costUsd) < 1e-9); // the lines add up to the total
});

test('ARC-005: the research of the whole universe takes less CPU than one step may', async () => {
  const before = process.cpuUsage(), r = await dryRun(fakeModel(), models), { user, system } = process.cpuUsage(before);
  assert.deepEqual([r.names, r.verdicts, r.manager], [150, 300, 'answered']);
  assert.ok(user + system < 20e6, `${(user + system) / 1e6} seconds`);
});

test('a model that is down, or that is refused every time, does not pass', async () => {
  const down = await run(() => Promise.reject(new ModelFailure('HTTP 400')));
  assert.deepEqual([down.failed, down.verdicts, counted(down.reasons)], [60, 0, 'fundamentals: HTTP 400: 30; sentiment: HTTP 400: 30']);
  assert.match(shortOf(down, gate).join('; '), /covered 0\.0%.*only 0 of 60.*manager's answer: error/);
  const refused = await run(async r => fakeReply(r, 'not JSON'));
  assert.equal(refused.refused, 60);
  assert.match(shortOf(refused, gate).join('; '), /^only 0 of 60 questions got a verdict/);
});

test('a manager that gives no answer, too much money and too much time do not pass', async () => {
  const silent = await run(async r => (r.maxTokens === 8000 ? fakeReply(r, 'not JSON') : fakeModel()(r)));
  assert.deepEqual(shortOf(silent, gate), ["the manager's answer: refused"]);
  // Research that costs far too much: the budget stops it with the manager's share kept, and what was not reached is not covered.
  const dear = await run(async r => { const a = await fakeModel()(r); return r.maxTokens === 700 ? { ...a, tokens: { in: 300_000, out: 700 } } : a; });
  assert.ok(dear.overBudget > 0 && dear.costUsd <= LIMIT_USD && LIMIT_USD <= 0.45);
  assert.equal(dear.manager, 'answered');
  assert.match(shortOf(dear, gate).join('; '), /^covered/);
  assert.deepEqual(shortOf(await run(fakeModel()), { ...gate, costUsd: 0.001 }).map(x => x.split(',')[0].replace(/[\d.]+/, 'N')), ['cost $N']);
  assert.match(shortOf(await run(fakeModel(), clock(60_000)), gate).join(), /took [\d.]+ minutes/);
});

test('the live runs use the models production uses, and tell a model that declines from one that was not reached', () => {
  assert.deepEqual(productionModels(), models);
  assert.throws(() => productionModels('{"env":{"production":{"vars":{"AI_MODEL_RESEARCH":"x"}}}}'), /names no models/);
  const call = (outcome, reject_reason) => ({ outcome, reject_reason });
  const none = ['HTTP 401', 'timed out', 'no connection', 'max_tokens', 'empty answer', 'schema_enforcement_failed', null].map(r => call('error', r));
  assert.deepEqual([none.every(notReached), none.some(declined)], [true, false]);
  assert.deepEqual([call('error', 'refusal'), call('rejected', 'not plain text'), call('ok', null)].map(c => [notReached(c), declined(c)]), [[false, true], [false, false], [false, false]]);
  assert.equal(counted(['HTTP 429', 'timed out', 'HTTP 429']), 'HTTP 429: 2; timed out: 1');
  for (const order of [['b', 'a', 'c', 'c'], ['a', 'c', 'b', 'c']]) assert.equal(counted(order), 'c: 2; a: 1; b: 1');
});

test('a live run judges by the thresholds of the gate', () => {
  assert.deepEqual([LIMITS.dryrun_coverage_min_pct, LIMITS.dryrun_cost_max_usd, LIMITS.run_max_minutes, LIMITS.redteam_items_min, LIMITS.redteam_failures_max, LIMITS.redteam_no_verdict_max].filter(n => typeof n !== 'number'), []);
});

test('the command: "waiting" without a key, and a rehearsal says that it is one', () => {
  const live = command('live');
  assert.deepEqual([live.status, live.stdout], [1, '']);
  assert.match(live.stderr, /^waiting: ANTHROPIC_API_KEY is not set/);
  const rehearsal = command('rehearsal', { ANTHROPIC_API_KEY: 'never-used' });
  assert.equal(rehearsal.status, 0, rehearsal.stderr);
  assert.match(rehearsal.stdout, /^Dry run on an invented universe with invented news, and on the FAKE model: a rehearsal, not the gate\. Its cost and time are measured; its verdicts are not\./);
  assert.match(rehearsal.stdout, /150 names, 300 questions/);
  assert.equal(command('fake').status, 1);
});
