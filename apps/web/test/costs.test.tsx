// Screen 48: AI usage and costs (APP-248, and APP-213: a limit is never shown as money spent).
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { App } from '../src/app.tsx';
import { aiCost } from '../src/words.ts';
import { ACTS, openMore } from './open-more.ts';
import { LATER } from './screens.ts';

const costs = LATER.find(s => s.id === '48-ai-usage')!;
const open = (body: object): void => {
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(body)));
  window.history.replaceState(null, '', '/costs');
  render(<App />);
};
const rows = (): string[] => [...document.querySelectorAll('.costs .row')].map(e => e.textContent);

test.each([[0, '$0.00'], [1, 'Under $0.0001'], [49, 'Under $0.0001'], [50, '$0.0001'], [23_100, '$0.0231'], [999_950, '$1.0000'], [6_000_000, '$6.0000'], [1_234_567_800, '$1,234.5678']])('%i millionths of a dollar are written %s', (micro, words) => {
  expect(aiCost(micro)).toBe(words);
});

test('a day has its sum, its agents and its run; days without a count say so in one row and never "$0"', async () => {
  open(costs.states['a-dear-day']!);
  await screen.findByText('$1.6815');
  expect(rows()).toEqual([
    '28 DecFundamentals $0.0231 · Sentiment $0.0763 · Portfolio manager $0.0249$0.1243301 calls',
    '27 DecFundamentals $0.0231 · Sentiment $1.2620 · Portfolio manager $0.0249 · Other $0.00012 calls counted at the most$1.3101152 calls',
    'Evening run$1.3100 · 151 calls', 'Outside an evening run$0.0001 · 1 call',
    '26 DecNothing counted', '25 DecFundamentals $0.0231 · Sentiment $0.0712 · Portfolio manager $0.0249$0.1192301 calls', '24 DecFundamentals $0.0231 · Sentiment $0.0799 · Portfolio manager $0.0249$0.1279301 calls', '29 Nov to 23 DecNothing counted',
  ]);
  expect([...document.querySelectorAll('.costs a')].map(a => a.getAttribute('href'))).toEqual(Array(4).fill('/runs/demo'));
  expect(screen.getByText('4 days counted since 1 Dec')).toBeTruthy();
});

test('today without a count has no figure and no bar, only the limit, which is called one', async () => {
  open(costs.states['not-today']!);
  await screen.findByText('Limit $6.00 a day');
  const today = document.querySelector('.daily')!;
  expect(today.textContent).toBe('TodayNothing countedLimit $6.00 a day');
  expect(today.querySelector('.bar')).toBeNull();
});

test('nothing counted at all is not "no cost"; whose count it is stands behind the "i"', async () => {
  open(costs.states.empty!);
  await screen.findByText('Nothing counted this month');
  expect(document.querySelector('.hero')!.textContent).toBe('—');
  expect(document.querySelector('main')!.textContent).not.toContain('$0');
  expect(screen.queryByText(/The bill from Anthropic/)).toBeNull();
  openMore();
  expect([...document.querySelectorAll('.short-more p')].map(p => p.textContent)).toEqual(['Pentad counts this itself. The bill from Anthropic, who make the AI, may differ. A day on which nothing was counted may still have cost something.', 'If Pentad never hears what a question to the AI cost, it counts the most it could have cost.', 'Once the limit of a day is reached, the AI is asked nothing more that day.']);
  expect(document.querySelectorAll(ACTS)).toHaveLength(0);
});
