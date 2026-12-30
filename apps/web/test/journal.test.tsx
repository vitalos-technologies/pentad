// Screen 34: Decision journal (APP-234, on the shared list of APP-253).
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { DecisionJournal } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { LATER } from './screens.ts';

const journal = LATER.find(s => s.id === '34-decision-journal')!, ways = journal.states['every-way'] as DecisionJournal;
let asked: string[] = [];
const open = (answer: (query: URLSearchParams) => object): void => {
  asked = [];
  vi.mocked(fetch).mockImplementation(async input => {
    const url = new URL(input as string, 'http://x');
    if (url.pathname !== '/api/decisions') return new Response('{}', { status: 404 });
    asked.push(url.search);
    return new Response(JSON.stringify(answer(url.searchParams)));
  });
  window.history.replaceState(null, '', '/decisions');
  render(<App />);
};
const heads = (): string[] => [...document.querySelectorAll('.act-text')].map(e => e.textContent);
const became = (): string[][] => [...document.querySelectorAll('.became')].map(e => [...e.children].map(c => c.textContent));
const REASON = 'Fundamentals and Technicals are both positive.';

test('each decision goes through the limits, the answer, the order and the grade, in the order in which it happened', async () => {
  open(() => ways);
  await screen.findByText('Hold BTC/USD');
  expect(became()).toEqual([
    [`${REASON} Results are due within five days.`, 'Passed the limits.', 'You confirmed it: today, 21:58 UK.', 'Order: filled, 9.895 of 9.895 at $413.20', 'The trade: right, the price rose 3.2% so far.'],
    [REASON, 'Blocked by the limits: Position limit.', 'The call: wrong, the price fell 4.1%.'],
    [REASON, 'Passed the limits.', 'You skipped it: today, 22:10 UK.'],
    [REASON, 'Passed the limits.', 'Expired: a newer run replaced it.'],
    [REASON, 'Passed the limits.', 'You approved it: today, 21:50 UK.', 'Then a check failed: Position limit.'],
    [REASON, 'Passed the limits.', 'You confirmed it: 27 Dec, 21:58 UK.', 'Order: rest cancelled, 4 of 9.895 at $413.00'],
    [REASON, 'Passed the limits.', 'You confirmed it: 27 Dec, 21:58 UK.', 'Order: rejected, 0 of 9.895'],
    [REASON, 'The call: wrong, because its prices never came.'],
    [REASON],
  ]);
});

test('a blocked idea has no order and no grade of a trade, and a practice one says that it is one', async () => {
  open(() => ways);
  await screen.findByText('Hold BTC/USD');
  const rows = [...document.querySelectorAll('.decision')];
  expect([rows[1]!.querySelector('.became-order'), rows[1]!.textContent.includes('The trade')]).toEqual([null, false]);
  expect(rows.map(r => r.textContent.includes('Practice'))).toEqual(rows.map((_, k) => k === 8));
});

test('a decision opens its report of that evening, and its order opens the order', async () => {
  open(() => ways);
  await screen.findByText('Hold BTC/USD');
  expect([...document.querySelectorAll('.decision')].map(r => [...r.querySelectorAll('a')].map(a => a.getAttribute('href')))).toEqual([
    ['/research/demo/NOVA', '/orders/demo'], ...Array.from({ length: 4 }, () => ['/research/demo/NOVA']), ['/research/demo/NOVA', '/orders/part'], ['/research/demo/NOVA', '/orders/none'], ['/research/demo/BTC~USD'], ['/research/demo/NOVA'],
  ]);
});

test('"Buy or sell" is asked of the Worker, and so is the page after it', async () => {
  const trades = ways.items.filter(d => d.call !== 'hold'), page = (items: DecisionJournal['items'], next: string | null): DecisionJournal => ({ ...ways, items, next });
  open(q => (q.get('only') !== 'trades' ? ways : q.has('before') ? page(trades.slice(2, 3), null) : page(trades.slice(0, 2), 'a:BTC/USD')));
  await screen.findByText('Hold BTC/USD');
  fireEvent.click(screen.getByRole('button', { name: 'Buy or sell' }));
  await vi.waitFor(() => { expect(heads()).toHaveLength(2); });
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
  await vi.waitFor(() => { expect(heads()).toHaveLength(3); });
  expect(asked).toEqual(['', '?only=trades', '?only=trades&before=a%3ABTC%2FUSD']);
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
});

test('nothing decided, and nothing to buy or sell, are two different lines; no button acts', async () => {
  open(() => journal.states.empty!);
  await screen.findByText('No decision has been made yet.');
  fireEvent.click(screen.getByRole('button', { name: 'Buy or sell' }));
  await screen.findByText('No decision to buy or sell yet.');
  expect([...document.querySelectorAll('main button')].map(b => b.textContent)).toEqual(['All', 'Buy or sell']);
});
