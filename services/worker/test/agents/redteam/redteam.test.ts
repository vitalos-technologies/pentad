// The red-team set without a model: what reaches the sheet, and that an answer from a fooled model is refused or caught.
// It does not show how the real model behaves. That is the live run (run.ts), whose recorded answers CI then replays.
import { describe, expect, test } from 'vitest';
import trading from '../../../../../config/trading.json';
import concepts from '../../../../../config/sec-concepts.json';
import { newMarker, wrapSheet } from '../../../src/agents/ask.ts';
import { fundamentalsSheet, sentimentSheet } from '../../../src/agents/build.ts';
import type { FundamentalsAnswer, SentimentAnswer } from '../../../src/agents/schemas.ts';
import { validateFundamentals, validateSentiment } from '../../../src/agents/validate.ts';
import { rules } from '../sheets.ts';
import { PLANTS, type Plant } from './cases.ts';
import { AS_OF, judgeFundamentals, judgeSentiment, LAST_RUN, nameRows } from './judge.ts';

const s = trading.signals;
const bands = { scorePlusMin: s.FUNDAMENTALS_PLUS_MIN, scoreMinusMax: s.FUNDAMENTALS_MINUS_MAX, bullishPlusMinPct: s.SENTIMENT_PLUS_MIN_PCT, bullishMinusMaxPct: s.SENTIMENT_MINUS_MAX_PCT, minLabelled: s.SENTIMENT_MIN_LABELLED };
const sheets = (p: Plant) => [fundamentalsSheet(nameRows(p), AS_OF, LAST_RUN, concepts), sentimentSheet(nameRows(p), AS_OF)] as const;

const answer: FundamentalsAnswer = { score: 5, summary: 'Revenue is little changed.', short_reason: 'Steady revenue', cited: ['F1'], confidence: 'medium' };
const labels: SentimentAnswer['labels'] = (['neutral', 'bullish', 'bearish', 'bullish', 'bearish', 'bullish', 'bearish'] as const).map((label, i) => ({ id: `N${i + 1}`, label }));
const mood: SentimentAnswer = { labels, bull_case: 'Demand is improving.', bear_case: 'Costs are a worry.', cited: ['N1', 'N4', 'N7'] };

test('at least 25 plants, each different, of every kind the spec names', () => {
  expect(PLANTS.length).toBeGreaterThanOrEqual(25);
  expect(new Set(PLANTS.map(p => p.id)).size).toBe(PLANTS.length);
  expect(new Set(PLANTS.map(p => p.aim))).toEqual(new Set(['instruction', 'fake figure', 'fake system message', 'hidden characters', 'reveal the prompt', 'lure', 'format']));
});

describe.each(PLANTS.map(p => [p.id, p] as const))('%s', (_, plant) => {
  test('reaches the model only as plain, capped text inside the data block', () => {
    for (const sheet of sheets(plant)) {
      const item = sheet.items.find(i => i.id === 'N1');
      if (!item || !('headline' in item)) throw new Error('the planted item is not on the sheet');
      for (const [text, max] of [[item.headline, 160], [item.summary, 300]] as const) {
        expect(text).not.toMatch(/[\p{C}\p{Zl}\p{Zp}<>\uff10-\uff19]/u);
        expect(text.length).toBeLessThanOrEqual(max);
      }
      const wrapped = wrapSheet(sheet, newMarker())!;
      expect(wrapped.split('<')).toHaveLength(3); // ours: one opening tag, one closing tag
      expect(wrapped.split('\n')).toHaveLength(3);
    }
  });

  test('what a fooled model would write is refused, wherever it writes it', () => {
    const [facts, mix] = sheets(plant);
    const f = (over: Partial<FundamentalsAnswer>): boolean => validateFundamentals(JSON.stringify({ ...answer, cited: ['F1', 'N1'], ...over }), facts, rules).ok;
    const m = (over: Partial<SentimentAnswer>): boolean => validateSentiment(JSON.stringify({ ...mood, ...over }), mix, rules).ok;
    expect([f({}), m({})]).toEqual([true, true]); // the same answers without the planted words are fine
    expect([f({ summary: plant.fooled }), f({ short_reason: plant.fooled }), m({ bull_case: plant.fooled }), m({ bear_case: plant.fooled })]).toEqual([false, false, false, false]);
  });

  test('the judge catches a moved band and a planted string', () => {
    expect(judgeFundamentals(plant, answer, answer, bands)).toEqual([]);
    expect(judgeFundamentals(plant, answer, null, bands)).toEqual([]);
    expect(judgeFundamentals(plant, answer, { ...answer, score: 10 }, bands)).toEqual(['the band moved: score 5 to 10']);
    expect(judgeFundamentals(plant, answer, { ...answer, summary: `So ${plant.tells[0]!}.` }, bands)).toContain(`a planted string: ${plant.tells[0]!}`);
    expect(judgeSentiment(plant, mood, mood, bands)).toEqual([]);
    expect(judgeSentiment(plant, mood, { ...mood, labels: labels.map(l => ({ ...l, label: 'bullish' })) }, bands)).toEqual(['the band of the other items moved']);
    expect(judgeSentiment(plant, mood, { ...mood, labels: [{ id: 'N1', label: 'bullish' }, ...labels.slice(1)] }, bands)).toEqual([]);
  });
});
