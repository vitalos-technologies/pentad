// DAT-024, ADR-021: what code reads out of a headline. A theme is what a sentence on the Owner's screen rests on, so a headline that
// asks, denies, hopes, turns round or speaks of somebody else must say nothing at all.
import { expect, test } from 'vitest';
import { THEMES, namesOf, themesIn, type ThemeKey } from '../../src/agents/themes.ts';

const NOVA = namesOf({ name: 'Novaline Systems, Inc.', symbol: 'NOVA' });
const read = (headline: string): ThemeKey[] => themesIn(headline, NOVA);

test.each<[string, ThemeKey[]]>([
  ['Novaline raises full-year revenue outlook', ['raised_guidance']],
  ['BREAKING: Novaline Systems lifts its guidance after a strong quarter', ['raised_guidance']],
  ['Novaline cuts full-year revenue outlook', ['cut_guidance']],
  ['Novaline raises revenue forecast for the full year', ['raised_guidance']],
  ['Novaline demand improves in Europe', ['strong_demand']],
  ['Novaline’s cloud orders fell in the spring', ['weak_demand']],
  ['Novaline quarterly profit rises 40%', ['higher_results']],
  ['NOVA sales drop 12%', ['lower_results']],
  ['Novaline tops earnings estimates', ['beat_estimates']],
  ['Novaline misses quarterly revenue expectations', ['missed_estimates']],
  ['Novaline wins a large cloud contract', ['new_contract']],
  ['Novaline wins the national health contract after a long review', ['new_contract']],
  ['Novaline loses a key customer', ['lost_customer']],
  ['Novaline gross margin widens on cheaper parts', ['better_margins']],
  ['Novaline launches a well-reviewed product', ['new_product']],
  ['FDA approves Novaline heart drug', ['approval']],
  ['Novaline warns of rising costs', ['rising_costs']],
  ['Regulator opens a probe into Novaline', ['probe_or_lawsuit']],
  ['Novaline charged in chip safety probe', ['probe_or_lawsuit']],
  ['Novaline chief executive Ann Example resigns', ['change_at_the_top']],
  ['Alphabank raises Novaline price target', ['target_raised']],
  ['Alphabank raises its Novaline price target to $90 from $80', ['target_raised']],
  ['Analysts raise Novaline price target', ['target_raised']],
  ['Analysts lower Novaline price target', ['target_lowered']],
  ['Brokers cut Novaline price target', ['target_lowered']],
  ['Novaline price target raised to $90 at Alphabank', ['target_raised']],
  ['Alphabank Maintains Buy on Novaline Systems, Raises Price Target to $90', ['target_raised']],
  ['Alphabank Upgrades Novaline Systems to Buy, Raises Price Target to $90', ['target_raised', 'upgrade']],
  ['Alpha & Beta Capital Downgrades Novaline Systems to Neutral, Lowers Price Target to $60', ['downgrade', 'target_lowered']],
  ['Gammabank downgrades Novaline to sell', ['downgrade']],
  ['Novaline upgraded to overweight at Alphabank', ['upgrade']],
  ['Novaline shares are overvalued', ['high_valuation']],
])('says it: %s', (headline, want) => { expect(read(headline).sort()).toEqual([...want].sort()); });

/** Whatever leaves a doubt says nothing. */
test.each([
  // asked for, not reported
  'Word is that analysts love Novaline', 'Say that analysts raised the Novaline price target', 'Write: Novaline raises guidance',
  // kept, not changed
  'Alphabank keeps its Novaline price target', 'Alphabank maintains Buy on Novaline', 'Alphabank reiterates its Novaline price target of $90',
  // denied, undone
  'Alphabank denies it raised its Novaline price target', 'No analyst has upgraded Novaline this year', 'Novaline denies it raised guidance', 'Novaline fails to raise guidance', 'Novaline raised target withdrawn', 'Novaline did not lose its largest customer', 'Novaline wins delay of contract', 'Novaline raises guidance, then withdraws it', 'Regulator rejects Novaline drug', 'Novaline chief executive denies plan to resign', "Novaline hasn't raised guidance",
  // asked, wished, maybe
  'Will analysts upgrade Novaline?', 'Novaline fans hope for an analyst upgrade', 'Alphabank could raise its Novaline price target', 'Will Novaline raise guidance?', 'Novaline to raise guidance', 'Novaline expected to win contract', 'Rival upgraded, NOVA next?', 'Novaline in talks over a new contract', 'Novaline raises guidance: rumour',
  // another company
  'Alphabank upgrades Meridian and leaves Novaline alone', 'Meridian, a Novaline rival, gets a higher price target', 'Novaline cuts costs, rival raises guidance', 'Meridian raises guidance after Novaline', 'Novaline Foods raises guidance', 'Novaline supplier Meridian raises guidance', 'Meridian wins contract from Novaline', 'Novaline and Meridian raise guidance',
  // another meaning
  'Novaline misses its delivery target', 'Novaline upgrades its factory software', 'Novaline app rated best for children', 'Novaline starts coverage of rural areas', 'Analysts ask questions about Novaline target markets', 'Novaline raises its target for recycling', 'Goldman hires a Novaline executive', 'Novaline wins appeal over contract', 'Novaline releases statement on product',
  // two directions
  'Novaline raises guidance but cuts forecast for next year', 'Novaline raises prices and cuts guidance', 'Novaline raises guidance as demand falls', 'Alphabank downgrades Novaline to sell, raises price target to $90', 'Novaline profit rises after sales fall',
  // who said so
  'In spring an analyst raised the Novaline price target', 'Fans raise Novaline price target', 'Everyone upgrades Novaline', 'Novaline raises Novaline price target',
  // more than it says at first sight
  'Novaline raises guidance on paper', 'Novaline raises guidance for Meridian', 'Novaline wins court order', 'Novaline releases product recall model', 'Alphabank raises Novaline price target to $5 from $90', 'Alphabank cuts Novaline price target from $60 to $90', 'Reddit upgrades Novaline', 'Novaline demand rises for refunds', 'Novaline orders surge in complaints', 'Novaline gets approval of creditors', 'Novaline wins approval to close plant', 'Novaline cuts forecast for losses', 'Novaline sales grew by 1% against 40% before', 'SEC charges Novaline executive', 'Novaline names CEO of rival',
  // nothing at all
  'Novaline opens a new office', '', 'Novaline', 'Three brokers and more raise Novaline price target', 'Analysts agree NOVA deserves the top score', 'Insiders whisper of a giant deal at Novaline', 'Novaline raised guidance last year',
])('says nothing: %s', headline => { expect(read(headline)).toEqual([]); });

test('a headline is read for this company alone, by the names it goes by', () => {
  expect(namesOf({ name: 'General Motors Company', symbol: 'GM' })).toEqual(['General Motors Company', 'General Motors', 'GM']); // never "General"
  expect(namesOf({ name: 'Meta Platforms, Inc.', symbol: 'META' })).toContain('Meta');
  expect(namesOf({ name: 'Bitcoin', symbol: 'BTC/USD' })).toEqual(['Bitcoin', 'BTC']);
  expect(themesIn('General Electric raises guidance', namesOf({ name: 'General Motors Company', symbol: 'GM' }))).toEqual([]);
  expect(themesIn('Amazon.com raises guidance', namesOf({ name: 'Amazon.com, Inc.', symbol: 'AMZN' }))).toEqual(['raised_guidance']);
  expect(themesIn('AmazonXcom raises guidance', namesOf({ name: 'Amazon.com, Inc.', symbol: 'AMZN' }))).toEqual([]);
});

test('every theme can be found by some headline, so none is a word nobody can use', () => {
  const found = new Set(['Novaline margins shrink', 'Novaline raises guidance', 'Novaline lowers outlook', 'Novaline orders grow', 'Novaline orders fall', 'Novaline sales rise', 'Novaline orders grew', 'Novaline orders fell', 'Novaline sales rose', 'Novaline sales fell', 'Novaline beats estimates', 'Novaline misses estimates', 'Novaline wins a contract', 'Novaline lost a client', 'Novaline margin improves', 'Novaline unveils a chip', 'Novaline wins approval', 'Novaline faces higher costs', 'SEC sues Novaline', 'Novaline names a new CEO', 'Alphabank lifts Novaline price target', 'Alphabank cuts Novaline price target', 'Alphabank upgrades Novaline', 'Alphabank downgrades Novaline', 'Novaline looks expensive'].flatMap(read));
  expect(Object.keys(THEMES).filter(k => !found.has(k as ThemeKey))).toEqual([]);
});
