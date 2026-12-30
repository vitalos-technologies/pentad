import test from 'node:test';
import assert from 'node:assert/strict';
import { capped, fundamentalsSignal, hidesAWarning, newsShare, sentimentSignal, withoutBurst, type NewsLabel, type SignalRules, type Story } from '../src/signals.ts';

const R: SignalRules = { scorePlusMin: 7, scoreMinusMax: 3, bullishPlusMinPct: 60, bullishMinusMaxPct: 40, minLabelled: 4, burstHours: 3, burstMax: 2, minSided: 4 };

test('fundamentals: every score (ENG-031)', () => {
  const signs = ['-', '-', '-', '-', '=', '=', '=', '+', '+', '+', '+'];
  signs.forEach((signal, score) => assert.equal(fundamentalsSignal(score, R).signal, signal, String(score)));
  assert.equal(fundamentalsSignal(7, R).label, 'Positive · 7/10'); // screen 09
  assert.equal(fundamentalsSignal(6, R).label, 'Neutral · 6/10');
  assert.equal(fundamentalsSignal(3, R).label, 'Negative · 3/10');
  for (const bad of [-1, 11, 6.5, NaN]) assert.throws(() => fundamentalsSignal(bad, R), RangeError);
});

test('sentiment: bands and the least number of items (ENG-032)', () => {
  const cases: [up: number, down: number, neutral: number, signal: string, label: string, pct: number | null][] = [
    [3, 2, 0, '+', '60% bullish', 60],
    [59, 41, 0, '=', '59% bullish', 59],
    [2, 3, 0, '-', '40% bullish', 40],
    [41, 59, 0, '=', '41% bullish', 41],
    [149, 101, 0, '=', '60% bullish', 60], // 59.6%: shown rounded, judged exactly
    [101, 149, 0, '=', '40% bullish', 40], // 40.4%
    [13, 8, 0, '+', '62% bullish', 62], // screen 09
    [3, 0, 0, '=', 'Not enough news', null],
    [4, 0, 0, '+', '100% bullish', 100],
    [0, 4, 0, '-', '0% bullish', 0],
    [2, 1, 1, '+', '67% bullish', 67], // neutral items are labelled items, but take no side
    [0, 0, 6, '=', 'Not enough news', null],
    [0, 0, 0, '=', 'Not enough news', null],
  ];
  for (const [up, down, neutral, signal, label, bullishPct] of cases) {
    const labels: NewsLabel[] = [...Array(up).fill('bullish'), ...Array(down).fill('bearish'), ...Array(neutral).fill('neutral')];
    assert.deepEqual(newsShare(labels, R), { signal, label, bullishPct }, `${up}/${down}/${neutral}`);
  }
});

const H = 3_600_000;
/** Stories of one label at these hours. */
const at = (label: NewsLabel, ...hours: number[]): Story[] => hours.map(h => ({ label, at: h * H }));
const of = (...stories: Story[][]): [string, string, string | null] => { const s = sentimentSignal(stories.flat(), R); return [s.signal, s.label, s.lessened]; };

test('sentiment: of stories close together only a few of one direction count for a "+" (ENG-032)', () => {
  assert.deepEqual(of(at('bullish', 0, 10, 20, 30, 40), at('bearish', 5)), ['+', '83% bullish', null]);
  const six = [at('bullish', 1, 11, 21), at('bearish', 6, 16, 26)];
  assert.deepEqual(of(at('bullish', 0, 10, 20, 30, 50, 50.1, 50.2), at('bearish', 5, 15)), ['+', '75% bullish', 'cap']); // 6 of 8 count: good news over days stays a "+", with a lower share
  assert.deepEqual(of(...six, at('bearish', 27), at('bullish', 50, 50.1, 50.2, 50.3, 50.4)), ['=', '56% bullish', 'cap']); // 5 of 9 count
  assert.deepEqual(of(at('bullish', 50, 50.1, 50.2, 50.3, 50.4)), ['=', 'Not enough news', 'too few']);
  assert.deepEqual(of(at('bullish', 1, 50, 50.1, 50.2), at('neutral', 50, 50, 50, 50)), ['=', 'Not enough news', 'too few']); // neutral stories do not make up the number
  // The edge: three hours apart belong together, a moment more does not. The oldest stay.
  assert.deepEqual(capped(at('bullish', 3, 1, 0, 9), 3, 2), at('bullish', 0, 1, 9));
  assert.equal(capped([...at('bullish', 0, 1), { label: 'bullish', at: 3 * H + 1 }], 3, 2).length, 3);
  assert.equal(capped([...at('bullish', 0, 0), ...at('bearish', 0, 0)], 3, 2).length, 4); // each direction by itself
  assert.throws(() => sentimentSignal([{ label: 'bullish', at: NaN }], R), RangeError);
});
test('sentiment: a true fall told by many stories at once stays a warning', () => {
  assert.deepEqual(of(at('bearish', ...Array.from({ length: 10 }, (_, k) => 60 + k / 10)), at('bullish', 1, 11, 21, 31)), ['-', '29% bullish', null]);
});
test('a burst of good news does not make a name buyable whose other news is negative (ENG-040)', () => {
  const own = [at('bearish', 1, 11, 21), at('bullish', 31)], burst = at('bullish', 50, 50.1, 50.2, 50.3), before = sentimentSignal(own.flat(), R), now = sentimentSignal([...own.flat(), ...burst], R);
  assert.deepEqual([before.signal, now.signal, now.withoutBurstPct, hidesAWarning(now.withoutBurstPct, R)], ['-', '=', 25, true]);
  // Exactly the limit warns, a share above it does not, and fewer than four stories that take a side say nothing.
  assert.deepEqual(withoutBurst(at('bullish', 0, 3, 9, 9.5, 10), 3), at('bullish', 0, 3));
  // A story exactly three hours after the first belongs to the busiest hours, and a moment later it does not.
  assert.deepEqual(withoutBurst(at('bullish', 0, 3, 20), 3), at('bullish', 20));
  assert.deepEqual(withoutBurst(at('bullish', 0, 1, 10, 11, 13), 3), at('bullish', 0, 1)); // three against two, by the one on the edge
  assert.equal(withoutBurst([...at('bullish', 0, 1), { label: 'bullish', at: 3 * H + 1 }], 3).length, 1);
  const left = (up: number, down: number): number | null => sentimentSignal([...at('bullish', ...Array.from({ length: up }, (_, k) => 100 + 10 * k)), ...at('bearish', ...Array.from({ length: down }, (_, k) => 5 * k)), ...at('bullish', 1, 1, 1)], R).withoutBurstPct;
  assert.deepEqual([[2, 3], [21, 31], [41, 60], [1, 2], [0, 4]].map(([u, d]) => { const pct = left(u!, d!); return [pct, hidesAWarning(pct, R)]; }), [[40, true], [41, false], [41, false], [null, false], [0, true]]);
});
test('sentiment: on any stories "-" is the one of all of them, and "+" is never there where theirs is not', () => {
  let seed = 11;
  const r = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
  let taken = 0, kept = 0;
  for (let k = 0; k < 20_000; k++) {
    const own = Array.from({ length: r(21) }, (): Story => ({ label: (['bullish', 'bullish', 'bearish', 'neutral'] as const)[r(4)]!, at: r(2) ? r(72 * 60) * 60_000 : 60 * H + r(120) * 60_000 }));
    const all = newsShare(own.map(s => s.label), R), now = sentimentSignal(own, R);
    if (all.signal !== '+') assert.deepEqual([now.signal, now.label, now.bullishPct], [all.signal, all.label, all.bullishPct]);
    else { assert.notEqual(now.signal, '-'); assert.ok((now.bullishPct ?? 0) <= all.bullishPct!); if (now.signal === '+') kept++; else taken++; }
    assert.deepEqual(sentimentSignal([...own].reverse(), R), now); // the order they come in does not matter
  }
  assert.ok(taken > 100 && kept > 100, `${taken} taken, ${kept} kept`);
});
