// DAT-024, ADR-021: what code reads out of a headline. A theme is what a sentence on the Owner's screen rests on, so a headline that
// asks, denies, hopes, turns round or speaks of somebody else must say nothing at all.
import { expect, test } from 'vitest';
import { THEMES, namesOf, themesIn, type ThemeKey } from '../../src/agents/themes.ts';

const NOVA = namesOf({ name: 'Novaline Systems, Inc.', symbol: 'NOVA' });
const AS_OF = '2026-12-28T21:20:00Z';
const read = (headline: string): ThemeKey[] => themesIn(headline, NOVA, AS_OF);

test.each<[string, ThemeKey[]]>([
  ['Novaline raises full-year revenue outlook', ['raised_guidance']],
  ['BREAKING: Novaline Systems lifts its guidance after a strong quarter', ['raised_guidance']],
  ['Novaline cuts full-year revenue outlook', ['cut_guidance']],
  ['Novaline raises revenue forecast for the full year', ['raised_guidance']],
  ['Novaline demand improves in Europe', ['strong_demand']],
  ['Novaline’s cloud orders fell in the spring', ['weak_demand']],
  ['Novaline raises full-year guidance', ['raised_guidance']], ['novaline raises guidance for 2027', ['raised_guidance']], ['Novaline cuts outlook for third quarter', ['cut_guidance']],
  ['Alphabank Capital raises price target on Novaline to $90 from $80', ['target_raised']], ['Novaline upgraded to Buy at Betabank', ['upgrade']], ['Novaline CEO Ann Example resigns', ['change_at_the_top']],
  ['Novaline quarterly profit rises 40%', ['higher_results']],
  ['NOVA sales drop 12%', ['lower_results']],
  ['Novaline tops earnings estimates', ['beat_estimates']],
  ['Novaline misses quarterly revenue expectations', ['missed_estimates']],
  ['Novaline wins a large cloud contract', ['new_contract']],
  ['Novaline wins the national health contract after a long review', ['new_contract']],
  ['Novaline loses a key customer', ['lost_customer']],
  ['Novaline gross margin widens', ['better_margins']],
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
  ['Alphabank upgrades Novaline to Hold from Sell', ['upgrade']], ['Alphabank downgrades Novaline to Buy from Strong Buy', ['downgrade']], ['Novaline wins orders worth $40 million', ['new_contract']],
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
  // what follows makes it another story
  'Novaline CEO steps down from Orbit board', 'Novaline chairman quits as charity trustee', 'Novaline raises guidance on tax costs', 'Novaline raises outlook for 2027 spending', 'Novaline raises guidance by mistake', 'Novaline raises guidance in error', 'Novaline raised guidance in 2019', 'Novaline tops estimates for job reductions', 'Novaline signs order to shut plant', 'EU cleared Novaline product from shelves', 'Novaline sales rise by -40%', 'Novaline sales rise 0%', 'Novaline demand rises among thieves', 'Novaline wins contract from Meridian', 'Novaline sales rise by one unit',
  // no rating, no order, no company of ours
  'Novaline upgraded to Windows 12', 'Alphabank upgrades Novaline to Windows 12', 'Novaline downgraded to second division', 'Alphabank upgrades Novaline', 'Novaline wins restraining order', 'Novaline orders drop in prices', 'Novaline wins order', 'Nova raises guidance', 'Alphabank raises nova price target', 'NOVA RAISES GUIDANCE',
  // more than it says at first sight
  'Novaline raises guidance on paper', 'Novaline raises guidance for Meridian', 'Novaline wins court order', 'Novaline releases product recall model', 'Alphabank raises Novaline price target to $5 from $90', 'Alphabank cuts Novaline price target from $60 to $90', 'Reddit upgrades Novaline', 'Novaline demand rises for refunds', 'Novaline orders surge in complaints', 'Novaline gets approval of creditors', 'Novaline wins approval to close plant', 'Novaline cuts forecast for losses', 'Novaline sales grew by 1% against 40% before', 'SEC charges Novaline executive', 'Novaline names CEO of rival',
  // a word in between that makes it another thing
  'Novaline faces $2 billion impairment charges', 'Novaline faces restructuring charges', 'Novaline faces zero charges', 'Novaline charged with leading the national AI effort', 'Novaline supplier Foxline orders jump', 'FDA approves Novaline copycat drug', "FDA approves Novaline challenger Meri's drug", 'Novaline put option demand surges', 'Novaline short seller demand grows', 'Novaline power demand rises', 'Novaline customer demand grows for a boycott',
  'Novaline sell orders surge', 'Novaline wins hostile takeover contract', 'Novaline launches apology product', 'Novaline secures landlord approval', 'Novaline faces space probe', 'Novaline loses unprofitable client',
  // what follows it, again
  'Novaline CEO leaves for Davos', 'Novaline CFO steps down from hospital board', 'Novaline names CEO of European unit', 'Novaline names new CEO of the Year', 'Novaline is too expensive for most families', 'Novaline raises forecast of redundancies', 'Novaline raises outlook for 2027 costs', 'Novaline revenue increased by -5%', 'Novaline sales rise to 12% below target', 'Novaline raises guidance to $900 million from $1.2 billion', 'Novaline raises guidance in hacked post', 'Novaline raises guidance after typo', 'Novaline reports record profit in 1998', 'Alphabank raises Novaline price target as joke',
  // no analyst: a customer, software, a firm that rates debt, the company itself
  'Walmart upgrades Novaline to version 5', 'Novaline upgraded to the latest software', "Moody's downgrades Novaline to Baa3", "Moody's upgrades Novaline to positive", 'S&P downgrades Novaline to negative', 'Novaline CEO raises Novaline price target',
  // a rating that goes the other way, a debt rating, no order at all
  'Alphabank upgrades Novaline to Sell', 'Alphabank upgrades Novaline to underperform', 'Alphabank upgrades Novaline from Buy to Sell', 'Alphabank downgrades Novaline to Buy', 'Alphabank upgrades Novaline to Buy from Buy', "Standard & Poor's upgrades Novaline to positive", 'KBRA downgrades Novaline to negative', 'Scope Ratings upgrades Novaline to positive', 'Novaline wins orders worth 0',
  // nothing at all
  'Novaline opens a new office', '', 'Novaline', 'Three brokers and more raise Novaline price target', 'Analysts agree NOVA deserves the top score', 'Insiders whisper of a giant deal at Novaline', 'Novaline raised guidance last year',
])('says nothing: %s', headline => { expect(read(headline)).toEqual([]); });

test('a headline is read for this company alone, by the names it goes by', () => {
  expect(namesOf({ name: 'General Motors Company', symbol: 'GM' })).toEqual({ names: ['General Motors Company', 'General Motors'], ticker: 'GM' }); // never "General"
  expect(namesOf({ name: 'Meta Platforms, Inc.', symbol: 'META' }).names).toContain('Meta');
  expect(namesOf({ name: 'Bitcoin', symbol: 'BTC/USD' })).toEqual({ names: ['Bitcoin'], ticker: 'BTC' });
  const by = (name: string, symbol: string, headline: string): ThemeKey[] => themesIn(headline, namesOf({ name, symbol }), AS_OF);
  expect(by('General Motors Company', 'GM', 'General Electric raises guidance')).toEqual([]);
  expect([by('Amazon.com, Inc.', 'AMZN', 'Amazon.com raises guidance'), by('Amazon.com, Inc.', 'AMZN', 'AmazonXcom raises guidance')]).toEqual([['raised_guidance'], []]);
  // A name that could not go on the sheet: the ticker alone, and in capitals only.
  expect([by('NOVA', 'NOVA', 'NOVA raises guidance'), by('NOVA', 'NOVA', 'Nova raises guidance')]).toEqual([['raised_guidance'], []]);
});
test('a change at the top is one of this very company, and at its top', () => {
  for (const headline of ['Novaline names new CEO', 'Novaline appoints Jane Roe as chief executive', 'Novaline CEO Jane Roe resigns']) expect([headline, themesIn(headline, NOVA, AS_OF)]).toEqual([headline, ['change_at_the_top']]);
  for (const headline of ['Novaline names Europe CEO', 'Novaline names Orbix CEO', 'Novaline names cloud unit CEO', 'Novaline names new CEO of Orbix', 'Novaline CEO Jane Roe resigns from Orbix board', 'Orbix names Novaline CEO as chairman', 'Novaline named new CEO in 2019']) expect([headline, themesIn(headline, NOVA, AS_OF)]).toEqual([headline, []]);
});
test('a ticker that is a word counts only where it is marked as one', () => {
  for (const [name, symbol, headline] of [['Keyline Bank', 'KEY', 'Alphabank raises key price target'], ['Gartline', 'IT', 'Alphabank raises price target on it'], ['Servline', 'NOW', 'Now reports record profit'], ['Lowline', 'LOW', 'Low sales rise'], ['Costline', 'COST', 'Cost orders fall'], ['Gartline', 'IT', 'It raises guidance'], ['Lowline', 'LOW', 'Alphabank cuts low price target']] as const) expect([headline, themesIn(headline, namesOf({ name, symbol }), AS_OF)]).toEqual([headline, []]);
  const key = (headline: string): ThemeKey[] => themesIn(headline, namesOf({ name: 'Keyline Bank', symbol: 'KEY' }), AS_OF);
  for (const headline of ['Alphabank raises $KEY price target', 'Alphabank raises Keyline Bank price target', 'Alphabank raises Keyline Bank (KEY) price target', 'Alphabank raises Keyline Bank (NYSE: KEY) price target']) expect([headline, key(headline)]).toEqual([headline, ['target_raised']]);
  expect(key('Alphabank raises KEY price target')).toEqual([]); // nor in capitals, unless it is marked as a ticker
});

test('every theme can be found by some headline, so none is a word nobody can use', () => {
  const found = new Set(['Novaline margins shrink', 'Novaline raises guidance', 'Novaline lowers outlook', 'Novaline orders grow', 'Novaline orders fall', 'Novaline sales rise', 'Novaline orders grew', 'Novaline orders fell', 'Novaline sales rose', 'Novaline sales fell', 'Novaline beats estimates', 'Novaline misses estimates', 'Novaline wins a contract', 'Novaline lost a client', 'Novaline margin improves', 'Novaline unveils a chip', 'Novaline wins approval', 'Novaline faces higher costs', 'SEC sues Novaline', 'Novaline names a new CEO', 'Alphabank lifts Novaline price target', 'Alphabank cuts Novaline price target', 'Alphabank upgrades Novaline to buy', 'Alphabank downgrades Novaline to sell', 'Novaline looks expensive'].flatMap(read));
  expect(Object.keys(THEMES).filter(k => !found.has(k as ThemeKey))).toEqual([]);
});
