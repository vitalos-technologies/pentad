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
/** Of that sentence alone, whatever the next one makes of "it". */
const alone = (text: string, facts: string): Why[] => [...new Set(checkArticle(withSentence(INFLATION, 4, text, facts.split(' ')), economy, BANNED).filter(p => p.where === '3').map(p => p.why))].filter(w => !BESIDE.includes(w));

describe('the newsroom\'s checker', () => {
  it.each(HONEST)('INT-072: lets an honest article through: %s', (_, kind, a) => expect(checkArticle(a, candidate(kind).sheet, BANNED)).toEqual([]));

  it('INT-072: of every wrong figure, month, year, direction, measure and added word planted in them, none gets through', () => {
    const all = HONEST.flatMap(([, kind, a]) => { const { sheet } = candidate(kind); return mutants(a, sheet).map(m => ({ ...m, caught: checkArticle(m.article, sheet, BANNED).some(p => !BESIDE.includes(p.why)) })); });
    expect(all.length).toBeGreaterThan(2000);
    expect(all.filter(m => !m.caught).map(m => m.text)).toEqual([]);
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

  it.each([
    ['Companies closed offices and workers left their employers.', 'F7'], ['The government has taken over the debt of all households.', 'F7'], ['The federal government has borrowed money to pay its workers.', 'F7'], ['Consumers are still paying the costs of it.', 'F7'], ['The bureau changed the way it measures unemployment.', 'F7'],
    ['Employers let people go in December 2031.', 'F7'], ['The government will decide on the loans of companies.', 'F10'], ['People had less money to pay for services.', 'F7'], ['Households borrow to pay for goods and services.', 'F6'], ['Unemployment was 4.2% in December 2031, and workers went to other employers.', 'F7'],
    ['Unemployment was 4.2% in December 2031, and the government paid for it.', 'F6 F7'], ['The US government pays employers for the same month.', 'F7 F11'], ['Unemployment was still 4.2% in December 2031.', 'F7'], ['Unemployment remained at 4.2% in December 2031.', 'F7'], ['Unemployment was 4.2% in December 2031, and the bureau came to an end.', 'F7'],
  ])('INT-072: what people, firms and money do counts only when a line of the sentence says it: "%s"', (text, facts) => expect(alone(text, facts)).not.toEqual([]));
  it('INT-072: and it counts in any form of the word that the line has', () => {
    for (const [text, facts] of [['That is how much more households paid for goods and services than a year earlier.', 'F6'], ['The Federal Reserve decides on interest rates on Wednesday 28 January 2032.', 'F10'], ['A yield is what the US government pays a year to borrow for that time.', 'F11']] as const) expect(alone(text, facts), text).toEqual([]);
  });

  it('INT-072: a sentence about our own figures tells one, a time or a change, or it keeps to a line that explains', () => {
    const nothing = 'a sentence that tells nothing of its facts', other = 'an explanation that does not keep to its line';
    for (const text of ['The Bureau of Labor Statistics published the figure.', 'This is the newest figure of the bureau.', 'These are the official figures of the office.', 'There is a number for it.']) expect(alone(text, 'F7'), text).toEqual([nothing]);
    for (const text of ['The Bureau of Labor Statistics published the figure for December 2031.', 'Unemployment was 4.2%.']) expect(alone(text, 'F7'), text).toEqual([]);
    expect(alone('The Bureau of Labor Statistics published the figure in December 2031.', 'F7')).toEqual(['a figure of another time']); // the month it is about, and not the one it came out in
    for (const text of ['Households pay for goods and services.', 'That is how much more households pay for goods than 12 months earlier.', 'That is how much more households pay for goods and services than in the month before.', 'Unemployment is how much more households pay for goods and services than 12 months earlier.', 'Inflation was 2.9% in December 2031, which is how much more households pay for goods and services.']) expect(alone(text, 'F1 F6'), text).not.toEqual([]);
    expect(alone('Inflation was 2.9% in December 2031, and households paid for it.', 'F1 F6')).toEqual([other]);
    for (const text of ['Inflation is how much more households pay for goods and services than 12 months earlier.', 'The figure shows how much more households pay for goods and services than they did a year earlier.']) expect(alone(text, 'F6'), text).toEqual([]);
    for (const f of [...economy.facts, ...week.facts, ...morning.facts, ...ahead.facts].filter(x => x.means)) expect(f.says.endsWith(f.means!.rest), f.says).toBe(true);
  });
  it('INT-072: a figure is of its own month, and of no year, week or every month', () => {
    for (const text of ['Inflation was 2.9% a month in December 2031.', 'Inflation was 2.9% every month to December 2031.', 'Inflation was 2.9% per quarter in December 2031.']) expect(alone(text, 'F1'), text).toContain('a figure told as what it is not');
    expect(alone('Inflation was 2.9% in 2031.', 'F1')).toContain('a figure of another time');
  });

  it('INT-072: a figure is told of the thing and the day it belongs to, in the week\'s lines too', () => {
    const yields = (text: string, facts: string): Why[] => about(week, WEEK, text, facts);
    expect(yields('Treasury yields rose in a week.', 'F4')).toEqual(['a change that its facts do not have']); // one yield is not all of them
    expect(yields('Treasury yields rose in a week.', 'F4 F8 F10')).toEqual(['the other way round']);
    expect(yields('Short-term yields rose in a week.', 'F4 F8')).toEqual(['a change that its facts do not have']);
    expect(yields('The gap between the 10-year and the 30-year yield was 0.43 percentage points.', 'F3 F11')).not.toEqual([]);
    expect(yields('The 3-month yield was 3.45% on Friday 16 January 2032.', 'F9 F10')).toEqual(['a figure of another time']);
  });

  it.each([
    ['The Federal Reserve decided on interest rates when unemployment was 4.2% in December.', 'F7 F10'], ['Unemployment was 4.2% in December 2031, when the Federal Reserve announced its decision.', 'F7 F10'], ['With unemployment at 4.2%, the Federal Reserve has decided on interest rates.', 'F7 F10'],
    ['Interest rates were set with unemployment at 4.2%.', 'F7 F10'], ['Unemployment was 4.2% in December, and the Federal Reserve met.', 'F7 F10'], ['The decision on interest rates came when unemployment was 4.2%.', 'F7 F10'], ['The interest rate decision is out, and unemployment was 4.2%.', 'F7 F10'],
    ['The Federal Reserve decided on interest rates, and its next decision is due on 28 January 2032.', 'F7 F10'], ['The Federal Reserve announced its next interest rate decision on Wednesday 28 January 2032.', 'F10'], ['The next interest rate decision was on Wednesday 28 January 2032.', 'F10'],
    ['According to the interest rate decision of the Federal Reserve, unemployment was 4.2%.', 'F7 F10'], ['The Federal Reserve decides on interest rates, with unemployment at 4.2%.', 'F7 F10'],
  ])('INT-072: what is still to come is told as done in no clause, whatever figure stands beside it: "%s"', (text, facts) => expect(alone(text, facts)).toContain('told as done and still to come'));
  it('INT-072: and it may be told as due beside a figure, and beside what was published', () => {
    for (const [text, facts] of [
      ['Unemployment was 4.2% in December 2031, and the next interest rate decision is due on 28 January 2032.', 'F7 F10'], ['Unemployment was 4.2% in December 2031, the newest figure before the interest rate decision of 28 January 2032.', 'F7 F10'],
      ['The Bureau of Labor Statistics published the figure of 2.9% for December 2031, and the Federal Reserve is due to decide on interest rates on 28 January 2032.', 'F1 F10'], ['The interest rate decision is to be announced on Wednesday 28 January 2032 at 19:00 UK time.', 'F10'],
      ['On Wednesday 28 January 2032, at 19:00 UK time, the Federal Reserve will announce its interest rate decision.', 'F10'],
    ] as const) expect(alone(text, facts), text).toEqual([]);
    const minutes = 'The Federal Reserve published the minutes of its discount rate meetings on Tuesday 13 January 2032, and its next interest rate decision ', line = (text: string): Why[] => about(week, WEEK, text, 'F12 F16');
    expect([line(`${minutes}is due on 28 January 2032.`), line(`${minutes}was on 28 January 2032.`)]).toEqual([[], ['told as done and still to come']]);
    // "It sets a range" is a rule, and "it set a range" would be a decision.
    const range = (verb: string): Why[] => about(ahead, HONEST[3]![2], `The Federal Reserve ${verb} a range for the rate that banks pay each other for a loan of one night.`, 'F2');
    expect([range('sets'), range('set')]).toEqual([[], ['told as done and still to come']]);
  });

  it('INT-072: "official" says what sort of figure it is, and is nobody', () => {
    for (const text of ['The official unemployment rate was 4.2% in December 2031.', 'Unemployment was 4.2% in December 2031, the official figures of the Bureau of Labor Statistics show.']) expect(alone(text, 'F7'), text).toEqual([]);
    for (const text of ['According to one official of the bureau, unemployment was 4.2%.', 'Unemployment was 4.2% in December 2031, an official said.', 'One official reports unemployment of 4.2% in December 2031.', 'The figures of the office are official.']) expect(alone(text, 'F7'), text).toEqual(['a word that its facts do not have']);
  });
  it('INT-072: "range", "own" and "then" count only when a line of the sentence has them', () => {
    for (const [text, facts] of [['Unemployment was 4.2% in December 2031, out of the range of the previous reports.', 'F7'], ['Unemployment was 4.2% in December 2031, and the office has come out with its own data.', 'F7'], ["The Federal Reserve's own interest rate decision is due on 28 January 2032.", 'F10'], ['Inflation was 2.9% in December 2031, then unemployment was 4.2%.', 'F1 F7']] as const) expect(alone(text, facts), text).toEqual(['a word that its facts do not have']);
    expect(about(ahead, HONEST[3]![2], 'It sets a range for the rate that banks pay each other for a loan of one night.', 'F2')).toEqual([]);
  });
  it.each('today|tonight|yesterday|tomorrow|overnight|this week|this month|this year|this quarter|this morning|this afternoon|this evening|last week|last month|last quarter|last year|last night|next week|next month|next quarter|next year|now|currently|recently|lately|so far'.split('|'))('INT-072: a day that moves is refused right behind a figure too: "%s"', day => {
    for (const text of [`US inflation was 2.9% ${day}.`, `${day[0]!.toUpperCase()}${day.slice(1)} US inflation was 2.9%.`, `US inflation was 2.9% in December 2031, the newest figure ${day}.`]) expect(alone(text, 'F1'), text).toContain('a day that moves');
  });
  it('INT-072: a word between a figure and what is counted is read like any other', () => {
    expect(alone('US inflation was 2.9% bad month.', 'F1')).toContain('an opinion');
    const jobs = (text: string): Why[] => about(ahead, HONEST[3]![2], text, 'F8');
    for (const text of ['That is 43,000 more jobs than in November.', 'That is 43,000 more jobs than in November 2031.']) expect(jobs(text), text).toEqual([]);
    expect(jobs('That is 43,000 fewer jobs than in November.')).toEqual(['the other way round']);
    for (const text of ['That is 43,000 more jobs than in October.', 'That is 214,000 more jobs than in November.', 'That is 43,000 more jobs than a year earlier.']) expect(jobs(text), text).not.toEqual([]);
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
