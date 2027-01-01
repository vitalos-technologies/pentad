// Trade ledger (APP-230): what a row says of a fill, a part, a fee and a trade made elsewhere; what is typed stays on the phone, and the export is of the list that shows.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { demoNames } from '@pentad/shared/demo';
import type { Trades } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { LATER } from './screens.ts';

const its = LATER.find(s => s.id === '30-trades')!, many = its.states['every-kind'] as Trades, asked: string[] = [];
const open = async (address = '/trades'): Promise<void> => {
  asked.length = 0;
  vi.mocked(fetch).mockImplementation(async input => { const url = input as string; if (!url.startsWith('/api/trades')) return new Response('{}', { status: 404 }); asked.push(url); return new Response(JSON.stringify({ ...many, next: null })); });
  window.history.replaceState(null, '', address);
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('.dayrow')).not.toBeNull(); });
};
const rows = (): (string | null)[][] => [...document.querySelectorAll('.dayrow')].map(e => [...['.act-text', '.sub', '.row-num'].map(c => e.querySelector(c)!.textContent.replaceAll('\u00a0', ' ')), e.querySelector('a')?.getAttribute('href') ?? null]);

test('a fill, its other part, a fee of the day, one taken in the coin, and a trade made in Alpaca\'s own app', async () => {
  await open();
  expect(rows()).toEqual([
    ['Sell KITE', '60 shares at $25.10 · Part 2 of 2 · 15:00 UK', '$1,506.00', '/orders/demo-kite'],
    ['Sell KITE', '40 shares at $25.10 · Part 1 of 2 · 14:58 UK', '$1,004.00', '/orders/demo-kite'],
    ['Fee', 'For the whole day', '$0.12', null],
    ['Fee: ORBT/USD', '0.25 units · For the whole day', '—', null],
    ['Buy KITE', '100 shares at $25.10 · Outside Pentad · 16:02 UK', '—', null],
  ]);
});
test('only a picked name is asked for, never what is typed, and the export is of the same list', async () => {
  await open();
  const list = vi.mocked(fetch).getMockImplementation()!, every: string[] = [];
  vi.mocked(fetch).mockImplementation(async (url, init) => { every.push(url as string); return url === '/api/names' ? new Response(JSON.stringify(demoNames('paper'))) : list(url, init); });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'merid' } });
  fireEvent.click(await screen.findByRole('button', { name: /^MERI,/ }));
  await vi.waitFor(() => expect(asked).toEqual(['/api/trades?filter=all', '/api/trades?filter=all&name=MERI']));
  await vi.waitFor(() => expect(screen.getByRole('link', { name: /Export this list/ }).getAttribute('href')).toBe('/api/trades/export.csv?filter=all&name=MERI'));
  expect(every.join(' ')).not.toContain('merid');
});
test('from Position it opens with that name', async () => {
  await open('/trades?name=BTC%2FUSD');
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('BTC/USD');
  fireEvent.click(screen.getByRole('button', { name: 'Fees' }));
  await vi.waitFor(() => expect(asked.at(-1)).toBe('/api/trades?filter=fees&name=BTC%2FUSD'));
});
test('amounts that are hidden are hidden here, and what a share cost is not', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  await open();
  expect(rows()[0]!.slice(1, 3)).toEqual(['60 shares at $25.10 · Part 2 of 2 · 15:00 UK', '••••']);
});
