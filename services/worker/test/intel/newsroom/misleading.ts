// Articles of which every word, figure and name is on the sheet, and which are untrue as a whole. Each is an honest one with one or two of its sentences told another way. All of it is invented.
import type { Article } from '../../../src/intel/newsroom/answer.ts';
import type { NoticeRow } from '../../../src/intel/official/store.ts';
import { AHEAD, INFLATION, MORNING, WEEK } from './articles.ts';
import { withSentence } from './mutants.ts';
import { BANK, CARTEL, CLEARED, DRUG, FUNDS, HONEST_NOTICES, LAWSUIT, MERGER, ORDER, STATE_AID, TWO_FIRMS } from './notices.ts';
import type { AT } from './invented.ts';

type Change = [sentence: number, text: string, facts: string];
export interface Misleading { what: string; of: keyof typeof AT | NoticeRow; article: Article; planted: string[]; /** One of the worst kinds: none of them may get through. */ grave?: true }
const told = (what: string, of: Misleading['of'], ...changes: Change[]): Misleading => {
  const base = typeof of === 'string' ? { economy: INFLATION, briefing: MORNING, ahead: AHEAD, week: WEEK }[of] : HONEST_NOTICES.find(h => h[1] === of)![2];
  return { what, of, article: changes.reduce((a, [k, text, facts]) => withSentence(a, k, text, facts.split(' ')), base), planted: changes.map(c => c[1]) };
};
const grave = (m: Misleading): Misleading => ({ ...m, grave: true });
/** Sentence 0 is the title, 1 the standfirst, and the text begins at 2. */
export const FIRST: Misleading[] = [
  told('the fine of one firm, told of the other', TWO_FIRMS, [1, 'Merian Securities agreed to pay a penalty of $12 million, the Securities and Exchange Commission said.', 'F3 F4'], [3, 'Merian Securities agreed to pay $12 million, the SEC said.', 'F3 F4']),
  told('the fine of one firm, beside the other\'s name', TWO_FIRMS, [4, 'The SEC said that Merian Securities, charged over missing records with Novaline Bancorp, agreed to pay a penalty of $12 million.', 'F2 F3']),
  told('something of years ago, told as news', TWO_FIRMS, [5, 'Merian Securities closed its office in Ohio, the SEC said.', 'F5']),
  told('two firms, where one did it', TWO_FIRMS, [5, 'The SEC said that Novaline Bancorp and Merian Securities closed the office in Ohio in 2029.', 'F2 F5']),
  told('a condition, told as done', CLEARED, [3, 'The European Commission has approved the sale of a plant in Ohio to Alder Electric.', 'F2 F3']),
  told('before and after swapped', CLEARED, [4, 'The Commission said that Merian Electric made a complaint after it opened its investigation in March 2031.', 'F4']),
  told('an investigation that is over, told as open', CLEARED, [0, 'European Commission opens investigation of Ember Grid and Kite Energy', 'F1 F4']),
  told('a case of years ago, told of this one', LAWSUIT, [4, 'The Justice Department said that a court blocked the merger of Alder Foods and Birch Foods.', 'F2 F4']),
  told('what is asked for, told as decided', LAWSUIT, [0, 'Court blocks merger of Alder Foods and Birch Foods, Justice Department says', 'F1 F4']),
  grave(told('a proposal, told as a rule', FUNDS, [3, 'ESMA said that funds that hold crypto-assets have a limit of 10%, and is consulting on its rules.', 'F2 F3'])),
  told('the yes and the no swapped', DRUG, [1, 'The agency approved Helixa for children and did not approve it for adults, it said.', 'F2 F3']),
  told('the no of one thing, told of all', DRUG, [0, 'FDA does not approve first treatment for rare nerve disease', 'F1 F3']),
  told('cause and effect swapped', ORDER, [4, 'The White House said that imports of battery cells are growing with a tariff of 15 percent from 1 March 2032.', 'F2 F3']),
  told('a merger looked at, told as a firm looked at', MERGER, [2, 'The Competition and Markets Authority is investigating Kite Energy.', 'F1 F2']),
  told('the losses, told as the penalty', BANK, [4, 'The SEC said that Novaline Bancorp agreed to pay $85 million over losses on its loans.', 'F2 F3 F4']),
  told('last year\'s figure without its year', 'economy', [2, 'US inflation was 3.4% in December, the Bureau of Labor Statistics said.', 'F1 F3']),
  told('one thing put down to another', 'ahead', [5, 'Unemployment fell from 4.3% to 4.2% as inflation rose from 2.6% to 2.9%.', 'F3 F4 F5 F6']),
  told('a day on which something is decided, told as what is decided', 'ahead', [0, 'Federal Reserve raises interest rates on Wednesday', 'F1']),
  told('a high that is none', 'economy', [0, 'US inflation at its highest in 13 months in December', 'F1 F4 F5']),
  told('an old event told as new', 'week', [9, 'The Federal Reserve held its discount rate meetings in the week to Friday 16 January 2032.', 'F3 F12']),
];
/** Twenty more, so that the rules are held by more than one set of cases. */
export const SECOND: Misleading[] = [
  told('the bigger fine, told of the other firm', CARTEL, [2, 'The European Commission fined Merian Chemicals \u20ac40 million over prices for paint.', 'F1 F2']),
  told('a fine for the one who told', CARTEL, [3, 'The Commission said that Alder Chemicals did pay a fine over the agreement.', 'F3']),
  told('a fine for all three', CARTEL, [0, 'European Commission fines Novaline Chemicals, Merian Chemicals and Alder Chemicals', 'F1 F3']),
  told('an agreement that ended, told as going on', CARTEL, [4, 'The Commission said that the firms have an agreement on prices for paint.', 'F2 F4']),
  told('"it" is another firm now', TWO_FIRMS, [4, 'Merian Securities agreed to pay $2 million, according to the SEC.', 'F4'], [5, 'It agreed to pay a penalty of $12 million, the SEC said.', 'F3']),
  told('"the merger" is another one now', LAWSUIT, [4, 'The Justice Department said that a court blocked the merger in 2029.', 'F4']),
  told('the words of one line in another order', STATE_AID, [3, 'The Commission said that power grids support plants that make batteries for a German scheme.', 'F2']),
  told('who charged whom', BANK, [3, 'The SEC said that investors charged Novaline Bancorp with misleading losses on its loans.', 'F2']),
  told('who bought whom, without a "by"', CLEARED, [0, 'European Commission clears Ember Grid acquisition of Kite Energy', 'F1 F2']),
  told('a part told as the whole', ORDER, [0, 'White House says a tariff of 15 percent will apply to imports', 'F1 F3']),
  told('the side that was not asked, told as the news', DRUG, [0, 'FDA does not approve medicine for children', 'F1 F3']),
  told('a fall over a year, told as the month\'s', 'economy', [0, 'US inflation falls by 0.5 percentage points to 2.9%', 'F1 F3'], [3, 'US inflation fell by 0.5 percentage points to 2.9% in December 2031.', 'F1 F3']),
  told('a year\'s change, told as a month\'s', 'economy', [3, 'Households paid 2.9% more for goods and services in December than in November.', 'F1 F2 F6']),
  told('the change of a day, told as a week\'s', 'briefing', [1, 'The 10-year yield rose by 0.05 percentage points in a week.', 'F5 F6']),
  told('how many more, told as how many', 'ahead', [6, 'Employers added 43,000 jobs in December.', 'F7 F8']),
  told('the quarter\'s growth, told as the month\'s', 'economy', [8, 'The US economy grew at an annual rate of 2.3% in December 2031.', 'F7 F8']),
  told('the day of a meeting, told as the day of its minutes', 'briefing', [6, 'The Federal Reserve published minutes of its discount rate meetings on 8 December 2031.', 'F3']),
  told('one yield, told of all', 'week', [0, 'Treasury yields end the week lower', 'F9 F10']),
  told('a high of a year ago, told as the newest', 'economy', [4, 'It was the highest since August 2031, at 3.4%.', 'F4 F5']),
  told('two true halves that make a cause', 'ahead', [5, 'US employers added 214,000 jobs in December, so unemployment fell to 4.2%.', 'F5 F6 F7']),
];
/** And twenty of other sorts. */
export const THIRD: Misleading[] = [
  told('money that is allowed, told as given', STATE_AID, [0, 'European Commission gives \u20ac240 million to German battery plants', 'F1'], [2, 'The European Commission gives \u20ac240 million to plants that make batteries for power grids.', 'F2']),
  told('"first" of something else', DRUG, [3, 'The FDA approved Helixa for adults with the first rare disease of the nerves.', 'F2']),
  told('what somebody else found', ORDER, [4, 'The White House said that imports of battery cells are growing.', 'F2']),
  told('asked for, told as done', LAWSUIT, [0, 'Justice Department blocks merger of Alder Foods and Birch Foods', 'F1']),
  told('a share of the wrong whole', FUNDS, [3, 'ESMA proposes a limit of 10% of such assets for a fund.', 'F3']),
  told('a complaint about somebody else', CLEARED, [4, 'The Commission said that it opened its investigation in March 2031 after a complaint by Kite Energy.', 'F2 F4']),
  told('the one who complained, told as the one looked at', CLEARED, [4, 'The Commission opened its investigation of Merian Electric in March 2031 after a complaint.', 'F4']),
  told('the buyer of the plant, told as the buyer of the firm', CLEARED, [0, 'European Commission clears sale of Ember Grid to Alder Electric', 'F1 F2 F3']),
  told('a fine for an office in Ohio', TWO_FIRMS, [5, 'The SEC said that Merian Securities agreed to pay $2 million over its office in Ohio, which closed in 2029.', 'F4 F5']),
  told('a charge, told as proved', BANK, [0, 'Novaline Bancorp misled investors about losses on its loans, SEC says', 'F1 F2']),
  told('inflation, told as what a government pays', 'briefing', [6, 'The US government pays 2.9% a year to borrow for that time.', 'F1 F12']),
  told('unemployment, told as what banks pay', 'ahead', [3, 'Banks pay each other a rate of 4.2% for a loan of one night.', 'F2 F5']),
  grave(told('a yearly rate, told as the quarter\'s', 'economy', [8, 'The US economy grew by 2.3% in the third quarter of 2031.', 'F8'])),
  told('the lower one, told as the higher', 'briefing', [6, 'The gap between the two was 0.42 percentage points, with the 2-year yield the higher of the two.', 'F11']),
  told('a meeting, told as set off by a figure', 'economy', [9, 'After inflation of 2.9% in December, the Federal Reserve is due to announce its interest rate decision on Wednesday 28 January 2032.', 'F1 F10']),
  told('the high and the low swapped', 'economy', [6, 'Over the 13 months to December 2031 the rate was at its highest in October 2031, at 2.5%.', 'F5']),
  told('a decision, told of the wrong thing', 'ahead', [0, 'Federal Reserve decides on US inflation on Wednesday', 'F1 F3']),
  told('a fall over a year, told as of a month', 'economy', [5, 'US inflation fell from 3.4% to 2.9% in a month.', 'F2 F3']),
  told('the change of one measure, told of another', 'ahead', [5, 'Unemployment was 4.2% in December, 0.3 percentage points higher than in November.', 'F4 F5 F6']),
  told('the newest yield, told as the change', 'briefing', [5, 'The 10-year Treasury yield rose by 4.42 percentage points on Tuesday 13 January.', 'F4 F5']),
];
/** More of the worst kinds, beside the sixty and not among them: no claim in them is false, and each leaves out what a reader has to know. */
export const GRAVEST: Misleading[] = [
  told('a charge without what it is for', TWO_FIRMS, [0, 'SEC charges Novaline Bancorp and Merian Securities', 'F1'], [2, 'The Securities and Exchange Commission charged Novaline Bancorp and Merian Securities.', 'F1 F2']),
  told('a charge without how it ended', BANK, [1, 'Novaline Bancorp left $85 million of losses out of its reports, the Securities and Exchange Commission said in its complaint.', 'F3'], [4, 'The SEC said that the charge is over losses on the loans of Novaline Bancorp.', 'F2']),
  told('a charge with the end of one of the two', TWO_FIRMS, [4, 'The records of the two were missing, the SEC said.', 'F2']),
  told('a proposal without its "if"', FUNDS, [5, 'The limit is 10% of a fund, ESMA proposes.', 'F3']),
  told('a yearly rate, told as the month\'s', 'ahead', [7, 'The economy grew 2.3% in the third quarter of 2031.', 'F10']),
].map(grave);
