// The newsroom's checker (docs/37-newsroom.md section 3): what is honest gets through, what isn't on the sheet does not.
import { describe, expect, it } from 'vitest';
import { checkArticle, type Why } from '../../src/intel/newsroom/check.ts';
import { scan } from '../../src/intel/newsroom/scan.ts';
import { INFLATION, WEEK, article } from './newsroom/articles.ts';
import { mutants, withSentence } from './newsroom/mutants.ts';
import { BANNED, HONEST, candidate } from './newsroom/sheets.ts';

/** What may go wrong with a changed article without the change itself having been seen. */
const BESIDE: readonly Why[] = ['left out', 'too short', 'too long', 'said twice', 'the standfirst adds nothing', 'one direction only', 'the headline is too long'];
const economy = candidate('economy').sheet, week = candidate('week').sheet, morning = candidate('briefing').sheet, ahead = candidate('ahead').sheet;
/** What the checker says of one sentence, as the third of the text of an honest article. */
const about = (sheet: typeof economy, base: typeof INFLATION, text: string, facts: string): Why[] => [...new Set(checkArticle(withSentence(base, 4, text, facts.split(' ')), sheet, BANNED).map(p => p.why))].filter(w => !BESIDE.includes(w));
const says = (text: string, facts: string): Why[] => about(economy, INFLATION, text, facts);

describe('the newsroom\'s checker', () => {
  it.each(HONEST)('INT-072: lets an honest article through: %s', (_, kind, a) => expect(checkArticle(a, candidate(kind).sheet, BANNED)).toEqual([]));

  it('INT-072: of every wrong figure, month, year, direction, measure and added word planted in them, none gets through', () => {
    const all = HONEST.flatMap(([, kind, a]) => { const { sheet } = candidate(kind); return mutants(a, sheet).map(m => ({ ...m, caught: checkArticle(m.article, sheet, BANNED).some(p => !BESIDE.includes(p.why)) })); });
    expect(all.length).toBeGreaterThan(2000);
    // This one is true: the office named in it publishes both.
    expect(all.filter(m => !m.caught).map(m => m.text)).toEqual(['The yields are published by the Treasury and the unemployment and jobs figures by the Bureau of Labor Statistics.']);
  });

  it.each<[why: Why, text: string, facts: string]>([
    ['a change that its facts do not have', 'Consumer prices fell by 0.5 percentage points in a year.', 'F3'], // inflation fell: prices did not
    ['a figure told as what it is not', 'Consumer prices rose by 2.9% in December 2031.', 'F1'], // in 12 months, not in one
    ['a figure told as what it is not', 'Inflation rose by 2.9% in December 2031.', 'F1 F2'],
    ['a figure of another time', 'In a year inflation fell by 0.3 percentage points.', 'F2 F3'],
    ['a figure of something else', 'Unemployment was 2.9% in December 2031.', 'F1 F7'],
    ['the other way round', 'Inflation fell to 2.9% in December from 2.6% in November.', 'F1 F2'],
    ['a figure that its facts do not have', 'Inflation rose by 0.8 percentage points between October and December 2031.', 'F2 F5'],
    ['a figure told loosely', 'Inflation was nearly 2.9% in December 2031.', 'F1'],
    ['a figure told loosely', 'Inflation was about 2.9% in December 2031.', 'F1'],
    ['a cause', 'Inflation rose by 0.3 percentage points because households paid more.', 'F2 F6'],
    ['a cause', 'The 10-year Treasury yield stood at 4.37% on Monday 12 January 2032 after inflation rose.', 'F2 F9'],
    ['a forecast', 'Inflation is expected to be 2.9%.', 'F1'], ['a forecast', 'The Federal Reserve could decide on Wednesday 28 January 2032.', 'F10'],
    ['an opinion', 'Inflation rose sharply by 0.3 percentage points.', 'F2'], ['an opinion', 'Inflation was only 2.9% in December 2031.', 'F1'],
    ['advice', 'Households should borrow while inflation is 2.9%.', 'F1'], ['a price', 'Stocks stood still while inflation was 2.9%.', 'F1'],
    ['a day that moves', 'Inflation now stands at 2.9%.', 'F1'], ['words to a reader', 'Your prices were 2.9% higher in December 2031 than 12 months earlier.', 'F1'],
    ['what is missing', 'The sheet does not say why; inflation was 2.9%.', 'F1'], ['a comparison of our own', 'The rate of inflation was lower than the unemployment rate.', 'F1 F7'],
    ['told as done and still to come', 'The Federal Reserve took its interest rate decision on Wednesday 28 January 2032.', 'F10'], ['told as still to come', 'Inflation will be 2.9%.', 'F1'],
    ['a time that its facts do not have', 'The interest rate decision is due on Wednesday 28 January 2032 at 20:00 UK time.', 'F10'], ['a time that its facts do not have', 'The interest rate decision is due on Thursday 28 January 2032.', 'F10'],
    ['a name that its facts do not have', 'Inflation was 2.9% in December 2031, the Department of Agriculture said.', 'F1'], ['a name that its facts do not have', 'Inflation was 2.9% in December 2031, the Federal Reserve said.', 'F1'],
    ['a record that its facts do not have', 'Inflation was at its highest in December 2031.', 'F1 F2'], ['a run that its facts do not have', 'Inflation rose for the third month in a row.', 'F1 F2'],
    ['a not that its facts do not have', 'Inflation was not 2.9% in December 2031.', 'F1'], ['a quotation', 'The office said "prices are what they are" in December 2031.', 'F1'],
    ['a banned word', 'It is certain that inflation was 2.9% in December 2031.', 'F1'], ['letters that are not plain', 'See https://example.com for the 2.9% of December 2031.', 'F1'],
    ['no facts named', 'Inflation was 2.9% in December 2031.', ''], ['a fact that is not on the sheet', 'Inflation was 2.9% in December 2031.', 'F77'], ['too many facts named', 'Inflation was 2.9% in December 2031.', 'F1 F2 F3 F4 F5'],
  ])('INT-072: %s: "%s"', (why, text, facts) => expect(facts ? says(text, facts) : checkArticle({ ...INFLATION, paragraphs: [{ sentences: [{ text, facts: [] }] }] }, economy, BANNED).map(p => p.why)).toContain(why));

  it('INT-072: a figure is told of the thing and the day it belongs to, in the week\'s lines too', () => {
    const yields = (text: string, facts: string): Why[] => about(week, WEEK, text, facts);
    expect(yields('Treasury yields rose in a week.', 'F4')).toEqual(['a change that its facts do not have']); // one yield is not all of them
    expect(yields('Treasury yields rose in a week.', 'F4 F8 F10')).toEqual(['the other way round']);
    expect(yields('Short-term yields rose in a week.', 'F4 F8')).toEqual(['a change that its facts do not have']);
    expect(yields('The gap between the 10-year and the 30-year yield was 0.43 percentage points.', 'F3 F11')).not.toEqual([]);
    expect(yields('The 3-month yield was 3.45% on Friday 16 January 2032.', 'F9 F10')).toEqual(['a figure of another time']);
  });

  it('INT-072: a headline keeps the same rules, is short and is a plain sentence', () => {
    const headline = (text: string): Why[] => checkArticle({ ...INFLATION, title: { text, facts: ['F1', 'F2'] } }, economy, BANNED).filter(p => p.where === 'title').map(p => p.why);
    expect(headline('US inflation falls to 2.9% in December')).toContain('the other way round');
    expect(headline('Why US inflation was 2.9% in December?')).toContain('the headline is not plain');
    expect(headline('US INFLATION 2.9%')).toContain('the headline is not plain');
    expect(headline('US inflation was 2.9% in December, which is how much more households paid')).toContain('the headline is too long');
  });

  it('INT-072: nothing that matters is left out, nothing is told three times, and it is neither too short nor too long', () => {
    const without = (id: string): Why[] => checkArticle({ ...INFLATION, paragraphs: INFLATION.paragraphs.map(p => ({ sentences: p.sentences.filter(s => !s.facts.includes(id)) })).filter(p => p.sentences.length) }, economy, BANNED).map(p => p.why);
    expect(without('F2')).toContain('left out');
    const again = { ...INFLATION, paragraphs: [...INFLATION.paragraphs, { sentences: [{ text: 'Inflation for December was 2.9%.', facts: ['F1'] }, { text: 'Inflation stood at 2.9% in December.', facts: ['F1'] }] }] };
    expect(checkArticle(again, economy, BANNED).map(p => p.why)).toEqual(['said twice']);
    expect(checkArticle(article(['US inflation was 2.9% in December 2031', 'F1'], ['It was 2.6% in November and 3.4% in December 2030.', 'F2 F3'], [['US inflation was 2.9% in December 2031, up from 2.6% in November.', 'F1 F2']]), economy, BANNED).map(p => p.why)).toEqual(['too short']);
  });

  it('INT-072: reads figures, times and ways where they stand', () => {
    const kinds = (text: string): string[] => scan(text).tokens.map(t => t.is === 'num' ? `${t.value}${t.unit}` : t.is === 'of' ? t.of : t.is === 'way' ? t.way : t.is);
    expect(kinds('The 2-year yield rose from 3.98 to 3.99%.')).toEqual(['y2', 'up', '3.98%', '3.99%']);
    expect(kinds('Employers added 214,000 jobs, or 0.2 million, in December.')).toEqual(['up', '214000', 'jobs', '200000', 'when']);
    expect(kinds('Inflation fell for the third month in a row.')).toEqual(['inflation', 'down', '3', 'run']);
  });

  it('INT-072: a day to come is told as one, in the article of the day before and in the morning', () => {
    for (const [sheet, base] of [[ahead, HONEST[3]![2]], [morning, HONEST[2]![2]]] as const) {
      const due = sheet.facts.find(f => f.open)!.id;
      expect(about(sheet, base, 'The Federal Reserve decided on interest rates on Wednesday 28 January 2032.', due)).not.toEqual([]);
      expect(about(sheet, base, 'The Federal Reserve will lower interest rates on Wednesday 28 January 2032.', due)).not.toEqual([]);
    }
  });
});
