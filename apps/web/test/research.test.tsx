// Screens 32 and 33: Research centre and Agent report (APP-232, APP-233).
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { AgentReport, ResearchCentre } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { ACTS, openMore } from './open-more.ts';
import { partOf, reportPath, researchPath, routeFor } from '../src/routes.ts';
import { LATER, SCREENS } from './screens.ts';

const of = (id: string, state?: string): object => { const s = [...SCREENS, ...LATER].find(x => x.id === id)!; return state === undefined ? s.answer : s.states[state]!; };
const centre = (state?: string): object => of('32-research-centre', state), report = (state?: string): object => of('33-agent-report', state);
let asked: string[] = [];
const open = (path: string, body: object | null): void => {
  asked = [];
  vi.mocked(fetch).mockImplementation(async input => { if (input !== '/api/passkeys') asked.push(input as string); return new Response(JSON.stringify(body), { status: body ? 200 : 404 }); });
  window.history.replaceState(null, '', path);
  render(<App />);
};
const tap = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })); };
const names = (): string[] => [...document.querySelectorAll('.rn .tk')].map(e => e.textContent);
const rowOf = (symbol: string): Element => [...document.querySelectorAll('.rn')].find(e => e.querySelector('.tk')!.textContent === symbol)!;
const text = (selector: string): string[] => [...document.querySelectorAll(selector)].map(e => e.textContent);

test('an evening and a name go into the address and come out whole, a coin too', () => {
  for (const [run, symbol] of [['latest', 'NOVA'], ['daily-a-2026-12-28', 'BTC/USD'], ['practice-a-2026-12-28', 'BRK.B']] as const) {
    const path = reportPath(run, symbol);
    expect([routeFor(path)?.id, partOf(path), partOf(path, 3)]).toEqual(['33-agent-report', run, symbol]);
    expect(path).not.toMatch(/%2F/i);
  }
  expect([researchPath('latest'), researchPath('daily-a-2026-12-28')]).toEqual(['/research', '/research?run=daily-a-2026-12-28']);
  expect(partOf('/research/demo/%E0%A4%A', 3)).toBeNull();
});

test('Research centre: due, done and pinned are three figures, and every name stands in its group', async () => {
  open('/research', centre('changed-and-missing'));
  await screen.findByText('Run incomplete');
  expect(asked).toEqual(['/api/research']);
  expect(text('.stats3 > div')).toEqual(['8Due', '6Done', '5Pinned']);
  expect(text('section .h2row').map(t => t.replace(/\n\s*/g, ''))).toEqual(['Pinned5', 'Held1', 'Others2']);
  expect(names()).toHaveLength(8);
});

test('Research centre: what the letters mean stands behind one "i" beside the first list, and a screen reader hears whole words', async () => {
  open('/research', centre('changed-and-missing'));
  await screen.findByText('Run incomplete');
  expect(screen.queryByRole('link', { name: /F[+=\u2212\u00b7]/ })).toBeNull();
  expect(screen.getAllByRole('link', { name: /Fundamentals (positive|neutral|negative|no verdict), Sentiment / }).length).toBeGreaterThan(0);
  const [i, ...more] = screen.getAllByRole('button', { name: 'About: the letters F, S and T' });
  expect([more.length, i!.parentElement!.querySelector('h2')!.textContent, screen.queryByText(/no verdict/)]).toEqual([0, 'Pinned', null]);
  fireEvent.click(i!);
  expect(i!.parentElement!.textContent).toContain('F Fundamentals: the company itselfS Sentiment: the news about itT Technicals: the trend of its price+ speaks for it, = neither way, \u2212 speaks against it, \u00b7 nothing to go on');
});

test('Research centre: what changed and what was missing, each with its reason, and only those behind the chip', async () => {
  open('/research', centre('changed-and-missing'));
  await screen.findByText("Changes since 27 Dec, which wasn't whole");
  tap('Changed');
  expect(names()).toEqual(['NOVA', 'HELD']);
  expect([...rowOf('NOVA').querySelectorAll('.rn-line')].map(e => e.textContent)).toEqual(['Fundamentals: was neutral, now positive.', 'Technicals: was negative on 23 Dec, now positive.']);
  tap('Missing');
  expect(names()).toEqual(['BTC/USD', 'ZZZ']);
  expect(rowOf('BTC/USD').querySelector('.rn-line')!.textContent).toBe('Fundamentals: There was nothing to judge it on.');
});

test('Research centre: a name leads to its report of that evening, and one without any verdict leads nowhere', async () => {
  open('/research?run=demo', centre('changed-and-missing'));
  await screen.findByText('Run incomplete');
  expect(asked).toEqual(['/api/research?run=demo']);
  expect(['NOVA', 'BTC/USD', 'ZZZ'].map(s => rowOf(s).getAttribute('href'))).toEqual(['/research/demo/NOVA', '/research/demo/BTC~USD', null]);
  expect(rowOf('ZZZ').querySelector('.call')).toBeNull();
  expect(rowOf('ZZZ').querySelector('.sigs')!.textContent).toBe('F·S·T·');
});

test('Research centre: nothing changed, nothing to compare with, and nothing missing are three different things', async () => {
  open('/research', centre());
  await screen.findByText('Run complete');
  tap('Changed');
  expect(screen.getByText('There is no earlier evening to compare with.')).toBeTruthy();
  tap('Missing');
  expect(screen.getByText('Nothing was missing.')).toBeTruthy();
});

test('Research centre: a practice evening without news says both, and that nothing changed', async () => {
  open('/research', centre('practice-without-news'));
  await screen.findByText('Practice evening: nothing to approve');
  expect(screen.getByText('Sentiment is not used')).toBeTruthy();
  openMore();
  for (const why of [/on real prices, but with a pretend account\. Nothing is bought or sold\.$/, /No news source is on your list, so it has nothing to judge\.$/]) screen.getByText(why);
  expect(screen.getByText('Changes since 27 Dec')).toBeTruthy();
  tap('Changed');
  expect(screen.getByText('No check changed.')).toBeTruthy();
});

test('Research centre: on a US holiday the shares say which day they are from, and the coin does not', async () => {
  open('/research', centre('coins-only'));
  await screen.findByText('US market closed: coins only');
  tap('Missing');
  expect(names()).toEqual(['NOVA', 'MERI', 'HELX', 'KITE']);
  expect([document.querySelectorAll('.rn-line').length, screen.getAllByText('From 24 Dec: the US market was closed.').length]).toEqual([0, 1]); // one reason for all, said once
  openMore();
  screen.getByText('Fundamentals, Sentiment, Technicals, for 4 stocks and coins.');
  expect(text('.stats3 > div')).toEqual(['5Due', '1Done', '5Pinned']);
});

test('Research centre: one name without any verdict does not take the sentence about Sentiment away', async () => {
  const none = { sign: 'none', label: 'No verdict' } as const, was = centre('practice-without-news') as ResearchCentre;
  open('/research', { ...was, names: [{ ...was.names[0]!, checks: { fundamentals: none, sentiment: none, technicals: none } }, ...was.names.slice(1)] });
  await screen.findByText('Sentiment is not used');
});

test('Research centre: a name with one verdict of three still opens its report', async () => {
  const none = { sign: 'none', label: 'No verdict' } as const, was = centre() as ResearchCentre, [n] = was.names;
  open('/research', { ...was, names: (['fundamentals', 'sentiment', 'technicals'] as const).map((k, at) => ({ ...n!, symbol: `ONE${at}`, checks: { fundamentals: none, sentiment: none, technicals: none, [k]: n!.checks[k] } })) });
  await screen.findByText('Run complete');
  expect([0, 1, 2].map(k => rowOf(`ONE${k}`).getAttribute('href'))).toEqual([0, 1, 2].map(k => `/research/demo/ONE${k}`));
});

test('Research centre: before the first evening', async () => {
  open('/research', centre('empty'));
  await screen.findByText(/^No evening yet\. Next run /);
  expect(document.querySelector('.stats3')).toBeNull();
});

test('an evening that is not there says so', async () => {
  open('/research?run=gone', null);
  await screen.findByText('There is no such evening, or it has not finished.');
});

test('a report that is not there says so', async () => {
  open('/research/demo/GONE', null);
  await screen.findByText('There is no report on it from that evening.');
});

test('Agent report: which checks disagree, and what each verdict rests on apart from what else it had', async () => {
  open('/research/demo/NOVA', report('all-that-it-had'));
  await screen.findByText('They disagree');
  expect(asked).toEqual(['/api/research/NOVA?run=demo']);
  expect(text('.kv-row')).toEqual(['PositiveFundamentals', 'NeutralSentiment', 'NegativeTechnicals']);
  const [fundamentals, sentiment, technicals, manager] = document.querySelectorAll('.reads > section');
  expect([...fundamentals!.querySelectorAll('.had')].map(l => [...l.querySelectorAll('li')].map(i => i.textContent))).toEqual([
    ['Revenue, change on a year beforeQ3 2026 · SEC 10-Q · 5 Nov+31%', 'Operating marginQ3 2026 · SEC 10-Q · 5 Nov22.4%'], ['Net income, change on a year beforeQ3 2026 · SEC 10-Q · 5 Nov−4.2%', 'Next earnings dateQ3 2026 · SEC 10-Q · 5 Nov28 Jan 2027'],
  ]);
  expect(fundamentals!.textContent).toContain('From 23 Dec, with what it had on that day.');
  expect(fundamentals!.textContent).toContain('Not there: Free cash flow, Debt to equity.');
  expect(sentiment!.textContent).toContain('27 Dec, 09:30 UK · read as bearish');
  expect(technicals!.textContent).toContain('$425.36');
  expect(manager!.textContent).toContain('Two of three checks must be positive for a buy.');
  expect(manager!.textContent).toContain('Results are due within five days.');
});

test('Agent report: a figure has the colour of its sign, and a sentence with figures in it has none', async () => {
  const was = report('all-that-it-had') as AgentReport, facts = ['+31%', '-4.2%', '\u2212$1.2 billion', '-1.24 billion TWD', '22.4%', '-$0.10 against an estimate of -$0.20 (+100%)', '$0.10 against an estimate of $0.20 (-50%)', '2027-01-28'];
  open('/research/demo/NOVA', { ...was, fundamentals: { ...was.fundamentals, had: { stories: [], missing: [], facts: facts.map((value, k) => ({ ...was.fundamentals.had!.facts[0]!, id: `f${k}`, value })) } } });
  await screen.findByText('They disagree');
  expect([...document.querySelector('.had')!.querySelectorAll('b')].map(b => [b.textContent, b.className])).toEqual([
    ['+31%', 'pos'], ['\u22124.2%', 'neg'], ['\u2212$1.2 billion', 'neg'], ['\u22121.24 billion TWD', 'neg'], ['22.4%', ''], ['\u2212$0.10 against an estimate of \u2212$0.20 (+100%)', ''], ['$0.10 against an estimate of $0.20 (\u221250%)', ''], ['28 Jan 2027', ''],
  ]);
  expect(document.querySelectorAll('.reads > section')[2]!.querySelector('b.neg')!.textContent).toBe('\u22123.0%');
});

test.each([[['fundamentals'], ['technicals'], true], [['fundamentals'], [], false], [[], ['technicals'], false], [[], [], false]] as const)('Agent report: positive %j and negative %j disagree: %s', async (plus, minus, disagree) => {
  const was = report() as AgentReport;
  open('/research/demo/NOVA', { ...was, signs: { plus: [...plus], equal: ['sentiment'], minus: [...minus], none: [] } });
  await screen.findByText('The three checks');
  expect(screen.queryByText('They disagree') !== null).toBe(disagree);
});

test('Agent report: a headline is a stranger\'s words, never markup and never a link', async () => {
  open('/research/demo/NOVA', report('all-that-it-had'));
  const line = await screen.findByText(/raises<\/b> its guidance/);
  expect([line.querySelector('b'), line.closest('a')]).toEqual([null, null]);
});

test('Agent report: what is not known is said and not made up', async () => {
  open('/research/demo/NOVA', report('no-verdict'));
  await screen.findByText('It made no call on this stock or coin.');
  screen.getByText('Not everything is stored'); // once, for all of it
  openMore();
  for (const what of ['What Fundamentals had in front of it.', 'What Sentiment had in front of it.']) screen.getByText(what);
  expect([screen.queryByText('They disagree'), screen.queryByText('200-day average'), document.querySelector('.call')]).toEqual([null, null, null]);
});

test('Agent report: Sentiment that is not used has no list and no bar', async () => {
  open('/research/demo/NOVA', report('practice-without-news'));
  const why = await screen.findByText("News isn't used: no source on your list.");
  expect(why.closest('section')!.querySelector('.had, .had-note, .bar')).toBeNull();
  expect(screen.getByText('Practice evening: nothing to approve')).toBeTruthy();
});

test('neither screen has a button that acts: only the chips are buttons', async () => {
  open('/research', centre('changed-and-missing'));
  await screen.findByText('Run incomplete');
  expect(text(ACTS)).toEqual(['All', 'Changed', 'Missing']);
});
test('nor has the report', async () => {
  open('/research/demo/NOVA', report('all-that-it-had'));
  await screen.findByText('They disagree');
  expect(text(ACTS)).toEqual([]);
});

test.each([
  ['14-daily-run', undefined, '27 min', 'All stocks of this run', '/research?run=demo'], ['14-daily-run', 'running', 'Run in progress', 'All stocks of this run', null], ['14-daily-run', 'failed', 'Run failed', 'All stocks of this run', null],
  ['09-asset', undefined, 'Novaline Systems', 'Agent report', '/research/latest/NOVA'], ['09-asset', 'first-day', 'Novaline Systems', 'Agent report', null],
  ['04-position', undefined, 'Meridian Cloud', 'Manager view Hold while earnings remain on track.', '/research/demo/MERI'],
] as const)('%s (%s): the way to the research', async (id, state, words, name, to) => {
  open(SCREENS.find(s => s.id === id)!.path, of(id, state));
  await screen.findByText(words);
  expect(screen.queryByRole('link', { name })?.getAttribute('href') ?? null).toBe(to);
});
