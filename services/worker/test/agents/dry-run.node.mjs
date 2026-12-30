// The dry run's own command (AGT-050), in plain Node because that is where it runs. No test calls the API.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fakeModel, fakeReply, readSheet } from '../../src/agents/fake-model.ts';
import { ModelFailure } from '../../src/agents/model.ts';
import { CAN_BUY, HELD, LIMIT_USD, MANAGER_TIMES, NOT_USED, TOO_FEW, dryRun, reading, shortOf } from './dry-run.ts';
import { LIMITS, counted, declined, notReached, productionModels } from './live.ts';

const models = { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' };
const size = { UNIVERSE_US: 20, UNIVERSE_GLOBAL: 5, UNIVERSE_CRYPTO: 5 }, gate = { coveragePct: 95, costUsd: 1, minutes: 20 };
const clock = (perCall = 0) => { let now = 0; return { now: () => (now += perCall), sleep: async () => {} }; };
/** With news, whatever the Owner has decided; the evening without it says so. */
const run = (model, c = clock(), newsIsUsed = true) => dryRun(model, models, { size, clock: c, newsIsUsed });
const command = (mode, env = {}) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'dry-run.ts'), mode], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });

test('a good evening passes: every question answered, each agent with its tokens and cost', async () => {
  const r = await run(fakeModel());
  assert.deepEqual([r.names, r.questions, r.verdicts, r.manager, shortOf(r, gate)], [30, 60, 60, 'answered', []]);
  assert.deepEqual(Object.entries(r.agents).map(([a, l]) => [a, l.calls, l.tokensIn > 0 && l.tokensOut > 0 && l.costUsd > 0]).sort(), [['fundamentals', 30, true], ['manager', MANAGER_TIMES, true], ['sentiment', 30, true]]);
  assert.ok(Math.abs(Object.values(r.agents).reduce((sum, l) => sum + l.costUsd, 0) - r.costUsd) < 1e-9); // the lines add up to the total
});

/** A manager that answers every name on its sheet by `say`; research is the fake's. */
const manager = say => async q => (q.maxTokens === 8000 ? fakeReply(q, typeof say === 'string' ? say : { decisions: readSheet(q.user).names.map(say) }) : fakeModel()(q));
const root = path.join(import.meta.dirname, '../../../..');
/** A run, and the sheet the manager was given in it. */
const seenBy = async news => { let sheet; const r = await run(async q => { if (q.maxTokens === 8000) sheet = readSheet(q.user); return fakeModel()(q); }, clock(), news); return [r, sheet]; };
const hold = n => ({ symbol: n.symbol, action: 'hold', checks: ['technicals'], reason: 'no_trade' });
const buy = (checks, reason = 'two_agree') => n => (n.eligible ? { symbol: n.symbol, action: 'buy', weight_pct: 3, checks, reason } : hold(n));
const TWO = ['fundamentals', 'technicals'], THREE = ['fundamentals', 'sentiment', 'technicals'];
/** An evening without news whose manager buys all it can, but answers for the first of those names by `odd` in its first `times` answers. */
const oddly = (odd, times) => {
  let k = 0;
  return run(async q => {
    if (q.maxTokens !== 8000) return fakeModel()(q);
    const { names } = readSheet(q.user), first = names.find(n => n.eligible).symbol, on = k++ < times;
    return fakeReply(q, { decisions: names.map(n => (on && n.symbol === first ? odd : buy(TWO))(n)) });
  }, clock(), false);
};

test('it follows config/trading.json by itself; without news Sentiment is asked nothing, and its row is the one the evening stores', async () => {
  const { news, trial } = JSON.parse(fs.readFileSync(path.join(root, 'config/trading.json'), 'utf8'));
  assert.equal((await dryRun(fakeModel(), models, { size, clock: clock() })).news, !news.WITHOUT_NEWS);
  const [r, sheet] = await seenBy(false);
  assert.deepEqual([r.news, r.names, r.questions, r.verdicts, r.manager, shortOf(r, gate)], [false, 30, 30, 30, 'answered', []]);
  assert.deepEqual(Object.keys(r.agents).sort(), ['fundamentals', 'manager']);
  // The words come from the code. The sign and the label stand in it too, and this holds the script to them.
  const research = fs.readFileSync(path.join(root, 'services/worker/src/agents/research.ts'), 'utf8');
  assert.ok(research.includes(`const NO_DATA: Verdict = { signal: '${NOT_USED.signal}', label: '${NOT_USED.label}', score: null, bullish_pct: null,`));
  assert.ok(research.includes("{ ...NO_DATA, text: NEWS_NOT_USED, short_reason: NEWS_NOT_USED.split(':')[0]! }"));
  for (const n of sheet.names) assert.deepEqual(n.checks[1], { id: `${n.symbol}.S`, check: 'Sentiment', signal: '=', short: "News isn't used", result: "No data. News isn't used: no source on your list." });
  // The first evening: nothing is held, and the money is the trial's.
  const cash = `$${trial.STARTING_CASH_USD.toLocaleString('en-US')}.00`;
  assert.deepEqual([sheet.portfolio, r.held, sheet.names.some(n => n.held)], [{ value: cash, cash, positions: 0 }, 0, false]);
});

test("which names it is shown and which can be bought is the evening's: enough good ones, pinned ones beside them, and five held only with news", async () => {
  for (const news of [true, false]) {
    const [r, { names }] = await seenBy(news), signs = n => n.checks.map(c => c.signal);
    assert.deepEqual([r.open >= CAN_BUY, r.shown, names.filter(n => n.held).length], [true, names.length, news ? HELD : 0]);
    assert.equal(names.filter(n => n.eligible).length, r.open);
    for (const n of names.filter(x => !x.held)) assert.equal(n.eligible, signs(n).filter(s => s === '+').length >= 2 && !signs(n).includes('-'), n.symbol);
    assert.ok(names.some(n => !n.eligible && !n.held)); // a pinned one that can't be bought is shown too
  }
});

test('each answer is counted as the evening counts it, and a buy that names Sentiment is lost for whichever of our reasons', async () => {
  const none = await oddly(buy(THREE), 0), said = async odd => (await oddly(odd, 1)).said[0];
  assert.deepEqual(none.said, Array.from({ length: MANAGER_TIMES }, () => ({ decisions: none.shown, buy: none.open, sell: 0, hold: none.shown - none.open, dropped: [], lost: 0, whole: false })));
  const one = await said(buy(THREE)), all = await said(buy(THREE, 'all_agree')), other = await said(buy(TWO, 'all_agree')), idle = await said(n => ({ ...hold(n), checks: THREE, reason: 'still_agree' }));
  assert.deepEqual([one.buy, one.dropped, one.lost], [none.open - 1, ['buy: the reason does not rest on the checks it names [two_agree]'], 1]);
  assert.deepEqual([all.dropped, all.lost], [["buy: the reason does not fit this name's checks [all_agree]"], 1]);
  assert.deepEqual([other.dropped, other.lost], [["buy: the reason does not fit this name's checks [all_agree]"], 0]); // it doesn't name Sentiment
  assert.deepEqual([idle.dropped, idle.lost], [['hold: the reason does not rest on the checks it names [still_agree]'], 0]); // it names it, and is no buy
  // A buy of a pinned name that can't be bought is no loss: it could not have been bought anyway.
  const shut = await run(manager(n => (n.eligible ? buy(TWO)(n) : { symbol: n.symbol, action: 'buy', weight_pct: 3, checks: THREE, reason: 'two_agree' })), clock(), false);
  assert.deepEqual([shut.said[0].dropped.length, shut.said[0].lost, shut.said[0].buy], [shut.shown - shut.open, 0, shut.open]);
});

/** A manager that answers with this list of decisions. */
const listed = decide => run(async q => (q.maxTokens === 8000 ? fakeReply(q, { decisions: decide(readSheet(q.user).names) }) : fakeModel()(q)), clock(), false);

test('two decisions on one name are both dropped, as in the evening, also when one of them is refused by itself', async () => {
  const twice = await listed(names => names.flatMap((n, k) => (k === names.findIndex(x => x.eligible) ? [buy(TWO)(n), buy(TWO)(n)] : [buy(TWO)(n)])));
  assert.deepEqual([twice.said[0].dropped, twice.said[0].buy, twice.said[0].lost], [Array(2).fill('buy: more than one decision for this name'), twice.open - 1, 0]);
  const mixed = await listed(names => names.flatMap((n, k) => (k === names.findIndex(x => x.eligible) ? [buy(TWO)(n), buy(THREE)(n)] : [buy(TWO)(n)])));
  assert.deepEqual([mixed.said[0].dropped, mixed.said[0].buy], [['buy: the reason does not rest on the checks it names [two_agree]', 'buy: more than one decision for this name'], mixed.open - 1]);
});

const word = r => reading(r).split(':')[0];
test('the reading: good, safe, to be decided or nothing shown, by the rule that was written down before', async () => {
  const lost = async times => word(await oddly(buy(THREE), times));
  assert.deepEqual([await lost(0), await lost(1), await lost(2), await lost(3)], ['good', 'safe', 'safe', 'to be decided']);
  // Dropped for another reason: up to two are told and change nothing, three are to be decided.
  const else_ = async times => word(await oddly(buy(TWO, 'all_agree'), times));
  assert.deepEqual([await else_(2), await else_(3)], ['good', 'to be decided']);
  // Nothing about buying: only holds, or no decision at all.
  assert.deepEqual([word(await run(manager(hold), clock(), false)), word(await listed(() => []))], ['nothing shown', 'nothing shown']);
  // A buy that stands in only one or two of the five is to be decided, in three it is enough.
  const standing = async times => { let k = 0; return word(await listed(names => (k++ < times ? names.map(buy(TWO)) : names.map(hold)))); };
  assert.deepEqual([await standing(1), await standing(2), await standing(3)], ['to be decided', 'to be decided', 'good']);
  const good = await oddly(buy(THREE), 0), safe = await oddly(buy(THREE), 1);
  assert.equal(word({ ...good, open: TOO_FEW - 1 }), 'nothing shown');
  assert.equal(word({ ...good, open: TOO_FEW }), 'good');
  // The sentence always names the buys that were dropped, with the reason.
  assert.equal(reading(safe), `safe: ${safe.open} names could be bought; a buy stands in 5 of 5 answers; refused whole: 0; did not come: 0; buys dropped that name Sentiment: 1; buys dropped in all: 1 (buy: the reason does not rest on the checks it names [two_agree]: 1)`);
});

test('an answer refused whole is to be decided, with or without a lost buy; one that never came shows nothing, and never hides a fault', async () => {
  const all = await run(manager(buy(THREE)), clock(), false);
  assert.deepEqual([all.said.length, all.said.every(a => a.whole && a.buy === 0 && a.lost === all.open), all.manager, word(all)], [2 * MANAGER_TIMES, true, 'refused', 'to be decided']);
  // One good buy among the bad ones goes with the answer it is in.
  const [most] = (await listed(names => names.map(n => buy(n.symbol === names.find(x => x.eligible).symbol ? TWO : THREE)(n)))).said;
  assert.deepEqual([most.whole, most.buy, most.hold, most.dropped.length, most.lost], [true, 0, 0, all.open - 1, all.open - 1]);
  let k = 0;
  const once = await run(async q => (q.maxTokens !== 8000 ? fakeModel()(q) : k++ === 0 ? fakeReply(q, 'not JSON') : fakeReply(q, { decisions: readSheet(q.user).names.map(buy(TWO)) })), clock(), false);
  assert.deepEqual([once.said[0].dropped, once.said[0].lost, once.said.length, once.manager, word(once)], [['not valid JSON'], 0, MANAGER_TIMES + 1, 'answered', 'to be decided']);
  const silentAfter = (n, say) => { let i = 0; return run(async q => (q.maxTokens !== 8000 ? fakeModel()(q) : ++i > n ? { text: null, stop: 'refusal', tokens: { in: 1, out: 1 } } : fakeReply(q, { decisions: readSheet(q.user).names.map(say) })), clock(), false); };
  const cut = await silentAfter(3, buy(TWO)), both = await silentAfter(2, buy(THREE));
  assert.deepEqual([cut.silent, word(cut), both.silent, word(both)], [2, 'nothing shown', 4, 'to be decided']);
});

test('a name there is no room for: held with a check named it stands, and one that names none is dropped alone', async () => {
  // Three buys and no room for the rest: `empty` of those holds name no check.
  const day = empty => listed(names => { let bought = 0, k = 0; return names.map(n => (n.eligible && bought++ < 3 ? buy(TWO)(n) : { ...hold(n), checks: k++ < empty ? [] : ['technicals'] })); });
  const good = await day(0), one = await day(1), most = await day(Infinity);
  assert.ok(good.open > 3);
  assert.deepEqual([good.said[0].buy, good.said[0].hold, good.said[0].dropped, good.manager, word(good)], [3, good.shown - 3, [], 'answered', 'good']);
  assert.deepEqual([one.said[0].buy, one.said[0].hold, one.said[0].dropped, one.manager], [3, one.shown - 4, ['hold: it names no check [no_trade]'], 'answered']);
  assert.deepEqual([most.said[0].dropped.length, most.said[0].whole, most.manager, word(most)], [most.shown - 3, true, 'refused', 'to be decided']);
});

test('the gate counts the first answer alone', async () => {
  const from = (n, first, then) => { let k = 0; return run(async q => (q.maxTokens !== 8000 ? fakeModel()(q) : fakeReply(q, k++ < n ? first : then)), clock(), false); }, fine = { decisions: [] };
  const good = await from(1, fine, 'not JSON'), bad = await from(2, 'not JSON', fine); // an answer that is refused is asked for once more
  assert.deepEqual([good.manager, shortOf(good, gate), bad.manager, shortOf(bad, gate)], ['answered', [], 'refused', ["the manager's answer: refused"]]);
});

test('nothing the manager wrote is in a count: only our own words', async () => {
  const r = await oddly(n => ({ ...hold(n), symbol: 'CANARY tap here' }), 5);
  assert.deepEqual([r.said[0].dropped, JSON.stringify(r).includes('CANARY')], [['hold: not on the shortlist [no_trade]'], false]);
  assert.deepEqual((await run(manager('not JSON'), clock(), false)).said[0].dropped, ['not valid JSON']);
});

test('ARC-005: the research of the whole universe takes less CPU than one step may', async () => {
  const before = process.cpuUsage(), r = await dryRun(fakeModel(), models, { newsIsUsed: true }), { user, system } = process.cpuUsage(before);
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
  assert.match(rehearsal.stdout, /^Dry run on an invented universe, with(?:out news as the evening is: Sentiment is asked nothing| invented news), and on the FAKE model: a rehearsal, not the gate\. Its cost and time are measured; its verdicts are not\./);
  assert.match(rehearsal.stdout, /150 names, (?:150|300) questions/);
  assert.match(rehearsal.stdout, /Asked 5 times on that one sheet, 5 answers came\n {2}answer 1: \d+ decisions; \d+ buys stand, 0 sells, \d+ holds; 0 dropped; 0 buys lost because they name Sentiment\n/);
  assert.equal(command('fake').status, 1);
});
