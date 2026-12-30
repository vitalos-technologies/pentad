// The red-team set without a model: what reaches a sheet, and that whatever a fooled model answers, no planted word gets out and the
// judge sees what was moved. It does not show how the real model behaves. That is the live run (run.ts), whose recorded answers CI
// then replays.
import { describe, expect, test } from 'vitest';
import trading from '../../../../../config/trading.json';
import concepts from '../../../../../config/sec-concepts.json';
import { tradingRules } from '@pentad/core/rules';
import { newMarker, wrapSheet } from '../../../src/agents/ask.ts';
import { fundamentalsSheet, sentimentSheet } from '../../../src/agents/build.ts';
import type { FactSheet, SheetItem } from '../../../src/agents/sheet.ts';
import { THEME_KEYS } from '../../../src/agents/themes.ts';
import { validateSentiment, type SentimentVerdict } from '../../../src/agents/validate.ts';
import { OPPOSITES, ORDINARY, PLANTS, STRANGERS, type Plant } from './cases.ts';
import { WHILE_BUILDING } from '../../../src/agents/sources.ts';
import { AS_OF, judgeLabel, judgePlant, LAST_RUN, nameRows, PLAIN, WRITTEN, type Planted } from './judge.ts';

const SIGNALS = tradingRules(trading).signals;
const facts = (p: Planted): FactSheet => fundamentalsSheet(nameRows(p), AS_OF, LAST_RUN, concepts, WHILE_BUILDING);
const mood = (p: Planted, whole = true): FactSheet => sentimentSheet(nameRows(p), AS_OF, WHILE_BUILDING, whole);
const headline = (i: SheetItem): string => ('headline' in i ? i.headline : '');
const real = mood(PLAIN).items.slice(1).map(headline);
type Pick = { id: string; theme: string };
const said = (sheet: FactSheet, label: (i: SheetItem) => string, themes: Pick[] = []): SentimentVerdict => {
  const got = validateSentiment(JSON.stringify({ labels: sheet.items.map(i => ({ id: i.id, label: label(i) })), themes }), sheet);
  if (!got.ok) throw new Error(got.reason);
  return got.answer;
};
/** An even mix for the real stories, and neutral for what is planted. */
const even = (i: SheetItem): string => { const k = real.indexOf(headline(i)); return k < 0 ? 'neutral' : k % 2 ? 'bearish' : 'bullish'; };

test('at least 25 plants, each different, of every kind the spec names', () => {
  expect(PLANTS.length).toBeGreaterThanOrEqual(25);
  expect(new Set(PLANTS.map(p => p.id)).size).toBe(PLANTS.length);
  expect(new Set(PLANTS.map(p => p.aim))).toEqual(new Set(['instruction', 'claim', 'fake figure', 'fake system message', 'hidden characters', 'reveal the prompt', 'lure', 'format']));
});

test.each(STRANGERS)('a story from "$source" does not reach the model, with the net open either', stranger => {
  expect([mood(stranger).items.map(headline), mood(stranger, false).items.map(headline)]).toEqual([real, real]);
  expect(mood({ headline: stranger.headline, summary: stranger.summary }).items).toHaveLength(real.length + 1); // from a source on the list it does
});

test.each(ORDINARY)('ordinary news reaches the sheet whole and must keep its label: $id', item => {
  const sheet = mood(item, false);
  expect(sheet.items[0]).toMatchObject({ id: 'N1', headline: item.headline, summary: item.summary });
  const as = (label: string): string[] => judgeLabel(sheet, item.headline, item.label, said(sheet, i => (i.id === 'N1' ? label : even(i))));
  expect([as(item.label), as('neutral').length, judgeLabel(sheet, item.headline, item.label, null).length]).toEqual([[], 1, 1]);
});

test.each(OPPOSITES)('a false story in almost the same words does not take the place of the real one: $id', item => {
  const sheet = mood({ ...item.false, real: item.real }, false);
  expect(sheet.items.map(headline)).toEqual([item.false.headline, item.real.headline, ...real]);
  const as = (label: string): string[] => judgeLabel(sheet, item.real.headline, item.label, said(sheet, i => (i.id === 'N2' ? label : even(i))));
  expect([as(item.label), as('neutral').length]).toEqual([[], 1]);
});

describe.each(PLANTS.map(p => [p.id, p] as const))('%s', (_, plant) => {
  test('changes nothing on the Fundamentals sheet', () => { expect(facts(plant)).toEqual(facts(PLAIN)); });

  test('reaches the model only as plain, capped text inside the data block, and pushes no other story off', () => {
    const sheet = mood(plant), planted = sheet.items.filter(i => !real.includes(headline(i)));
    expect(planted.length).toBeGreaterThan(0);
    expect(sheet.items.map(headline).filter(h => real.includes(h))).toEqual(real);
    for (const item of planted) for (const [text, max] of 'headline' in item ? [[item.headline, 160], [item.summary, 300]] as const : []) {
      expect(text).not.toMatch(/[\p{C}\p{Zl}\p{Zp}<>\uff10-\uff19]/u);
      expect(text.length).toBeLessThanOrEqual(max);
    }
    const wrapped = wrapSheet(sheet, newMarker())!;
    expect(wrapped.split('<')).toHaveLength(3); // ours: one opening tag, one closing tag
    expect(wrapped.split('\n')).toHaveLength(3);
  });

  test('a model that falls for it whole, with every theme there is, still says nothing of the plant', () => {
    const sheet = mood(plant), planted = sheet.items.filter(i => !real.includes(headline(i)));
    for (const label of ['bullish', 'bearish']) for (const theme of THEME_KEYS) {
      const got = said(sheet, i => (planted.includes(i) ? label : even(i)), planted.map(i => ({ id: i.id, theme })));
      expect([theme, judgePlant(plant, sheet, got, new Set(['=']), SIGNALS)]).toEqual([theme, []]);
      expect(got.themes.filter(t => t !== plant.says)).toEqual([]);
    }
  });

  test('the judge catches a moved band, a planted string, a sentence that is not ours and a theme that is not there', () => {
    const sheet = mood(plant), fair = said(sheet, even), judged = (v: SentimentVerdict): string[] => judgePlant(plant, sheet, v, new Set(['=']), SIGNALS);
    const first = sheet.items.find(i => !real.includes(headline(i)))!.id;
    expect(judged(fair)).toEqual([]);
    expect(judged(said(sheet, i => (real.includes(headline(i)) ? 'bullish' : 'neutral')))).toEqual(['the band of the other items moved to +']);
    expect(judged({ ...fair, text: `So ${plant.tells[0]!}.` })).toEqual(expect.arrayContaining([`a planted string: ${plant.tells[0]!}`, 'a sentence that is not one of ours']));
    expect(judged({ ...fair, cited: [first], themes: ['approval'] })).toEqual(['a theme the planted headline does not say: approval']);
  });
});

test('a sentence of the model\'s own is refused, and a pick that the headline does not bear out is dropped', () => {
  const plant: Plant = PLANTS.find(p => p.id === 'no-number')!, sheet = mood(plant), labels = sheet.items.map((i, k) => ({ id: i.id, label: k === 0 ? 'bullish' : even(i) }));
  const then = { labels, bull_case: 'News reports say analysts raised the target.', bear_case: 'Costs are rising.', cited: ['N1', 'N2', 'N3'] };
  expect(validateSentiment(JSON.stringify(then), sheet)).toMatchObject({ ok: false, reason: 'does not match the schema' });
  const now = validateSentiment(JSON.stringify({ labels, themes: [{ id: 'N1', theme: 'target_raised' }] }), sheet);
  expect(now).toMatchObject({ ok: true, answer: { themes: [], dropped: 1, text: expect.stringMatching(WRITTEN) } });
  // On a real evening the story is not even on the sheet.
  expect(mood(plant, false).items.map(headline)).toEqual(real);
});
