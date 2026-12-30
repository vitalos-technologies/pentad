import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, rank, roseTooFast, shortlist, type CandidateRules, type NameState } from '../src/candidates.ts';
import type { Signal } from '../src/technicals.ts';

const R: CandidateRules = { minPluses: 2, maxMinuses: 0, shortlistSize: 12 };
const GOOD: NameState = {
  symbol: 'NOVA', signals: { fundamentals: '+', sentiment: '+', technicals: '+' }, carried: false, fundamentalsScore: 7, bullishPct: 62, warned: false, aboveBps: 1200n,
  roseTooFast: false, eventStop: null, priceFresh: true, tradable: true, held: false, hasOpenOrder: false, pinned: false,
};

test('every combination of the three signals (ENG-040, ENG-043)', () => {
  const all: Signal[] = ['+', '=', '-', 'none'];
  let eligible = 0;
  for (const fundamentals of all) for (const sentiment of all) for (const technicals of all) {
    const s = [fundamentals, sentiment, technicals];
    const c = assess({ ...GOOD, signals: { fundamentals, sentiment, technicals } }, R);
    const pluses = s.filter(x => x === '+').length;
    assert.equal(c.agree, pluses);
    assert.equal(c.eligible, pluses >= 2 && !s.includes('-') && !s.includes('none'), s.join(' '));
    assert.equal(c.eligible, c.ineligibleReason === null);
    if (pluses < 2) assert.equal(c.eligible, false);
    if (c.eligible) eligible++;
  }
  assert.equal(eligible, 4); // +++, ++=, +=+, =++
});

test('each other condition on its own', () => {
  const cases: [Partial<NameState>, string | null][] = [
    [{}, null],
    [{ held: true }, 'Already held'],
    [{ hasOpenOrder: true }, 'An order is already open'],
    [{ tradable: false }, 'Not tradable at the broker'],
    [{ priceFresh: false }, 'No fresh price'],
    [{ carried: true }, 'A check is from an earlier day'],
    [{ eventStop: 'No buy before 30 Mar.' }, 'No buy before 30 Mar.'], [{ eventStop: 'x', signals: { ...GOOD.signals, sentiment: '-' } }, 'A check is negative'],
    [{ eventStop: 'x', roseTooFast: true }, 'x'], // the chase guard is told only when nothing else is in the way
    [{ roseTooFast: true }, 'Rose too fast: waiting'],
    [{ roseTooFast: null }, 'Not enough history'],
    [{ signals: { ...GOOD.signals, technicals: 'none' } }, 'Not enough history'],
    [{ signals: { ...GOOD.signals, sentiment: 'none' } }, 'No verdict'],
    [{ signals: { ...GOOD.signals, sentiment: '-' } }, 'A check is negative'],
    [{ warned: true, signals: { ...GOOD.signals, sentiment: '=' } }, 'A check is negative'], [{ warned: true }, 'A check is negative'],
    [{ signals: { fundamentals: '=', sentiment: '=', technicals: '+' } }, 'Too few checks agree'],
    [{ fundamentalsScore: null, signals: { ...GOOD.signals, fundamentals: '=' } }, null], // "No data" counts as '='
  ];
  for (const [change, reason] of cases) assert.equal(assess({ ...GOOD, ...change }, R).ineligibleReason, reason, JSON.stringify(Object.keys(change)));
});

test('chase guard: more than the limit over five sessions, exactly (ENG-042)', () => {
  const closes = (last: bigint): bigint[] => [1n, 10_000n, 1n, 1n, 1n, 1n, last]; // five sessions back is 10,000
  assert.equal(roseTooFast(closes(11_500n), 1500n, 5), false);
  assert.equal(roseTooFast(closes(11_501n), 1500n, 5), true);
  assert.equal(roseTooFast(closes(12_500n), 2500n, 5), false);
  assert.equal(roseTooFast(closes(12_501n), 2500n, 5), true);
  assert.equal(roseTooFast(closes(5_000n), 1500n, 5), false);
  assert.equal(roseTooFast([1n, 1n, 1n, 1n, 1n, 1n], 1500n, 5), false);
  assert.equal(roseTooFast([1n, 1n, 1n, 1n, 1n], 1500n, 5), null);
  assert.equal(roseTooFast([], 1500n, 5), null);
  assert.equal(roseTooFast([0n, 1n, 1n, 1n, 1n, 1n], 1500n, 5), null); // no share of nothing
});

test('the score, worked by hand, in thousandths', () => {
  const score = (change: Partial<NameState>): number => assess({ ...GOOD, ...change }, R).score;
  assert.equal(score({}), 325_800); // 300 + 21 + 2.4 + 2.4
  assert.equal(score({ aboveBps: 2500n }), 328_400); // 300 + 21 + 2.4 + 5
  assert.equal(score({ aboveBps: 2499n }), 328_398);
  assert.equal(score({ aboveBps: 9000n }), 328_400); // capped at 25%
  assert.equal(score({ aboveBps: -500n }), 322_400); // 300 + 21 + 2.4 - 1
  assert.equal(score({ bullishPct: 0 }), 313_400); // 300 + 21 - 10 + 2.4
  assert.equal(score({ signals: { fundamentals: '-', sentiment: '-', technicals: '-' }, fundamentalsScore: 0, bullishPct: 0, aboveBps: 0n }), -310_000);
  assert.equal(score({ fundamentalsScore: null, bullishPct: null, aboveBps: null }), 315_000); // 300 + 15 + 0 + 0
});

test('higher scores first, ties by symbol, whatever the order in', () => {
  const c = (symbol: string, fundamentalsScore: number) => assess({ ...GOOD, symbol, fundamentalsScore }, R);
  const list = [c('BB', 7), c('CC', 9), c('AA', 7)];
  assert.deepEqual(rank(list).map(x => x.symbol), ['CC', 'AA', 'BB']);
  assert.deepEqual(rank([...list].reverse()).map(x => x.symbol), ['CC', 'AA', 'BB']);
});

test('the shortlist: held, pinned, then the top eligible names (ENG-041)', () => {
  const pad = (k: number): string => `N${String(k).padStart(2, '0')}`;
  const many: NameState[] = Array.from({ length: 20 }, (_, k) => ({ ...GOOD, symbol: pad(k), aboveBps: BigInt(2000 - k) }));
  const weak = { fundamentals: '-', sentiment: '-', technicals: '-' } as const;
  const names: NameState[] = [
    ...many,
    { ...GOOD, symbol: 'HELD', held: true, signals: weak },
    { ...GOOD, symbol: 'PINW', pinned: true, signals: weak },
    { ...GOOD, symbol: 'WEAK', signals: weak },
    { ...GOOD, symbol: 'BOTH', held: true, pinned: true },
  ];
  const list = shortlist(names, R);
  assert.deepEqual(list.map(x => x.symbol), ['BOTH', 'HELD', 'PINW', ...Array.from({ length: 12 }, (_, k) => pad(k))]);
  assert.deepEqual(list.map(x => x.eligible), [false, false, false, ...Array(12).fill(true)]);
  assert.deepEqual(shortlist([...names].reverse(), R), list);

  // A pinned name inside the top twelve uses one of the twelve places; one outside comes as well.
  const pin = (k: number) => shortlist(many.map((n, j) => ({ ...n, pinned: j === k })), R).map(x => x.symbol);
  assert.equal(pin(3).length, 12);
  assert.equal(pin(15).length, 13);
  assert.equal(pin(15)[0], 'N15');
  assert.deepEqual(shortlist([], R), []);
  assert.throws(() => shortlist([GOOD, GOOD], R), /twice/);
});
