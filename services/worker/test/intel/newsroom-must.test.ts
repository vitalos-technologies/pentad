// What may not be left out of an article on a record of some kinds (INT-083, docs/37-newsroom.md section 3). Every figure, firm and case is invented.
import { describe, expect, it } from 'vitest';
import type { Article } from '../../src/intel/newsroom/answer.ts';
import { checkArticle } from '../../src/intel/newsroom/check.ts';
import { economyCandidates, type Candidate } from '../../src/intel/newsroom/economy.ts';
import type { NewsSheet } from '../../src/intel/newsroom/facts.ts';
import { mustBeTold } from '../../src/intel/newsroom/must.ts';
import { BODIES, asRegister, noticeCandidates, noticeLines } from '../../src/intel/newsroom/notices.ts';
import { INFLATION, article } from './newsroom/articles.ts';
import { economy, economyUntil } from './newsroom/invented.ts';
import { withSentence } from './newsroom/mutants.ts';
import { BANK, BEFORE, CARTEL, CLEARED, DRUG, FUNDS, HONEST_NOTICES, LAWSUIT, MERGER, NOW, TWO_FIRMS, notice, stocks } from './newsroom/notices.ts';
import { ALLOWED, BANNED, candidate, register } from './newsroom/sheets.ts';
import type { MacroRow } from '../../src/intel/official/figures.ts';
import type { NoticeRow } from '../../src/intel/official/store.ts';

const problems = (a: Article, sheet: NewsSheet): string[] => checkArticle(a, sheet, BANNED).map((p) => `${p.why}${p.why === 'left out' ? `: ${p.word!}` : ''}`);
const whats = (s: NewsSheet): string[] => mustBeTold(s)!.map(m => m.what);
/** The article without one sentence of its text, and with another one in its place. */
const without = (a: Article, k: number, other?: [string, string]): Article => ({ ...a, paragraphs: a.paragraphs.map(p => ({ sentences: p.sentences.flatMap(s => { const at = a.paragraphs.flatMap(x => x.sentences).indexOf(s); return at !== k ? [s] : other ? [{ text: other[0], facts: other[1].split(' ') }] : []; }) })).filter(p => p.sentences.length > 0) });

const at = '2032-02-27T15:37:00.000Z', quarter = (title: string): MacroRow[] => [...economy(), { ...economy().find(r => r.series === 'us_gdp' && r.period === 'Q3 2031')!, id: 'q4', title, period: 'Q4 2031', value: '1.9', at: '2032-02-27T13:30:00.000Z', fetchedAt: '2032-02-27T15:11:00.000Z' }];
const growth = (title: string): Candidate | undefined => economyCandidates(quarter(title), at, register, ALLOWED).find(c => c.sheet.subject === 'us_gdp');

describe('growth', () => {
  const { sheet } = growth('GDP (Second Estimate), 4th Quarter and Year 2031')!, GROWTH = article(
    ['US economy grows at an annual rate of 1.9% in the fourth quarter', 'F1'], ['In the third quarter of 2031 the rate of growth was 2.3%, so it fell by 0.4 percentage points.', 'F3'],
    [['The US economy grew at an annual rate of 1.9% in the fourth quarter of 2031, the Bureau of Economic Analysis said.', 'F1'], ['It is the second estimate of the Bureau of Economic Analysis.', 'F2'], ['The figure says how fast the output of the economy changed from one quarter to the next, at an annual rate.', 'F4']],
    [['In the third quarter of 2031, the quarter before, the rate was 2.3%.', 'F3'], ['The rate of growth fell by 0.4 percentage points from that quarter.', 'F3'], ['US inflation was 2.9% in December 2031, and unemployment was 4.2% in the same month.', 'F5 F6']],
    [['The 10-year Treasury yield stood at 4.42% on Tuesday 13 January 2032, the Treasury said.', 'F7'], ['A yield is what the US government pays a year to borrow for that time.', 'F8']],
  );
  it('INT-083: is told as an annual rate, and as the estimate its office calls it', () => {
    expect(sheet.facts[1]).toMatchObject({ must: true, says: 'This figure for the fourth quarter of 2031 is the second estimate of the Bureau of Economic Analysis.' });
    expect(whats(sheet)).toEqual(['that the rate is an annual rate', 'that it is the second estimate']);
    expect(checkArticle(GROWTH, sheet, BANNED)).toEqual([]);
    expect(problems(without(GROWTH, 1), sheet)).toContain('left out: that it is the second estimate');
    expect(problems(without(GROWTH, 1, ['It is the third estimate of the Bureau of Economic Analysis.', 'F2']), sheet)).toEqual(expect.arrayContaining(['left out: that it is the second estimate']));
  });
  it('INT-083: a yearly rate is never told as the quarter\'s, wherever it stands', () => {
    for (const [k, text, facts] of [[2, 'The US economy grew 1.9% in the fourth quarter of 2031, the Bureau of Economic Analysis said.', 'F1'], [0, 'US economy grew 1.9% in the fourth quarter', 'F1']] as const) expect(problems(withSentence(GROWTH, k, text, facts.split(' ')), sheet), text).toContain('what belongs to it was left out');
    expect(problems(withSentence(GROWTH, 0, 'US economy grows by 1.9% in the fourth quarter', ['F1']), sheet)).toContain('a figure told as what it is not');
    expect(problems(withSentence(INFLATION, 8, 'The economy grew 2.3% in the third quarter of 2031.', ['F8']), candidate('economy').sheet)).toContain('what belongs to it was left out');
  });
  it('INT-083: the line that says which estimate it is may be told as it stands, of any quarter', () => {
    const first = economyCandidates([...economy(), { ...economy().find(r => r.series === 'us_gdp' && r.period === 'Q3 2031')!, id: 'q1', title: 'GDP (Advance Estimate), 1st Quarter 2032', period: 'Q1 2032', value: '1.9', at: '2032-04-29T12:30:00.000Z', fetchedAt: '2032-04-29T12:37:00.000Z' }], '2032-04-29T12:57:00.000Z', register, ALLOWED).find(c => c.sheet.subject === 'us_gdp')!.sheet;
    const said = (s: NewsSheet, text: string): string[] => checkArticle(withSentence(INFLATION, 4, text, ['F2']), s, BANNED).filter(p => p.where === '3').map(p => p.why);
    for (const s of [sheet, first]) expect(said(s, s.facts[1]!.says), s.facts[1]!.says).toEqual([]);
    expect(first.facts[1]!.says).toBe('This figure for the first quarter of 2032 is the advance estimate of the Bureau of Economic Analysis.');
    expect(said(first, 'This figure for the second quarter of 2032 is the advance estimate of the Bureau of Economic Analysis.')).toEqual(['a time that its facts do not have']);
    expect(said(first, 'The economy grew at an annual rate of 1.9% for the first quarter in a row.')).toContain('a run that its facts do not have');
  });
  it('INT-083: nothing is written about a figure whose title names no estimate', () => {
    for (const t of ['GDP, 4th Quarter 2031', 'GDP (Example Estimate), 4th Quarter 2031']) expect(growth(t), t).toBeUndefined();
    for (const [t, word] of [['GDP (Advance Estimate)', 'advance'], ['GDP (Initial Estimate)', 'initial'], ['Gross Domestic Product (Third Estimate)', 'third']] as const) expect(whats(growth(t)!.sheet), t).toContain(`that it is the ${word} estimate`);
  });
});

describe('jobs', () => {
  const came = '2032-02-07T05:07:00.000Z', jobs = (period: string, value: string): MacroRow => ({ ...economy().find(r => r.series === 'us_payrolls' && r.period === '2031-12')!, id: `jobs ${period} ${value}`, period, value, at: came, fetchedAt: came }), rate = { ...jobs('2032-01', '4.1'), id: 'rate', series: 'us_unemployment' };
  const sheetOf = (...more: MacroRow[]): NewsSheet => economyCandidates([...economyUntil('2032-02-05'), jobs('2032-01', '150'), rate, ...more], '2032-02-07T05:37:00.000Z', register, ALLOWED).find(c => c.sheet.subject === 'us_jobs')!.sheet;
  const ends = (s: NewsSheet): string[] => s.facts.filter(f => f.says.startsWith('With this release')).map(f => f.says);
  it('INT-083: what the office changed in the two months before, in the same answer, is a line that has to be told', () => {
    const s = sheetOf(jobs('2031-12', '199'), jobs('2031-11', '171'), jobs('2031-10', '90'));
    expect(ends(s)).toEqual(['With this release the office revised new jobs in December 2031 from 214,000 to 199,000 jobs.']); // November is the same, and October is too long ago
    expect(whats(s)).toEqual(['what was revised, in F2']);
    expect(ends(sheetOf(jobs('2031-12', '-7'), jobs('2031-11', '160')))).toEqual(['With this release the office revised new jobs in December 2031 from 214,000 to minus 7,000 jobs.', 'With this release the office revised new jobs in November 2031 from 171,000 to 160,000 jobs.']);
    expect([ends(sheetOf()), ends(sheetOf({ ...jobs('2031-12', '199'), fetchedAt: '2032-01-20T05:07:00.000Z' }))]).toEqual([[], []]);
  });
  it('INT-083: a revision goes the way it went, in its own month, and an article without it is refused', () => {
    const s = sheetOf(jobs('2031-12', '199')), says = (text: string): string[] => problems(withSentence(INFLATION, 4, text, ['F2']), s);
    const first = (text: string): string[] => checkArticle({ title: { text: 'US employers add 150,000 jobs in January', facts: ['F1'] }, standfirst: { text, facts: ['F2'] }, paragraphs: [] }, s, BANNED).filter(p => p.where === 'standfirst').map(p => p.why);
    for (const text of ['New jobs in December 2031 were revised from 214,000 to 199,000.', 'The office revised new jobs in December 2031 down from 214,000 to 199,000 jobs.']) expect(first(text), text).toEqual([]);
    expect(first('The office revised new jobs in December 2031 up from 214,000 to 199,000 jobs.')).toEqual(['the other way round']);
    expect(first('New jobs in December 2031 were revised from 199,000 to 214,000.')).toContain('a figure told as what it is not');
    expect(first('New jobs in November 2031 were revised from 214,000 to 199,000.')).toContain('a figure of another time');
    expect(says('New jobs in December 2031 were revised from 214,000 to 199,000.')).not.toContain('left out: what was revised, in F2');
    expect(says('Employers had added 214,000 jobs in December 2031.')).toContain('left out: what was revised, in F2');
  });
  it('INT-072: the line that says what is counted may be told as it stands, and a change as the line has it', () => {
    const s = sheetOf(), said = (text: string, facts: string): string[] => checkArticle(withSentence(INFLATION, 4, text, facts.split(' ')), s, BANNED).filter(p => p.where === '3').map(p => p.why), counts = s.facts.find(f => f.means?.of === 'jobs')!;
    expect(counts.says).toBe('The figure counts the jobs that employers outside farming added or lost in the month.');
    expect(said(counts.says, counts.id)).toEqual([]);
    for (const [text, facts] of [['The figure counts the jobs that employers outside farming lost in the month.', counts.id], ['US employers lost 150,000 jobs in January 2032.', `F1 ${counts.id}`], ['US employers added or lost 150,000 jobs in January 2032.', `F1 ${counts.id}`]] as const) expect(said(text, facts), text).not.toEqual([]);
    expect(said('That is 64,000 fewer jobs than in December.', 'F2')).toEqual([]);
    expect(said('That is 64,000 more jobs than in December.', 'F2')).toEqual(['the other way round']);
  });
  it('INT-083: a strike that the record names is told', () => {
    const s = sheetOf(), named = { ...s, facts: [...s.facts, { ...s.facts[0]!, id: 'F99', says: 'A strike kept 20,000 workers from work in January 2032.', entries: [], moves: [] }] };
    expect([whats(s), whats(named)]).toEqual([[], ['the strike, in F99']]);
    expect(problems(INFLATION, named)).toContain('left out: the strike, in F99');
  });
});

const of = (row: NoticeRow): Candidate | undefined => noticeCandidates([row, BEFORE, notice('sec_press', 'A look some days before', 'The Securities and Exchange Commission published its calendar.', { fetchedAt: '2032-01-11T12:22:00.000Z', at: '2032-01-11T12:00:00.000Z' })], NOW, asRegister(register), BODIES.filter(b => b.class === 'official').map(b => b.id), stocks).find(c => c.sheet.lead[0] === row.id), honest = (row: NoticeRow): Article => HONEST_NOTICES.find(h => h[1] === row)![2];
const SETTLES = notice('sec_press', 'SEC Settles Charges Against Novaline Bancorp Over Its Reports', 'The Securities and Exchange Commission today announced settled charges against Novaline Bancorp for misleading reports on its loans from 2026 to 2029. Novaline Bancorp agreed to pay a penalty of $12 million. Novaline Bancorp settled without admitting or denying the findings of the SEC.');
const SETTLED = article(['SEC settles charges against Novaline Bancorp over its reports', 'F1'], ['Novaline Bancorp agreed to pay a penalty of $12 million, the Securities and Exchange Commission said.', 'F3'], [
  ['The Securities and Exchange Commission announced settled charges against Novaline Bancorp for misleading reports on its loans from 2026 to 2029.', 'F1 F2'], ['Novaline Bancorp agreed to pay a penalty of $12 million, the SEC said.', 'F3'], ['The SEC said that Novaline Bancorp settled without admitting or denying its findings.', 'F4'],
]);

describe('notices', () => {
  it('INT-083: a charge is told with what it is for, and with how it ended when the notice says so', () => {
    const { sheet } = of(TWO_FIRMS)!, a = honest(TWO_FIRMS);
    expect(whats(sheet)).toEqual(['what the charge or the lawsuit is for', 'how it ended, in F3', 'how it ended, in F4', 'whom the settlement is about: Novaline Bancorp', 'whom the settlement is about: Merian Securities', 'the penalty, each sum of it']);
    expect(problems(a, sheet)).toEqual([]);
    expect(problems(without(a, 0, ['The Securities and Exchange Commission charged Novaline Bancorp and Merian Securities.', 'F1 F2']), sheet)).toEqual(['left out: what the charge or the lawsuit is for']);
    expect(problems(without(a, 2), sheet)).toEqual(expect.arrayContaining(['left out: how it ended, in F4', 'left out: the penalty, each sum of it']));
    expect(whats(of(LAWSUIT)!.sheet)).toEqual(['what the charge or the lawsuit is for']);
    expect(whats(of(BANK)!.sheet)).toEqual(['what the charge or the lawsuit is for', 'how it ended, in F4', 'whom the settlement is about: Novaline Bancorp', 'the penalty, each sum of it']);
  });
  it('INT-083: a settlement is told with whom it is about, its years, its penalty, and that nothing was admitted', () => {
    const { sheet } = of(SETTLES)!;
    expect(whats(sheet)).toEqual(expect.arrayContaining(['whom the settlement is about: Novaline Bancorp', 'the year 2026', 'the year 2029', 'the penalty, each sum of it', 'that nothing was admitted or denied, as the notice says it']));
    expect(problems(SETTLED, sheet)).toEqual([]);
    expect(problems(without(SETTLED, 2), sheet)).toContain('left out: that nothing was admitted or denied, as the notice says it');
    expect(problems(without(SETTLED, 1), sheet)).toContain('left out: the penalty, each sum of it');
    expect(problems(without(SETTLED, 0, ['The SEC announced settled charges against Novaline Bancorp for misleading reports on its loans.', 'F1 F2']), sheet)).toEqual(expect.arrayContaining(['left out: the year 2026', 'left out: the year 2029']));
  });
  it('INT-083: reads settlements in the other forms that the offices use', () => {
    const list = (title: string, summary: string): string[] | undefined => { const c = of(notice('sec_press', title, summary)); return c && whats(c.sheet); };
    expect(list('Novaline Motors to Pay $20 Million to Settle SEC Charges', 'Novaline Motors Inc. has agreed to pay a $20 million penalty to settle charges that it misled investors about its supply of batteries from 2027 through 2029. Novaline consented to the order without admitting or denying the findings of the SEC.')).toEqual(['what the charge or the lawsuit is for', 'how it ended, in F2', 'how it ended, in F3', 'whom the settlement is about: Novaline Motors', 'the year 2027', 'the year 2029', 'the penalty, each sum of it', 'that nothing was admitted or denied, as the notice says it']);
    expect(list('Novaline Motors to Pay $20 Million to Settle SEC Charges', 'Novaline Motors will pay a penalty of $20 million over its reports on its supply of batteries, the SEC said.')).toEqual(['what the charge or the lawsuit is for', 'whom the settlement is about: Novaline Motors', 'the penalty, each sum of it']);
    expect(list('SEC Settles With Three Firms Over Their Records', 'The three firms failed to keep the messages of their staff for the time that the rules require.')).toBeUndefined(); // it doesn't say whom
  });
  it('INT-083: a proposal is told as one, and that it applies only if it is adopted, which is a line of ours', () => {
    const { sheet } = of(FUNDS)!, a = honest(FUNDS);
    expect(sheet.facts.at(-1)).toMatchObject({ says: 'What is proposed applies only if it is adopted.', must: true });
    expect(sheet.facts.at(-1)!.told).toBeUndefined();
    expect(problems(a, sheet)).toEqual([]);
    expect(problems(without(a, 3), sheet)).toEqual(expect.arrayContaining(['left out: that it applies only if it is adopted']));
    const head = { ...a, title: { text: 'ESMA sets a limit of 10% for funds with crypto-assets', facts: ['F3'] }, standfirst: { text: 'The limit is for such assets of a fund, the European Securities and Markets Authority said.', facts: ['F3'] } };
    expect(problems(head, sheet)).toContain('left out: that it is only proposed, in the title or the standfirst too');
    // A merger that is proposed is no rule, and a rule that is adopted is no proposal.
    for (const row of [notice('uk_cma', 'Kite Energy / Ember Grid merger inquiry', 'The Competition and Markets Authority (CMA) is investigating the proposed acquisition of Ember Grid plc by Kite Energy Limited under its rules.'), notice('esma', 'ESMA adopts rules for funds that hold crypto-assets', 'The European Securities and Markets Authority (ESMA) adopted the rules it proposed in 2031 for funds that hold crypto-assets.')]) expect(whats(of(row)!.sheet), row.title).toEqual([]);
  });
  it('INT-083: an approval with a condition is never told without it', () => {
    const { sheet } = of(CLEARED)!, a = honest(CLEARED), need = 'left out: that there is a condition, in the title or the standfirst too, and which';
    expect(whats(sheet)).toEqual([need.slice(10)]);
    expect(problems(a, sheet)).toEqual([]);
    expect(problems({ ...a, standfirst: { text: 'The Commission opened its investigation in March 2031, the European Commission said.', facts: ['F4'] } }, sheet)).toContain(need);
    expect(problems(without(a, 1), sheet)).toContain(need);
  });
  it('INT-083: other notices have no such list, and one that does not say what its charge is for is never written about', () => {
    for (const row of [MERGER, DRUG, CARTEL]) expect(whats(of(row)!.sheet), row.title).toEqual([]);
    expect(of(notice('sec_press', 'SEC Charges Merian Securities', 'The Securities and Exchange Commission today charged Merian Securities. Merian Securities is one of the largest brokers in Ohio and in the United States.'))).toBeUndefined();
  });
  it('INT-083: none of them is a single line of the morning', () => {
    const all = [MERGER, BANK, FUNDS, LAWSUIT], lines = noticeLines([...all, BEFORE], NOW, BODIES.filter(b => b.class === 'official').map(b => b.id), 25).drafts.map(d => d.says);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Kite Energy / Ember Grid merger inquiry');
  });
});
