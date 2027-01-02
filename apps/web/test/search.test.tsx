// Screen 22 (APP-222): the phone searches what it has, and what is typed never leaves it.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { SearchIndex } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';

const KEY = 'pentad:searches';
let index: SearchIndex, status = 200;
const open = async (): Promise<void> => { cleanup(); window.history.replaceState(null, '', '/search'); render(<App />); await screen.findByRole('searchbox'); if (status === 200) await vi.waitFor(() => expect(document.querySelector('[aria-busy]')).toBeNull()); };
const type = (value: string): void => { fireEvent.change(screen.getByRole('searchbox'), { target: { value } }); };
/** Each group with its rows: the text, what stands under it and where it leads. */
const found = (): Record<string, string[]> => Object.fromEntries([...document.querySelectorAll('main section:not(.keynews)')].map(s => [s.querySelector('h2')!.textContent, [...s.querySelectorAll('.row')].map(r => `${r.querySelector('.act-text')!.textContent} | ${r.querySelector('.sub')!.textContent} | ${r.getAttribute('href')}`)]));
beforeEach(() => {
  status = 200; index = SearchIndex.parse(demo.demoSearch('paper'));
  vi.mocked(fetch).mockImplementation(async url => (url === '/api/search' ? new Response(JSON.stringify(index), { status }) : new Response('{}', { status: 404 })));
});

test('names, orders, decisions and screens in groups; a held name opens Position, any other Asset detail', async () => {
  await open();
  type('meri');
  expect(found()['Stocks and coins']).toEqual(['MERI | Meridian Cloud · held | /portfolio/MERI']);
  type('nova');
  const nova = found();
  expect(Object.keys(nova)).toEqual(['Stocks and coins', 'Orders', 'Newest decisions']);
  expect(nova['Stocks and coins']).toEqual(['NOVA | Novaline Systems | /asset/NOVA']);
  expect(nova['Newest decisions']![0]).toMatch(/^NOVA \| .* UK \| \/runs\/demo$/);
  type('history');
  expect(found()).toEqual({ Screens: ['Portfolio history | Screen | /portfolio-history', 'Order history | Screen | /orders', 'Activity | Screen | /activity', 'Trade ledger | Screen | /trades', 'Decision journal | Screen | /decisions', 'Scorecard | Screen | /scorecard'] });
});

test('every word begins a word, in any case; the ticker itself comes first; signs find nothing by accident', async () => {
  index.names = [['NOVB', 'Beta'], ['ANOV', 'Nov Holdings'], ['NOV', 'Something'], ['BRK.B', 'Berkshire Hathaway'], ['BTC/USD', 'Bitcoin']].map(([symbol, name]) => ({ symbol: symbol!, sub: name!, name: name!, logo: null, held: false, covered: symbol !== 'NOVB' }));
  index.orders = []; index.decisions = [];
  await open();
  const names = (q: string): string[] => { type(q); return (found()['Stocks and coins'] ?? []).map(r => r.split(' | ')[0]!); };
  expect(names('nov')).toEqual(['NOV', 'NOVB', 'ANOV']);
  expect(found()['Stocks and coins']![1]).toBe('NOVB | Beta · not covered now | /asset/NOVB');
  expect(names('brk.b')).toEqual(['BRK.B']);
  expect(names('BTC/usd')).toEqual(['BTC/USD']);
  expect(names('hathaway berk')).toEqual(['BRK.B']);
  expect(names('erk')).toEqual([]);
  expect(names('.*')).toEqual([]);
  expect(screen.getByRole('status').textContent).toBe('Nothing found for “.*”.');
  expect(screen.getByText('Newest decisions only')).toBeTruthy();
});

test('orders are found by side, name and state; one made outside leads to its name', async () => {
  const o = index.orders[0]!;
  index.orders = [{ ...o, id: 'a', symbol: 'NOVA', side: 'buy', status: 'filled', filled_qty: '1', outside: false }, { ...o, id: 'b', symbol: 'MERI', side: 'sell', status: 'cancelled', filled_qty: '2', outside: false }, { ...o, id: 'c', symbol: 'MERI', side: 'buy', status: 'filled', filled_qty: '1', outside: true }];
  await open();
  const orders = (q: string): string[] => { type(q); return (found()['Orders'] ?? []).map(r => r.replace(/ · \d+ \w+(?: \d{4})?/, '')); };
  expect(orders('buy novaline')).toEqual(['Buy NOVA | Filled | /orders/a']);
  expect(orders('sell')).toEqual(['Sell MERI | Rest cancelled | /orders/b']);
  expect(orders('meri filled')).toHaveLength(1);
  expect(orders('meri filled')[0]).toBe('Buy MERI | Filled · Outside Pentad | /portfolio/MERI');
});

test('eight of a group stand there, and it says of how many; older orders are named', async () => {
  index.names = Array.from({ length: 11 }, (_, k) => ({ ...index.names[0]!, symbol: `N${String.fromCharCode(65 + k)}`, held: false }));
  index.more_orders = true; index.decisions = []; index.orders = index.orders.slice(0, 1).map(o => ({ ...o, symbol: 'KITE' }));
  await open();
  type('n');
  expect([found()['Stocks and coins']!.length, within(screen.getByRole('heading', { name: 'Stocks and coins' }).parentElement!).getByText('8 of 11') !== null]).toEqual([8, true]);
  expect(screen.queryByText(/newest 500/)).toBeNull(); // no order fits
  type('order');
  expect(screen.getByText('Newest 500 orders only')).toBeTruthy();
});

test('what is typed is never sent, and stays on the phone only once something was opened', async () => {
  await open();
  vi.mocked(fetch).mockClear();
  for (const q of ['s', 'secret', 'nova']) type(q);
  await new Promise(done => { setTimeout(done, 400); });
  expect(vi.mocked(fetch).mock.calls).toEqual([]);
  expect(JSON.stringify(window.history.state)).not.toMatch(/nova/i); // a browser writes its history to the phone
  expect([localStorage.getItem(KEY), screen.getByRole<HTMLInputElement>('searchbox').maxLength, window.location.search]).toEqual([null, 40, '']);
  fireEvent.click(document.querySelector('main .dayrow a')!);
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['nova']);
});

test('the last five searches, each once, can be taken again and cleared; at sign-out they go', async () => {
  localStorage.setItem(KEY, JSON.stringify(['a', 'b', 'NOVA', 'c', 'd']));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'NOVA' }));
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('NOVA');
  fireEvent.click(document.querySelector('main .dayrow a')!);
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['NOVA', 'a', 'b', 'c', 'd']);
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect([localStorage.getItem(KEY), screen.queryByText('Searched last')]).toEqual([null, null]);
  localStorage.setItem(KEY, '["x"]');
  status = 401; await open();
  await screen.findByText('You are signed out.');
  expect(localStorage.getItem(KEY)).toBeNull();
});

test.each(['no json', '{"a":1}', '[1,null]'])('what was kept and makes no sense is left out: %s', async text => {
  localStorage.setItem(KEY, text);
  await open();
  expect(screen.queryByText('Searched last')).toBeNull();
});

test('Discover leads to it, below what is drawn there', async () => {
  vi.mocked(fetch).mockImplementation(async url => ((url as string).startsWith('/api/discover') ? new Response(JSON.stringify(demo.demoDiscover('paper', 'today'))) : new Response('{}', { status: 404 })));
  window.history.replaceState(null, '', '/discover'); render(<App />);
  const link = await screen.findByRole('link', { name: 'Search everything' });
  expect([link.getAttribute('href'), link.nextElementSibling]).toEqual(['/search', null]);
});
