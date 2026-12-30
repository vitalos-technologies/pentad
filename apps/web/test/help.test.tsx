// Help and glossary (APP-250): the topics it must have, the words of the other screens, the search, and that it needs nobody.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { OrderStatus } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { find, GROUPS } from '../src/screens/help.tsx';
import { orderState } from '../src/words.ts';

const open = (): void => { window.history.replaceState(null, '', '/help'); render(<App />); };
const terms = (): string[] => [...document.querySelectorAll('dt')].map(e => e.textContent);
const type = (text: string): void => { fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } }); };

test('it has the signals, paper and live, the states of an order, why a price can be old and how to install', () => {
  expect(GROUPS.map(g => g.name)).toEqual(['Signals and calls', 'Paper and live', 'The states of an order', 'Why a price can be old', 'Install Pentad']);
  open();
  expect(terms()).toEqual(GROUPS.flatMap(g => g.entries.map(([term]) => term)));
});

test('every state an order can have is explained, by the word the other screens use', () => {
  const order = demo.demoOrder('paper', 'demo')!.order, named = GROUPS[2]!.entries.map(([term]) => term), states = OrderStatus.shape.order.shape.status.options;
  expect(states.length).toBeGreaterThan(7);
  for (const status of states) expect(named).toContain(orderState({ ...order, status })[0]);
  expect(named.join(' ')).toContain(orderState({ ...order, status: 'cancelled', filled_qty: '1' })[0]);
});

test('the search takes every word typed, in any order, and gives everything back', () => {
  open();
  const all = terms();
  type('closed MARKET');
  expect(terms()).toContain('The market is closed');
  expect(terms().length).toBeLessThan(all.length);
  type('iphone');
  expect(terms()).toEqual(['On an iPhone']);
  type('zebra');
  expect([terms(), screen.getByRole('status').textContent]).toEqual([[], 'Nothing here has that word.']);
  type('  ');
  expect(terms()).toEqual(all);
  expect(find('.*')).toEqual([]);
});

test('without a connection, and without ever having been open, all of it is there, and nothing is asked for it', () => {
  vi.stubGlobal('navigator', { onLine: false });
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  open();
  expect(terms().length).toBeGreaterThan(20);
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).not.toContain('/api/help');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Paper mode' })).toBeNull(); // it doesn't guess
});

test('it is in the menu, and found there by everyday words', async () => {
  const { search } = await import('../src/components/places.tsx');
  for (const typed of ['help', 'glossary', 'words', 'explain signals']) expect(search(typed).map(p => p.to), typed).toContain('/help');
});
