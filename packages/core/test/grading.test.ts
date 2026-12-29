import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDecimal as d } from '../src/decimal.ts';
import { grade, gradeFromSessions, hitRate, opensCall, signalAsAction, type Action, type GradeInput } from '../src/grading.ts';

const BASE: GradeInput = { action: 'buy', referencePrice: d('100'), markPrice: d('100'), bandBps: 200n, sessionsElapsed: 5, horizonSessions: 5 };

test('each action on both sides of the band, one unit apart', () => {
  const cases: [mark: string, buy: string, sell: string, hold: string][] = [
    ['102', 'Right', 'Wrong', 'Wrong'],
    ['101.999999999', 'Wrong', 'Wrong', 'Right'], // shown as "rose 2.0%", but inside the band
    ['100', 'Wrong', 'Wrong', 'Right'],
    ['98.000000001', 'Wrong', 'Wrong', 'Right'],
    ['98', 'Wrong', 'Right', 'Wrong'],
    ['150', 'Right', 'Wrong', 'Wrong'],
    ['50', 'Wrong', 'Right', 'Wrong'],
  ];
  for (const [mark, ...labels] of cases) {
    (['buy', 'sell', 'hold'] as Action[]).forEach((action, k) => assert.equal(grade({ ...BASE, action, markPrice: d(mark) }).label, labels[k], `${action} at ${mark}`));
  }
});

test('coins use their own band', () => {
  assert.equal(grade({ ...BASE, bandBps: 400n, markPrice: d('103.999999999') }).label, 'Wrong');
  assert.equal(grade({ ...BASE, bandBps: 400n, markPrice: d('104') }).label, 'Right');
});

test('the move is rounded only to be shown', () => {
  const move = (mark: string) => grade({ ...BASE, markPrice: d(mark) }).move;
  assert.equal(move('100'), 'rose 0.0%');
  assert.equal(move('100.049'), 'rose 0.0%');
  assert.equal(move('100.05'), 'rose 0.1%');
  assert.equal(move('99.95'), 'fell 0.1%');
  assert.equal(move('99.999'), 'fell 0.0%');
  assert.equal(grade({ ...BASE, markPrice: d('95') }).moveBps, -500n);
});

test('open until a session has closed; final from the horizon', () => {
  const states = [0, 1, 4, 5, 6].map(sessionsElapsed => {
    const g = grade({ ...BASE, sessionsElapsed });
    return [g.state, g.final];
  });
  assert.deepEqual(states, [['open', false], ['wrong', false], ['wrong', false], ['wrong', true], ['wrong', true]]);
  assert.equal(grade({ ...BASE, sessionsElapsed: 0, referencePrice: null, markPrice: null }).label, 'Open');
});

test('from sessions: the first open is the reference, the horizon\'s close is the last word', () => {
  const day = (open: string, close: string) => ({ open: d(open), close: d(close) });
  const sessions = [day('100', '101'), day('101', '101'), day('101', '101'), day('101', '101'), day('101', '103')];
  const run = (n: number, extra = {}) => gradeFromSessions({ action: 'buy', sessions: sessions.slice(0, n), bandBps: 200n, horizonSessions: 5, ...extra });
  assert.equal(run(0).label, 'Open');
  assert.deepEqual([run(1).label, run(1).move, run(1).final], ['Wrong', 'rose 1.0%', false]);
  assert.equal(run(4).final, false);
  assert.deepEqual([run(5).label, run(5).move, run(5).final], ['Right', 'rose 3.0%', true]);
  // Sessions after the horizon change nothing, so grading late cannot change a final grade.
  assert.deepEqual(gradeFromSessions({ action: 'buy', sessions: [...sessions, day('1', '1')], bandBps: 200n, horizonSessions: 5 }), run(5));
  assert.equal(run(5, { fillPrice: d('102') }).label, 'Wrong'); // an executed order is graded from its fill
  assert.equal(run(5, { fillPrice: null }).label, 'Right');
});

test('bad input is refused', () => {
  const bad: Partial<GradeInput>[] = [
    { referencePrice: null }, { markPrice: null }, { referencePrice: 0n }, { markPrice: 0n }, { bandBps: 0n },
    { sessionsElapsed: -1 }, { sessionsElapsed: 1.5 }, { horizonSessions: 0 }, { horizonSessions: 2.5 },
  ];
  for (const change of bad) assert.throws(() => grade({ ...BASE, ...change }), RangeError, Object.keys(change)[0]);
  for (const change of [{ bandBps: 1n }, { horizonSessions: 1 }, { sessionsElapsed: 0 }]) assert.doesNotThrow(() => grade({ ...BASE, ...change })); // the first that is good
});

test('a call opens only when the action changes', () => {
  const all: Action[] = ['buy', 'hold', 'sell'];
  for (const a of all) {
    assert.equal(opensCall(null, a), true);
    for (const b of all) assert.equal(opensCall(a, b), a !== b);
  }
});

test('checks are graded as the call their signal stands for (SCR-011)', () => {
  assert.deepEqual((['+', '-', '=', 'none'] as const).map(signalAsAction), ['buy', 'sell', 'hold', null]);
});

test('the hit rate counts final grades only, from ten (SCR-013)', () => {
  const of = (right: number, wrong: number, final = true) => [
    ...Array.from({ length: right }, () => ({ state: 'right' as const, final })), ...Array.from({ length: wrong }, () => ({ state: 'wrong' as const, final })),
  ];
  assert.equal(hitRate(of(5, 4)).text, 'Not enough calls yet');
  assert.equal(hitRate(of(5, 5)).text, '50%');
  assert.equal(hitRate(of(1, 7), 1).text, '13%'); // 12.5
  assert.deepEqual(hitRate([...of(5, 5), ...of(20, 0, false)]), { right: 5, total: 10, text: '50%', detail: '5 of 10 calls correct' });
  assert.equal(hitRate([], 0).text, 'Not enough calls yet');
});
