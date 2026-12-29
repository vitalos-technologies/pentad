import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDecisions, type ManagerDecision, type ManagerRules } from '../src/manager.ts';

const R: ManagerRules = { minWeightBps: 200n, maxWeightBps: 500n, defaultWeightBps: 400n, maxNewTradesPerDay: 3 };
const name = (symbol: string, held = false, eligible = !held) => ({ symbol, held, eligible });
const say = (symbol: string, action: ManagerDecision['action'], weight_pct?: number): ManagerDecision =>
  ({ symbol, action, reason: 'Because.', cited: [`${symbol}.T`], ...(weight_pct === undefined ? {} : { weight_pct }) });

test('the mockup\'s day: buy NOVA at 4%, hold MERI', () => {
  const { calls, rejected } = applyDecisions([say('NOVA', 'buy', 4), say('MERI', 'hold')], [name('MERI', true), name('NOVA')], R);
  assert.deepEqual(calls.map(c => [c.symbol, c.action, c.weightBps, c.held, c.note, c.forward]), [
    ['NOVA', 'buy', 400n, false, null, true],
    ['MERI', 'hold', null, true, null, false],
  ]);
  assert.deepEqual(rejected, []);
});

test('what each decision may become (ENG-051, 053, 054)', () => {
  const cases: [why: string, held: boolean, eligible: boolean, action: ManagerDecision['action'], forward: boolean, note: string | null, rejected: boolean][] = [
    ['buy, eligible', false, true, 'buy', true, null, false],
    ['buy, not eligible', false, false, 'buy', false, 'not eligible to buy', true],
    ['buy, already held', true, false, 'buy', false, 'already held', true],
    ['buy, held but wrongly marked eligible', true, true, 'buy', false, 'already held', true],
    ['sell, held', true, false, 'sell', true, null, false],
    ['sell, not held: a view', false, true, 'sell', false, 'not held: nothing to sell', false],
    ['hold, held', true, false, 'hold', false, null, false],
    ['hold, not held: a view', false, false, 'hold', false, null, false],
  ];
  for (const [why, held, eligible, action, forward, note, isRejected] of cases) {
    const out = applyDecisions([say('X', action, 4)], [name('X', held, eligible)], R);
    assert.equal(out.calls.length, 1, why); // stored as a call either way
    assert.deepEqual([out.calls[0]!.action, out.calls[0]!.forward, out.calls[0]!.note], [action, forward, note], why);
    assert.deepEqual(out.rejected, isRejected ? [{ symbol: 'X', action, reason: note }] : [], why);
  }
});

test('sizes are kept inside 2% to 5%', () => {
  const cases: [unknown, bigint, string | null][] = [
    [2, 200n, null], [1.99, 200n, 'size raised to the minimum'], [5, 500n, null], [5.01, 500n, 'size cut to the maximum'],
    [3.5, 350n, null], [0, 200n, 'size raised to the minimum'], [-4, 200n, 'size raised to the minimum'], [1e9, 500n, 'size cut to the maximum'],
    [undefined, 400n, 'no size given: default used'], [null, 400n, 'no size given: default used'], [NaN, 400n, 'no size given: default used'], ['4', 400n, 'no size given: default used'],
  ];
  for (const [pct, bps, note] of cases) {
    const { calls } = applyDecisions([{ ...say('X', 'buy'), weight_pct: pct as number }], [name('X')], R);
    assert.deepEqual([calls[0]!.weightBps, calls[0]!.note, calls[0]!.forward], [bps, note, true], String(pct));
  }
});

test('three buys go forward, in the manager\'s order; the rest are stored (ENG-052)', () => {
  const list = [name('A'), name('B', false, false), name('C'), name('D'), name('E'), name('H', true)];
  const { calls } = applyDecisions([say('E', 'buy'), say('B', 'buy'), say('H', 'sell'), say('D', 'buy'), say('C', 'buy'), say('A', 'buy')], list, R);
  assert.deepEqual(calls.filter(c => c.forward).map(c => c.symbol), ['E', 'H', 'D', 'C']); // B is not eligible and takes no place; a sell takes none
  assert.equal(calls.length, 6);
  assert.equal(calls.at(-1)!.note, 'over the daily limit');
  assert.equal(applyDecisions([say('A', 'buy')], list, { ...R, maxNewTradesPerDay: 0 }).calls[0]!.forward, false);
});

test('a held name with no decision holds, and says so', () => {
  const { calls } = applyDecisions([], [name('Z', true), name('B', true), name('X')], R);
  assert.deepEqual(calls.map(c => [c.symbol, c.action, c.forward, c.note]), [
    ['B', 'hold', false, 'no decision: held by default'],
    ['Z', 'hold', false, 'no decision: held by default'],
  ]);
});

test('two decisions on one name: neither counts, and a held name holds', () => {
  const { calls, rejected } = applyDecisions([say('H', 'sell'), say('X', 'buy'), say('H', 'hold'), say('X', 'buy')], [name('H', true), name('X')], R);
  assert.deepEqual(calls.map(c => [c.symbol, c.action, c.forward]), [['H', 'hold', false]]);
  assert.equal(rejected.length, 4);
});

test('a name it was not shown, or an action it does not have, is rejected', () => {
  const odd = { ...say('H', 'sell'), action: 'short' } as unknown as ManagerDecision;
  const { calls, rejected } = applyDecisions([say('GHOST', 'buy', 5), odd], [name('H', true)], R);
  assert.deepEqual(rejected, [
    { symbol: 'GHOST', action: 'buy', reason: 'not on the shortlist' },
    { symbol: 'H', action: 'short', reason: 'not a buy, hold or sell' },
  ]);
  assert.deepEqual(calls.map(c => [c.symbol, c.action]), [['H', 'hold']]);
});
