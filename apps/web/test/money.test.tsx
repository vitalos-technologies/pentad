// Screens 25, 26, 27 and 43 (APP-225, APP-226, APP-227, APP-243).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Allocation } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';
import { LATER } from './screens.ts';
import { share } from '../src/components/parts.tsx';

const answer = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
const open = (path: string, reply: (url: string) => object): void => { vi.mocked(fetch).mockImplementation(async url => answer(reply(url as string))); window.history.replaceState(null, '', path); render(<App />); };
const text = (): string => document.body.textContent;
const state = (id: string, name: string): object => LATER.find(s => s.id === id)!.states[name]!;
const figure = (label: string): string | null | undefined => [...document.querySelectorAll('dt')].find(e => e.textContent === label)?.parentElement!.querySelector('dd')?.textContent;

test('Portfolio and Scorecard lead to them, below what is drawn', async () => {
  open('/portfolio', () => demo.demoPortfolio('paper'));
  await screen.findByText('$17,977.80');
  expect([...document.querySelectorAll('.linkrow')].map(a => a.getAttribute('href'))).toEqual(['/orders', '/cash', '/allocation', '/profit-loss', '/portfolio-history']);
});

test('Allocation: every name with its share and value, cash beside them, and the limit in words', async () => {
  open('/allocation', () => demo.demoAllocation('paper'));
  await screen.findByText('82.45%');
  expect(screen.getByRole('link', { name: /^MERI/ }).textContent).toMatch(/7\.66%\$7,840\.80$/);
  expect(screen.getByRole('link', { name: /^MERI/ }).getAttribute('href')).toBe('/portfolio/MERI');
  expect(screen.queryByText(/^A buy may bring/)).toBeNull();
  openMore();
  screen.getByText('A buy may bring one stock or coin to 10% of your portfolio at most. When its price rises, it can grow past that by itself. Nothing is sold because of that.');
  expect(figure('Cloud')).toBe('$7,840.80 · 7.66%');
});

test('Allocation: a name without a price is said, with what that does to the shares; one over the limit is marked in words', async () => {
  open('/allocation', () => state('25-allocation', 'no-price'));
  await screen.findByText('Without a price, so not in the total: HELX');
  openMore();
  screen.getByText('Pentad doesn’t know what it is worth now. If it did, each percentage below would be smaller.');
  expect(screen.getByRole('link', { name: /^HELX/ }).textContent).toContain('No price');
  document.body.innerHTML = '';
  open('/allocation', () => state('25-allocation', 'over-limit'));
  await screen.findByText('Over 10%');
});

test('Allocation: in every sample the names and the cash make the whole, and so do the kinds and the sectors', () => {
  const filled = [demo.demoAllocation('paper'), state('25-allocation', 'empty'), state('25-allocation', 'no-price'), state('25-allocation', 'over-limit')] as Allocation[];
  for (const a of filled) for (const parts of [a.names, a.classes, a.sectors]) {
    const sum = (of: (x: { value_cents: number | null; weight_bps: number | null }) => number | null): number => [...parts, a.cash!].reduce((s, x) => s + (of(x) ?? 0), 0);
    expect(sum(x => x.value_cents)).toBe(a.total_cents);
    expect(Math.abs(sum(x => x.weight_bps) - 10_000)).toBeLessThanOrEqual((parts.length + 1) / 2); // each is rounded by itself
  }
});

test('Profit and loss: the parts, which add up on the screen too', async () => {
  open('/profit-loss', () => demo.demoProfitLoss('paper', 'all'));
  await screen.findByText('Gains made by selling');
  const cents = (label: string): number => Number(figure(label)!.replace(/[$,+.]/g, '').replace('\u2212', '-'));
  const labels = ['Gains made by selling', 'Change in what is held', 'Dividends', 'Fees', 'Money paid in', 'Not explained'];
  expect(labels.reduce((sum, l) => sum + cents(l), 0)).toBe(cents('Change in value'));
  expect(figure('Change in value')).toBe('+$2,420.00');
  expect(screen.getByRole('link', { name: /^KITE/ }).textContent).toContain('Made +$1,742.20');
});

test('Profit and loss: what is not known and what is not explained is said, and no gain made or open is made up', async () => {
  open('/profit-loss', () => state('26-profit-loss', 'mixed'));
  await screen.findByText('Gains, made and open together');
  expect(screen.queryByText('Gains made by selling')).toBeNull();
  // Without a tap: that a cost is not known, and what nothing explains.
  screen.getByText('Cost not known: MERI');
  expect(screen.getByText('Not explained: the number held of HELX, $0.11 more in cash').parentElement!.className).toContain('c-amber');
  openMore();
  screen.getByText(/^Pentad doesn’t know what was paid for it\. So it can’t say how much of the gain was made by selling/);
  screen.getByText('Pentad has no record of where this came from, so it doesn’t count it as a gain or a loss.');
  expect([figure('Money paid in'), figure('Not explained')]).toEqual(['$500.00', '$8.89 less']); // no sign and no colour of a gain
  screen.getByText('Money you pay in is not a gain, and money you take out is not a loss. So it has a line of its own.');
  expect(screen.getByRole('link', { name: /^HELX/ }).textContent).toMatch(/Not explained$/);
});

test('the range asks again for its own time', async () => {
  const asked: string[] = [];
  open('/profit-loss', url => { if (url.includes('profit')) asked.push(url); return demo.demoProfitLoss('paper', url.endsWith('30') ? '30' : 'all'); });
  fireEvent.click(await screen.findByRole('button', { name: '30 days' }));
  await vi.waitFor(() => expect(asked).toEqual(['/api/profit-loss?range=all', '/api/profit-loss?range=30']));
});

test('Portfolio history: a day is opened from the list, and one that was not stored is a gap', async () => {
  open('/portfolio-history', url => (url.endsWith('=2026-12-24') ? state('27-portfolio-history', 'gap') : state('27-portfolio-history', 'events')));
  await screen.findByText('Bought HELX');
  expect(text()).toMatch(/50 · 24 Dec, 15:00 UK/);
  expect(text()).toMatch(/Dividend MERI28 Dec\$7\.00/); // a day alone has no time
  expect(text()).toMatch(/Paid in28 Dec · outside Pentad\$500\.00/);
  fireEvent.click(screen.getByRole('button', { name: /^24 Dec/ }));
  await screen.findByText('What was held then is not known.');
  expect(within(screen.getByRole('button', { name: /^24 Dec/ })).getByText('Not stored')).toBeTruthy();
  expect(text()).not.toMatch(/MERI|HELX/); // never the holdings of another day
});

test('Scorecard and Performance breakdown say the same of each check', async () => {
  open('/scorecard', () => demo.demoScorecard('paper', 'all'));
  await screen.findByText('Check accuracy');
  const on = (rows: string): Record<string, string> => Object.fromEntries([...document.querySelectorAll(rows)].flatMap(r => { const m = /(Fundamentals|Sentiment|Technicals).*?(\d+%)/.exec(r.textContent); return m ? [[m[1]!, m[2]!]] : []; })), card = on('.acc-row');
  expect(card).toEqual({ Fundamentals: '61%', Sentiment: '48%', Technicals: '66%' });
  cleanup();
  open('/analytics', () => demo.demoPerformance('paper', 'all'));
  await screen.findByText('How often it was right');
  expect(on('.kv-row')).toEqual(card);
});

test('Performance breakdown: a share only with enough cases, else the count alone', async () => {
  open('/analytics', () => state('43-analytics', 'ranked'));
  await screen.findByText('What the trades earned');
  const rows = [...document.querySelectorAll('.kv-row')].map(r => r.textContent);
  expect(rows).toContain('Cloud12 of 17 right71%');
  expect(rows).toContain('Energy2 of 2 right'); // not 100%
  expect(screen.getByText('Left out: LUMA').parentElement!.className).toContain('c-amber');
  openMore();
  for (const why of ['The number you hold doesn’t fit Pentad’s records, so its gain can’t be worked out.', /^A percentage shows from 10 cases on\. With fewer, .* you only see the count/, /^“Right” means that the price did what was expected/, /Dividends and fees are not in it\.$/]) screen.getByText(why);
});

test('the eye on Today hides the money on all four, and leaves the shares', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  for (const [path, body] of [['/allocation', demo.demoAllocation('paper')], ['/profit-loss', demo.demoProfitLoss('paper', 'all')], ['/portfolio-history', state('27-portfolio-history', 'events')], ['/analytics', demo.demoPerformance('paper', 'all')]] as const) {
    document.body.innerHTML = '';
    open(path, () => body);
    await screen.findAllByText('••••', { exact: false });
    expect([path, /\$\d/.test(text())]).toEqual([path, false]);
  }
});

test('APP-225: a weight always has two places, below zero too', () => {
  expect([430, 766, 5, 0, 10_000, -3, -120].map(share)).toEqual(['4.30%', '7.66%', '0.05%', '0.00%', '100.00%', '−0.03%', '−1.20%']);
});
