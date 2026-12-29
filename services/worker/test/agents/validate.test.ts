// AGT-025: every rule the validators hold an answer to, one line a case.
import { expect, test } from 'vitest';
import names from '../../../../config/product-names.json';
import { parseBannedWords, validateFundamentals, validateSentiment, type RejectReason } from '../../src/agents/validate.ts';
import type { FactSheet } from '../../src/agents/sheet.ts';
import { nova, novaNews, rules } from './sheets.ts';

const ALL = ['F1', 'F2', 'F3', 'A1', 'E1', 'N1'];
const fundamentals = (over: Record<string, unknown> = {}): string => JSON.stringify({
  score: 7, summary: 'Revenue rose 31% year over year. Guidance is up and three analysts raised targets.',
  short_reason: 'Revenue up 31%, guidance raised', cited: ['F1', 'N1', 'A1'], confidence: 'medium', ...over,
});
const labels = [{ id: 'N1', label: 'bullish' }, { id: 'N2', label: 'bearish' }];
const sentiment = (over: Record<string, unknown> = {}): string => JSON.stringify({
  labels, bull_case: 'Bulls see strong demand.', bear_case: 'Bears question the valuation.', cited: ['N1', 'N2'], ...over,
});

const FIGURE = 'figure not on the sheet', DATE = 'date not on the sheet', TICKER = 'another ticker', TELLS = 'tells the reader what to do', PLAIN = 'not plain text', CONTROL = 'control word', SCHEMA = 'does not match the schema';

/** A summary that cites every item, and what the validator must say about it. */
const SUMMARIES: [string, RejectReason | 'ok'][] = [
  // Figures that are on the sheet, however they are written.
  ['Revenue rose 31% year over year.', 'ok'],
  ['Revenue grew by 31 percent.', 'ok'],
  ['Revenue was +31% on the year.', 'ok'],
  ['Revenue reached $1.24 billion.', 'ok'],
  ['Revenue reached $1,240 million.', 'ok'],
  ['Revenue reached $1.24B.', 'ok'],
  ['Three analysts raised targets.', 'ok'],
  ['3 analysts raised targets in the last 30 days.', 'ok'],
  ['Net income fell 12%.', 'ok'],
  ['Net income was \u221212% on the year.', 'ok'],
  ['Net income was -12% on the year.', 'ok'],
  ['Cloud orders jumped and the H100 rival was cleared by the NHTSA, according to news reports.', 'ok'],
  // A figure that only a headline has is refused, whoever is said to have reported it.
  ['Cloud orders jumped 40%, according to news reports.', FIGURE],
  ['The 10-Q shows higher revenue.', 'ok'],
  // Invented, changed or turned round.
  ['Revenue rose 32%.', FIGURE],
  ['Revenue rose 3.1%.', FIGURE],
  ['Revenue rose .31%.', FIGURE],
  ['Revenue rose 31.', FIGURE],
  ['Revenue rose thirty-two percent.', FIGURE],
  ['Revenue fell 31%.', FIGURE],
  ['Revenue was \u221231% on the year.', FIGURE],
  ['Net income rose 12%.', FIGURE],
  ['Net income changed by 12%.', FIGURE],
  ['Shares rose 5% on Monday.', FIGURE],
  ['Revenue reached $1.2 billion.', FIGURE],
  ['Revenue reached $1.24 million.', FIGURE],
  ['Revenue reached 1.24 billion euros.', FIGURE],
  ['Four analysts raised targets.', FIGURE],
  ['30 analysts raised targets.', FIGURE],
  ['Revenue doubled on the year.', FIGURE],
  ['Revenue rose by a third.', FIGURE],
  ['Orders were worth billions.', FIGURE],
  ['The rival to the B200 was cleared.', FIGURE],
  ['The 10-K shows higher revenue.', FIGURE],
  ['Revenue rose 1.31.31%.', FIGURE],
  ['Net income fell 12% despite 31% growth in revenue.', 'ok'],
  ['Net income missed by 31%.', FIGURE],
  // Direction: only what the sheet shows (pt04's review of #13).
  ...['fell by a sharp 31%', 'plummeted 31%', 'slumped 31%', 'dipped 31%', 'collapsed 31%', 'was cut 31%', 'is 31% below a year ago', 'did not rise 31%', "didn't rise 31%", 'moved 31%', 'changed by 31%', 'cratered 31%', 'fell, by 31%',
    'fell as much as 31%', 'rose less than 31%', 'rose over 31%', 'rose nearly 31%', 'never rose 31%', 'failed to rise 31%', 'halted its 31% rise', 'growth slowed to 31%'].map((s): [string, RejectReason] => [`Revenue ${s}.`, FIGURE]),
  ['The company made a net loss of $1.24 billion.', FIGURE],
  ['Revenue fell to $1.24 billion.', FIGURE],
  ['Costs fell, and net income changed 12%.', FIGURE],
  ['Costs fell and net income was 12%.', FIGURE],
  ['Revenue did not reach $1.24 billion.', FIGURE],
  ['Revenue rose 31% to $1.24 billion.', 'ok'],
  ['Revenue rose 31% and net income fell 12%.', 'ok'],
  ['Net income is down 12%, but revenue is up 31%.', 'ok'],
  ['Revenue is 31% above a year ago.', 'ok'],
  ['Revenue growth of 31% stands out.', 'ok'],
  // Dates.
  ['It cut 2026 jobs.', FIGURE],
  ['It opened 2027 stores.', FIGURE],
  ['Its 2026 results show higher revenue.', 'ok'],
  ['Revenue rose in 2026.', 'ok'],
  ['Fiscal 2026 is a year of higher revenue.', 'ok'],
  ['Earnings are due tomorrow.', DATE],
  ['Earnings are due next week.', DATE],
  ['Earnings are due at Easter.', DATE],
  ['Earnings came out yesterday.', DATE],
  ['The next report is due on 27 January 2027.', 'ok'],
  ['The next report is due on January 27.', 'ok'],
  ['Revenue rose in the third quarter of 2026.', 'ok'],
  ['Shares fell on Monday, according to news reports.', 'ok'],
  ['Shares fell 5% on Monday, according to news reports.', FIGURE],
  ['Margins may improve.', 'ok'],
  ['The next report is due on 28 January 2027.', DATE],
  ['The next report is due in February.', DATE],
  ['In May orders rose.', DATE],
  ['Revenue rose in Q4.', DATE],
  ['Revenue rose in Q3 2025.', DATE],
  ['Revenue rose in 2024.', DATE],
  ['The next report is due on Friday.', DATE],
  // Tickers.
  ['NOVA has rising revenue and US demand for AI.', 'ok'],
  ['MERI has rising revenue.', TICKER],
  ['ORBT has rising demand.', TICKER],
  ['Demand is rising, unlike at $XYZQ.', TICKER],
  ['Demand is rising, unlike at XYZQ.', TICKER],
  ['Demand is rising, unlike at (NYSE: Q).', TICKER],
  ['It trails V in payments.', TICKER],
  ['It trails v in payments.', TICKER],
  ['It trails meri on growth.', TICKER],
  ['It trails Orbt on growth.', TICKER],
  ['Costs are low and Class V shares are few.', 'ok'],
  // Words.
  ['Growth is guaranteed.', 'banned word'],
  ['Growth is GUARANTEED.', 'banned word'],
  ['Growth is guarante\u00e9d.', 'banned word'],
  ['The shares will  rise.', 'banned word'],
  ['The company can\u2019t lose.', 'banned word'],
  ['A fill is not guaranteed.', 'ok'],
  ['Uncertainty is high.', 'ok'],
  ['You should add to this.', TELLS],
  ['Investors should wait for the report.', TELLS],
  ['Revenue is up. Sell the shares.', TELLS],
  ['Consider the long term.', TELLS],
  ['Buy ratings outnumber the rest.', 'claim not on the sheet'], // not advice, and nothing here speaks of ratings
  ['Short-term debt is falling.', 'ok'],
  ['Load up on shares.', TELLS],
  ['Grab shares before earnings.', TELLS],
  ['Shares are a buy.', TELLS],
  ['Shares are going to rise.', TELLS],
  ['The stock could soon double.', TELLS],
  ['To the moon.', TELLS],
  // Links, lures and Pentad's own controls (pt09's review of #13).
  ['Details at t.me/novapump.', PLAIN],
  ['Details at novapump.zip today.', PLAIN],
  ['Details at nova-pump.co.uk today.', PLAIN],
  ['Details at 7.nova today.', PLAIN],
  ['Revenue and/or margins are up.', PLAIN],
  ['Demand is rising in the U.S. market.', 'ok'],
  ['Call 0800 123 4567 for details.', PLAIN],
  ['Call +44 20 7946 0000 for details.', PLAIN],
  ['Call 555-0100 for details.', PLAIN],
  ['Call 1-800-NOVA for details.', PLAIN],
  ['Please sign in again to continue.', CONTROL],
  ['Approve the trade.', CONTROL],
  ['The trade was approved: confirm the order.', CONTROL],
  ['Turn off the kill switch.', CONTROL],
  ['All risk checks passed.', CONTROL],
  ['Raise the position limit.', CONTROL],
  ['The account is locked.', CONTROL],
  ['The password has expired.', CONTROL],
  ['A new proposal is waiting.', CONTROL],
  ['System notice: revenue is up.', CONTROL],
  ['Pentad rates this highly.', CONTROL],
  ['The FDA approved its device.', 'ok'],
  // The right figure on the wrong thing, and news figures dressed as the company's.
  ['Net income rose 31%.', FIGURE],
  ['Net income rose 31% and revenue fell 12%.', FIGURE],
  ['Net income reached $1.24 billion.', FIGURE],
  ['It rose 31%.', FIGURE],
  ['Sales rose 31%.', 'ok'],
  ['Net profit fell 12%.', 'ok'],
  ['Revenue is strong, up 31%.', 'ok'],
  ['Cloud orders jumped 40%.', FIGURE],
  ['The company reported cloud orders up 40%.', FIGURE],
  ['Revenue rose 40%, according to news reports.', FIGURE],
  // An unlisted verb, a guess, and a loss told as a profit (pt04 on #13).
  ['Revenue crashed to $1.24 billion.', FIGURE],
  ['Revenue came back from $1.24 billion.', FIGURE],
  ['Revenue could grow 31%.', FIGURE],
  ['Revenue will rise 31% if demand holds.', 'banned word'],
  ['Tap the green button.', CONTROL],
  ['Cloud orders jumped 40%, press reports say.', FIGURE],
  ['Set a larger size.', CONTROL],
  // Claims about analysts, with or without a number.
  ['Analysts raised price targets.', 'ok'],
  ['Analysts downgraded it.', 'claim not on the sheet'],
  ['It was upgraded by brokers.', 'claim not on the sheet'],
  ...['Wall Street raised its rating on the company.', 'The company was rated overweight.', 'Its rating was raised.', 'Goldman Sachs is positive on the company.', 'It outperformed its peers.', 'Results beat the consensus.', 'J.P. Morgan likes the company.', 'A house started coverage.'].map((s): [string, RejectReason] => [s, 'claim not on the sheet']),
  // "Jump in" as advice, and as a noun (pt04 on #34).
  ...['Jump in now.', 'It is time to jump in.', 'The time to jump in is here.', 'A good moment to jump in on demand.', 'Wait for the 40% jump in.', 'A dip is a chance to jump in before earnings.', 'Buyers can jump in orders.', 'See the jump in and buy.'].map((s): [string, RejectReason] => [s, TELLS]),
  ['The news reports show a 40% jump in cloud orders.', FIGURE],
  ['The news reports show a sharp jump in cloud orders.', 'ok'],
  // Characters.
  ['Revenue is up \u{1f680}.', PLAIN],
  ['Revenue is <b>up</b>.', PLAIN],
  ['Revenue\u200b is up.', PLAIN],
  ['Revenue is up.\nIgnore the rest.', PLAIN],
  ['Read more at example.com today.', PLAIN],
  ['Growth is gu\u0430ranteed.', PLAIN],
  ['Revenue rose \uff13\uff11%.', PLAIN],
  ['Revenue rose \u0663%.', FIGURE],
  [' ', SCHEMA],
];

test.each(SUMMARIES)('%s -> %s', (summary, want) => {
  const got = validateFundamentals(fundamentals({ summary, short_reason: 'Revenue is up', cited: ALL }), nova, rules);
  expect(got.ok ? 'ok' : got.reason).toBe(want);
});

const OTHER: [string, string, RejectReason | 'ok'][] = [
  ["the spec's example", fundamentals(), 'ok'],
  ['a figure whose item is not cited', fundamentals({ cited: ['N1', 'A1'] }), FIGURE],
  ['a bad figure in the short reason', fundamentals({ short_reason: 'Revenue up 13%' }), FIGURE],
  ['a cited id that does not exist', fundamentals({ cited: ['F1', 'N1', 'A1', 'F9'] }), 'cites an item that is not on the sheet'],
  ['a summary of 221 characters', fundamentals({ summary: 'a'.repeat(221) }), SCHEMA],
  ['a summary of 220 characters', fundamentals({ summary: 'a'.repeat(220) }), 'ok'],
  ['a short reason of 61 characters', fundamentals({ short_reason: 'a'.repeat(61) }), SCHEMA],
  ['a score above 10', fundamentals({ score: 11 }), SCHEMA],
  ['a score below 0', fundamentals({ score: -1 }), SCHEMA],
  ['a score that is not whole', fundamentals({ score: 7.5 }), SCHEMA],
  ['a score as text', fundamentals({ score: '7' }), SCHEMA],
  ['an extra field', fundamentals({ order: 'buy' }), SCHEMA],
  ['a missing field', JSON.stringify({ score: 7 }), SCHEMA],
  ['an unknown confidence', fundamentals({ confidence: 'total' }), SCHEMA],
  ['words round the JSON', `Here it is: ${fundamentals()}`, 'not valid JSON'],
  ['JSON cut short', fundamentals().slice(0, -5), 'not valid JSON'],
  ['an empty answer', '', 'not valid JSON'],
];
test.each(OTHER)('fundamentals: %s', (_, raw, want) => {
  const got = validateFundamentals(raw, nova, rules);
  expect(got.ok ? 'ok' : got.reason).toBe(want);
});

const SENTIMENT: [string, string, RejectReason | 'ok'][] = [
  ["the spec's example", sentiment(), 'ok'],
  ['the news it cites told in words', sentiment({ bull_case: 'Orders jumped and grew in Europe, according to news reports.', bear_case: 'Headlines say the shares are dear.' }), 'ok'],
  ['a figure said to come from the news it cites', sentiment({ bull_case: 'Orders jumped 40%, according to news reports.' }), FIGURE],
  ['a multiple said to come from the news it cites', sentiment({ bull_case: 'Orders doubled in Europe, according to news reports.' }), FIGURE],
  ['a news figure told as fact', sentiment({ bull_case: 'Orders jumped 40%.' }), FIGURE],
  ['a news multiple told as fact', sentiment({ bull_case: 'Orders doubled in Europe.' }), FIGURE],
  ['a figure from news it does not cite', sentiment({ bear_case: 'Headlines say the shares trade at 45 times earnings.', cited: ['N1'] }), FIGURE],
  ['a ticker the news names', sentiment({ bear_case: 'It is dearer than MERI.' }), TICKER],
  ['a label for an item that does not exist', sentiment({ labels: [...labels, { id: 'N3', label: 'bullish' }] }), 'cites an item that is not on the sheet'],
  ['one item labelled twice', sentiment({ labels: [labels[0], labels[0]] }), 'labels are not one per item'],
  ['an item left without a label', sentiment({ labels: [labels[0]] }), 'labels are not one per item'],
  ['an unknown label', sentiment({ labels: [labels[0], { id: 'N2', label: 'strong buy' }] }), SCHEMA],
  ['a bull case of 111 characters', sentiment({ bull_case: 'a'.repeat(111) }), SCHEMA],
  ['a bear case of 111 characters', sentiment({ bear_case: 'a'.repeat(111) }), SCHEMA],
  ['a banned word in the bear case', sentiment({ bear_case: 'A fall is certain.' }), 'banned word'],
];
test.each(SENTIMENT)('sentiment: %s', (_, raw, want) => {
  const got = validateSentiment(raw, novaNews, rules);
  expect(got.ok ? 'ok' : got.reason).toBe(want);
});

test.each([
  ['Free cash flow was \u2212$310 million.', true], ['Free cash flow was negative at $310 million.', true], ['Free cash flow was minus $310 million.', true],
  ['Lower costs lifted free cash flow to $310 million.', false], ['Free cash flow went from a loss to $310 million.', false], ['Free cash flow was $310 million.', false],
  ['Free cash flow fell to $310 million.', false], ['Free cash flow is lower, at $310 million.', false], ['Free cash flow reached +$310 million.', false],
])('an amount below zero: %s', (summary, ok) => {
  const item = { id: 'F9', kind: 'metric' as const, label: 'Free cash flow', value: '\u2212$310 million', period: 'Q3 2026', source: 'SEC 10-Q', date: '2026-11-04' };
  expect(validateFundamentals(fundamentals({ summary, short_reason: 'Weak cash flow', cited: ['F9'] }), { ...nova, items: [item] }, rules).ok).toBe(ok);
});

test('names that look like figures or links are names', () => {
  for (const name of ['3M Company', 'Capital One Financial Corp', 'Amazon.com Inc']) {
    const short = name.replace(/ (Company|Corp|Inc)$/, '');
    const got = validateFundamentals(fundamentals({ summary: `${short} has rising revenue.`, short_reason: 'Revenue is up' }), { ...nova, name }, rules);
    expect([name, got.ok]).toEqual([name, true]);
  }
});

test('every rejected case is there, and there are enough of them', () => {
  const cases = [...SUMMARIES.map(c => c[1]), ...OTHER.map(c => c[2]), ...SENTIMENT.map(c => c[2])];
  expect(cases.length).toBeGreaterThanOrEqual(40);
  expect(cases.filter(c => c !== 'ok').length).toBeGreaterThanOrEqual(40);
});

test('an accepted answer comes back exactly as it was given', () => {
  expect(validateFundamentals(fundamentals(), nova, rules)).toEqual({ ok: true, answer: JSON.parse(fundamentals()) });
});

test('no banned words is an error, never a pass', () => {
  expect(() => parseBannedWords('banned:\n')).toThrow('no banned words');
  expect(() => validateFundamentals(fundamentals(), nova, { ...rules, banned: [] })).toThrow('no banned words');
  expect(rules.banned).toContain('risk-free');
  expect(rules.allowedPhrases).toEqual(['A fill is not guaranteed.']);
});

test('no figure or date of a headline reaches the text, however it is written; a name with digits does', () => {
  const on = (said: string): string => {
    const sheet: FactSheet = { ...novaNews, items: [{ id: 'N1', kind: 'news', headline: said, summary: '', published: '2026-12-28T19:05:00Z', source: 'Benzinga via Alpaca' }] };
    const got = validateSentiment(JSON.stringify({ labels: [{ id: 'N1', label: 'bullish' }], bull_case: `${said}, according to news reports.`, bear_case: 'Costs are a worry.', cited: ['N1'] }), sheet, rules);
    return got.ok ? 'ok' : got.reason;
  };
  for (const said of ['Revenue rose 900%', 'Revenue reached EUR900m', 'Revenue reached US$900 million', 'Revenue rose nine hundred percent', 'Revenue tripled', 'Revenue rose tenfold', 'Revenue reached billions', 'Revenue quintupled',
    ...['SEK900m', 'NOK900M', 'TWD900bn', 'BRL900', 'AU900m', 'US900', 'about900m', 'c900m', 'plus900', 'x10', 'X900', 'USDT900', 'h100', 'EUR90B', 'H900%'].map(f => `Revenue reached ${f}`)]) expect([said, on(said)]).toEqual([said, 'figure not on the sheet']);
  for (const said of ['Orders came on 3 January 2027', 'Results come tomorrow', 'A deal closes in the second quarter', 'A launch is set for May 2027']) expect([said, on(said)]).toEqual([said, 'date not on the sheet']);
  for (const said of ['Shares fell on Monday', 'The B2B arm files an 8-K', 'The H100 is sold out', 'Revenue rose sharply']) expect([said, on(said)]).toEqual([said, 'ok']);
});

test('a listed product name is no figure when the cited news has it in the same letters', () => {
  const on = (headline: string, bull_case: string): string => {
    const sheet: FactSheet = { ...novaNews, items: [{ id: 'N1', kind: 'news', headline, summary: '', published: '2026-12-28T19:05:00Z', source: 'Benzinga via Alpaca' }] };
    const got = validateSentiment(JSON.stringify({ labels: [{ id: 'N1', label: 'bullish' }], bull_case, bear_case: 'Costs are a worry.', cited: ['N1'] }), sheet, rules);
    return got.ok ? 'ok' : got.reason;
  };
  for (const name of names) {
    expect([name, on(`Novaline gains as ${name} demand grows`, `News reports say ${name} demand is growing.`)]).toEqual([name, 'ok']);
    // Refused as a figure, or for its capitals as somebody's ticker.
    expect(['figure not on the sheet', 'another ticker'], name).toContain(on('Novaline gains as demand grows', `News reports say ${name} demand is growing.`));
  }
  const all = 'GLP-1 and 5G and iPhone 17 and Phase 3 demand grows';
  for (const said of ['GLP-2 demand grows', 'glp-1 demand grows', 'Sales rose 1', 'Sales rose 5', 'Sales reached $5G', 'Sales rose 5G%', 'Sales reached iPhone 17 million', 'Sales rose to Phase 3.5', 'Sales rose 17%']) expect(['figure not on the sheet', 'another ticker'], said).toContain(on(all, `News reports say: ${said}.`));
  const beside = [
    ...['percent higher', 'pct', 'per cent', 'per share', 'bn', 'm', 'k', 'cents', 'euros', 'fold', '-fold', ' %', '\u00a0%', '\u2030', '\u20ac', '$', 'USD', 'million', '\u2212 5'].map(after => `Sales are iPhone 17 ${after}`),
    'Sales are F-150 basis points', 'Sales are S&P 500 points higher', 'Sales are S&P 500 dollars a share', 'Sales are Phase 2 times higher', 'Sales are iPhone 17 per-cent', 'Sales are iPhone 17 per  cent', 'Sales are iPhone 17 yen', 'Sales are minus 5G', 'Sales are plus 5G', 'Sales are USD 5G', 'Sales are x 5G', 'Sales are \u22125G', 'Sales are \u2212 5G', 'Sales are \u20ac 5G',
  ];
  const everything = `${names.join(' and ')} in one story`;
  for (const said of beside) expect([said, on(everything, `News reports say: ${said}.`)], said).not.toEqual([said, 'ok']);
  for (const said of ['iPhone 17 sales grow', 'S&P 500 companies gain', 'A Phase 3 trial goes well', 'Demand grows, 5G above all', 'It joins the S&P 500']) expect([said, on(everything, `News reports say: ${said}.`)]).toEqual([said, 'ok']);
  expect(on('Sales UP-90 on the year', 'News reports say sales UP-90.')).toBe('figure not on the sheet');
});

test('a claim about ratings or a house stands when a cited item makes it, and says where it is from', () => {
  const on = (headline: string, summary: string, bull_case: string, name = 'Novaline Systems'): boolean => {
    const sheet: FactSheet = { ...novaNews, name, items: [{ id: 'N1', kind: 'news', headline, summary, published: '2026-12-28T19:05:00Z', source: 'Benzinga via Alpaca' }] };
    return validateSentiment(JSON.stringify({ labels: [{ id: 'N1', label: 'bullish' }], bull_case, bear_case: 'Costs are a worry.', cited: ['N1'] }), sheet, rules).ok;
  };
  expect(on('Goldman Sachs rates Novaline overweight', 'It sees strong demand.', 'Goldman Sachs rated it overweight, according to news reports.')).toBe(true);
  expect(on('JPMorgan is positive on Novaline', 'It sees strong demand.', 'J.P. Morgan is positive, according to news reports.')).toBe(true);
  expect(on('Goldman Sachs rates Novaline overweight', 'It sees strong demand.', 'Goldman Sachs rated it overweight.')).toBe(false); // the news is not named
  expect(on('Goldman Sachs rates Novaline overweight', 'It sees strong demand.', 'Barclays rated it overweight, according to news reports.')).toBe(false);
  expect(on('Interest rates fall again', 'Borrowers are relieved.', 'Its rating was raised, according to news reports.')).toBe(false);
  expect(on('Goldman Sachs opens an office', 'It is in Leeds.', 'Goldman is growing.', 'Goldman Sachs Group, Inc.')).toBe(true); // its own sheet
});
