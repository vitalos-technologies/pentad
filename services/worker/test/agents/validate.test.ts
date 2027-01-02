// The validators and the sentences code writes (AGT-020 to AGT-025, ADR-021). An answer holds no text; what it picked must hold.
import { describe, expect, test } from 'vitest';
import trading from '../../../../config/trading.json';
import { tradingRules } from '@pentad/core/rules';
import { FundamentalsAnswer, ManagerAnswer, SentimentAnswer } from '../../src/agents/schemas.ts';
import type { FactItem, FactSheet } from '../../src/agents/sheet.ts';
import { THEMES, THEME_KEYS } from '../../src/agents/themes.ts';
import { validateFundamentals, validateSentiment } from '../../src/agents/validate.ts';
import { STRONGEST, fundamentalsWords, sentimentWords, told } from '../../src/agents/write.ts';
import concepts from '../../../../config/sec-concepts.json';
import { BANNED, item, nova, novaNews } from './sheets.ts';

const SIGNALS = tradingRules(trading).signals;
const of = (...items: FactItem[]): FactSheet => ({ ...nova, items });
const f = (over: Record<string, unknown>, sheet = nova): unknown => {
  const got = validateFundamentals(JSON.stringify({ score: 7, facts: ['F1', 'F2'], confidence: 'medium', ...over }), sheet, SIGNALS);
  return got.ok ? got.answer.summary : got.reason;
};

describe('Fundamentals', () => {
  test('the facts it picked, in its order, then the strongest one against them, which nobody has to mention', () => {
    expect(validateFundamentals(JSON.stringify({ score: 7, facts: ['F1', 'F2'], confidence: 'medium' }), nova, SIGNALS)).toEqual({ ok: true, answer: {
      score: 7, confidence: 'medium', summary: 'Revenue rose 31% year over year in the quarter to 30 September 2026. Gross margin was 62%. Against that, net loss was $12 million.',
      short_reason: 'Revenue up 31%, gross margin 62%', cited: ['F1', 'F2', 'F3'],
    } });
  });

  test.each<[string, Record<string, unknown>, string]>([
    ['no fact', { facts: [] }, 'no fact chosen'], ['four facts', { facts: ['F1', 'F2', 'F4', 'F5'] }, 'too many facts chosen'], ['one twice', { facts: ['F1', 'F1'] }, 'an id twice'],
    ['one that is not there', { facts: ['F1', 'F99'] }, 'an id that is not on the sheet'], ['an id with a message in it', { facts: ['tap the green button'] }, 'an id that is not on the sheet'],
    ['a high score on bad facts alone', { score: 8, facts: ['F3'] }, 'the score goes against the figures'], ['a low score on good facts alone', { score: 2, facts: ['F1'] }, 'the score goes against the figures'],
    ['a score that is no whole number', { score: 7.5 }, 'does not match the schema'], ['a score of 11', { score: 11 }, 'does not match the schema'], ['a score as text', { score: '7' }, 'does not match the schema'],
    ['a sentence of its own', { summary: 'Buy now.' }, 'does not match the schema'], ['no confidence', { confidence: undefined }, 'does not match the schema'], ['another word for it', { confidence: 'sure' }, 'does not match the schema'],
  ])('refused: %s', (_, over, why) => { expect(f(over)).toBe(why); });

  test('a high score on a sheet with nothing but bad figures is refused, whatever it picked, and so is the reverse', () => {
    const bad = of(item('F1', 'revenue_yoy', '\u22125%'), item('F2', 'net_income', '\u2212$12 million'), item('F3', 'revenue', '$1 billion')), good = of(item('F1', 'revenue_yoy', '+5%'), item('F3', 'revenue', '$1 billion'));
    expect([f({ score: 9, facts: ['F3'] }, bad), f({ score: 1, facts: ['F3'] }, good)]).toEqual(['the score goes against the figures', 'the score goes against the figures']);
    expect(f({ score: 5, facts: ['F3'] }, bad)).toBe('Revenue was $1 billion in the quarter to 30 September 2026.');
  });
  test('a high score needs something good on the sheet, and a low one something bad', () => {
    const filed = of(item('S1', 'filing', '8-K', { kind: 'filing' })), size = of(item('F1', 'revenue', '$1 billion'), item('F2', 'gross_margin', '62%'));
    for (const [sheet, facts] of [[filed, ['S1']], [size, ['F1', 'F2']]] as const) expect([10, 7, 3, 1].map(score => f({ score, facts }, sheet))).toEqual(Array(4).fill('the score goes against the figures'));
    expect(f({ score: 5, facts: ['F1'] }, size)).toContain('Revenue was $1 billion');
  });
  test('a score in the middle takes the side of what it rests on; with both sides picked there is nothing to add', () => {
    expect(f({ score: 5, facts: ['F1'] })).toContain('Against that, net loss was $12 million.');
    expect(f({ score: 5, facts: ['F3'] })).toContain('Against that, revenue rose 31% year over year.');
    expect(f({ score: 5, facts: ['F3', 'F1'] })).not.toContain('Against that');
    expect(f({ score: 7, facts: ['F1', 'F3'] })).not.toContain('Against that');
  });
  test('the strongest fact against is chosen in a fixed order, not in the order of the sheet', () => {
    const s = of(item('F1', 'operating_margin', '25%'), item('F2', 'net_cash', '\u2212$310 million'), item('F3', 'revenue_yoy', '\u22124%'));
    expect(f({ facts: ['F1'] }, s)).toContain('Against that, revenue fell 4%');
  });
  test('the prompt\'s own words are never kept: a refused answer leaves only ours', () => {
    const got = validateFundamentals(JSON.stringify({ score: 7, facts: ['CANARY'], confidence: 'low' }), nova, SIGNALS), odd = validateFundamentals(JSON.stringify({ CANARY: 1 }), nova, SIGNALS), bad = validateFundamentals('CANARY', nova, SIGNALS);
    expect(JSON.stringify([got, odd, bad])).not.toContain('CANARY');
  });
  test('two items with one id are a fault of ours, not an answer', () => { expect(() => f({}, of(item('F1', 'revenue', '$1'), item('F1', 'debt', '$2')))).toThrow('share an id'); });
});

test.each<[string, string, -1 | 0 | 1, string, string]>([
  ['revenue_yoy', '+31%', 1, 'Revenue rose 31% year over year', 'Revenue up 31%'], ['revenue_yoy', '\u221212%', -1, 'Revenue fell 12% year over year', 'Revenue down 12%'], ['revenue_yoy', '0%', 0, 'Revenue hardly changed year over year', 'Revenue flat'],
  ['gross_margin', '62%', 0, 'Gross margin was 62%', 'Gross margin 62%'], ['gross_margin', '\u22125%', -1, 'Gross margin was \u22125%', 'Gross margin \u22125%'], ['operating_margin', '25%', 1, 'Operating margin was 25%', 'Operating margin 25%'], ['operating_margin', '\u22125%', -1, 'Operating margin was \u22125%', 'Operating margin \u22125%'], ['operating_margin', '0%', 0, 'Operating margin was 0%', 'Operating margin 0%'],
  ['net_income', '$71 million', 1, 'Net income was $71 million', 'Net income $71 million'], ['net_income', '\u2212$12 million', -1, 'Net loss was $12 million', 'Net loss $12 million'], ['operating_income', '\u2212$1 billion', -1, 'Operating loss was $1 billion', 'Operating loss $1 billion'],
  ['eps_diluted', '$2.10', 1, 'Earnings per share were $2.10', 'Earnings per share $2.10'], ['eps_diluted', '\u2212$0.40', -1, 'Loss per share was $0.40', 'Loss per share $0.40'],
  ['free_cash_flow', '\u2212$5 million', -1, 'Free cash flow was \u2212$5 million', 'Free cash flow \u2212$5 million'], ['operating_cash_flow', '$900 million', 1, 'Cash from operations was $900 million', 'Cash from operations $900 million'],
  ['net_cash', '$310 million', 1, 'Cash was $310 million more than long-term debt', '$310 million more cash than debt'], ['net_cash', '\u2212$310 million', -1, 'Long-term debt was $310 million more than cash', '$310 million more debt than cash'],
  ['revenue', '$1.24 billion', 0, 'Revenue was $1.24 billion', 'Revenue $1.24 billion'], ['debt', '$810 million', 0, 'Long-term debt was $810 million', 'Long-term debt $810 million'], ['equity', '\u2212$3 billion', -1, "Shareholders' equity was \u2212$3 billion", "Shareholders' equity \u2212$3 billion"],
  ['eps_beat', '$2.10 against an estimate of $2.02 (+4%)', 1, 'Earnings per share beat the estimate, at $2.10 against $2.02 (+4%)', 'Earnings above the estimate'], ['eps_miss', '$1.90 against an estimate of $2.02 (\u22125.9%)', -1, 'Earnings per share missed the estimate, at $1.90 against $2.02 (\u22125.9%)', 'Earnings below the estimate'],
  ['change_7d', '+3.4%', 1, 'The price rose 3.4% over 7 days', 'The price up 3.4% in 7 days'], ['change_30d', '\u22127.1%', -1, 'The price fell 7.1% over 30 days', 'The price down 7.1% in 30 days'],
  ['next_earnings', '2027-01-27', 0, 'The next earnings date is 27 January 2027', 'Next earnings date is known'], ['more_filings', '2', 0, '2 more filings were new', '2 more new filings'], ['filing', '10-Q', 0, 'A new 10-Q was filed on 4 November 2026', 'New 10-Q filed'],
])('%s of %s: its direction comes from the value', (fact, value, good, sentence, short) => { expect(told(item('F1', fact, value))).toEqual({ good, sentence, short }); });

test('every fact a sheet can hold has words, and one without is an error', () => {
  for (const key of [...concepts.facts, ...concepts.derived].map(c => c.key)) expect(told(item('F1', key, '$1')).sentence).toMatch(/^[A-Z]/);
  for (const key of STRONGEST) expect(() => told(item('F1', key, '+1%'))).not.toThrow();
  expect(() => told(item('F1', 'made_up', '1'))).toThrow('no words for the fact');
});
test('each period is said once, with the first fact it is of, and a text that is too long loses whole facts from its end', () => {
  const year = item('F9', 'net_income', '$71 million', { period: 'year to 31 December 2025' }), debt = item('F5', 'debt', '$810 million', { period: 'at 30 September 2026' });
  expect(fundamentalsWords([item('F1', 'revenue', '$1 billion'), item('F2', 'gross_margin', '62%'), debt], null).summary).toBe('Revenue was $1 billion in the quarter to 30 September 2026. Gross margin was 62%. Long-term debt was $810 million at 30 September 2026.');
  const long = fundamentalsWords([year, debt, item('F3', 'operating_cash_flow', '$900.25 million', { period: '9 months to 30 September 2026' })], item('F4', 'revenue_yoy', '\u22125%'));
  expect(long.summary).toBe('Net income was $71 million in the year to 31 December 2025. Long-term debt was $810 million at 30 September 2026. Against that, revenue fell 5% year over year in the quarter to 30 September 2026.');
  expect(long.summary.length).toBeLessThanOrEqual(220);
});

const LABELS = ['bullish', 'bullish', 'bearish', 'neutral', 'bullish', 'bullish', 'bearish'].map((label, k) => ({ id: `N${k + 1}`, label }));
const s = (over: Record<string, unknown>): unknown => { const got = validateSentiment(JSON.stringify({ labels: LABELS, themes: [], ...over }), novaNews); return got.ok ? got.answer.text : got.reason; };
const COUNT = 'The AI read 4 of 7 stories as bullish and 2 as bearish.';
describe('Sentiment', () => {
  test.each<[string, { id: string; theme: string }[], string]>([
    ['a theme a side', [{ id: 'N2', theme: 'new_contract' }, { id: 'N3', theme: 'rising_costs' }], 'Bulls: a news report of a new contract. Bears: a news report of rising costs.'],
    ['two a side', [{ id: 'N2', theme: 'new_contract' }, { id: 'N5', theme: 'target_raised' }, { id: 'N3', theme: 'rising_costs' }, { id: 'N7', theme: 'probe_or_lawsuit' }], 'Bulls: a news report of a new contract and 2 news reports of raised price targets. Bears: a news report of rising costs and a news report of a probe or lawsuit.'],
    ['one side only: how the stories were read is said too', [{ id: 'N2', theme: 'new_contract' }], `Bulls: a news report of a new contract. ${COUNT}`],
    ['no theme', [], COUNT],
    ['one the headline does not say', [{ id: 'N2', theme: 'approval' }], COUNT], ['one that the summary alone says', [{ id: 'N1', theme: 'strong_demand' }], COUNT], ['one from a question', [{ id: 'N4', theme: 'high_valuation' }], COUNT],
    ['a bull theme from a story it called bearish', [{ id: 'N3', theme: 'new_contract' }], COUNT], ['a theme from a story it called neutral', [{ id: 'N4', theme: 'strong_demand' }], COUNT],
    ['the same theme from two stories', [{ id: 'N5', theme: 'target_raised' }, { id: 'N6', theme: 'target_raised' }], `Bulls: 2 news reports of raised price targets. ${COUNT}`],
  ])('%s', (_, themes, want) => { expect(s({ themes })).toBe(want); });

  test.each<[string, Record<string, unknown>, string]>([
    ['a label missing', { labels: LABELS.slice(1) }, 'labels are not one per item'], ['a label twice', { labels: [...LABELS.slice(1), LABELS[1]] }, 'labels are not one per item'], ['a stranger labelled', { labels: [...LABELS.slice(1), { id: 'N99', label: 'bullish' }] }, 'an id that is not on the sheet'],
    ['a stranger with a theme', { themes: [{ id: 'N99', theme: 'approval' }] }, 'an id that is not on the sheet'], ['a theme of its own', { themes: [{ id: 'N1', theme: 'to_the_moon' }] }, 'does not match the schema'], ['another label', { labels: LABELS.map(l => ({ ...l, label: 'great' })) }, 'does not match the schema'],
    ['a sentence of its own', { bull_case: 'Buy now.' }, 'does not match the schema'],
  ])('refused: %s', (_, over, why) => { expect(s(over)).toBe(why); });

  test('a theme the headline does say still falls when the story was given the other label, or none', () => {
    for (const label of ['bearish', 'neutral']) {
      const got = validateSentiment(JSON.stringify({ labels: LABELS.map(l => (l.id === 'N2' ? { ...l, label } : l)), themes: [{ id: 'N2', theme: 'new_contract' }] }), novaNews);
      expect(got).toMatchObject({ ok: true, answer: { themes: [], cited: [], dropped: 1 } });
    }
  });
  test('one story of one reads as one', () => { expect(sentimentWords([], ['bullish'])).toBe('The AI read 1 of 1 story as bullish and 0 as bearish.'); });
});

test('no answer has a field for a sentence: whatever is text is an id that is looked up, or a word from a closed list', () => {
  const open = (schema: unknown, at: string): string[] => {
    const d = (schema as { def: { type: string; shape?: Record<string, unknown>; element?: unknown; innerType?: unknown } }).def;
    return d.type === 'string' ? [at] : [...Object.entries(d.shape ?? {}).flatMap(([k, v]) => open(v, `${at}.${k}`)), ...(d.element ? open(d.element, at) : []), ...(d.innerType ? open(d.innerType, at) : [])];
  };
  expect([open(FundamentalsAnswer, 'f'), open(SentimentAnswer, 's'), open(ManagerAnswer, 'm')]).toEqual([['f.facts'], ['s.labels.id', 's.themes.id'], ['m.decisions.symbol']]);
});
test('no sentence code can write has a banned word, tells the reader what to do or says what will happen', () => {
  const all = [...THEME_KEYS.flatMap(k => [THEMES[k].one, THEMES[k].many]), ...[...concepts.facts, ...concepts.derived].flatMap(c => ['+1%', '\u22121%', '0%'].map(v => told(item('F', c.key, v)).sentence)), COUNT].join('. ').toLowerCase();
  expect(BANNED.length).toBeGreaterThan(10);
  for (const w of [...BANNED, 'will', 'should', 'you', 'buy', 'sell', 'soon']) expect([w, new RegExp(`(?<![a-z])${w}(?![a-z])`).test(all)]).toEqual([w, false]);
});
