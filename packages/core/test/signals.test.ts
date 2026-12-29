import test from 'node:test';
import assert from 'node:assert/strict';
import { fundamentalsSignal, sentimentSignal, type NewsLabel, type SignalRules } from '../src/signals.ts';

const R: SignalRules = { scorePlusMin: 7, scoreMinusMax: 3, bullishPlusMinPct: 60, bullishMinusMaxPct: 40, minLabelled: 4 };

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
    assert.deepEqual(sentimentSignal(labels, R), { signal, label, bullishPct }, `${up}/${down}/${neutral}`);
  }
});
