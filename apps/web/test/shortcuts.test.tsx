// Screen 23 and what it puts at the top of the menu (APP-223).
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';

const KEY = 'pentad:shortcuts';
const open = (path = '/shortcuts'): void => { cleanup(); window.history.replaceState(null, '', path); render(<App />); };
const tap = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })); };
const pinned = (): string[] => { const h = screen.getByRole('heading', { name: 'Pinned' }).closest('.h2row')!.nextElementSibling!; return h.tagName === 'UL' ? [...h.querySelectorAll('b')].map(b => b.textContent) : [h.textContent]; };
const kept = (): unknown => JSON.parse(localStorage.getItem(KEY)!);
const inMenu = async (): Promise<string[]> => {
  open('/');
  fireEvent.click(await screen.findByRole('button', { name: 'Menu' }));
  const first = (await screen.findByRole('dialog', { name: 'Menu' })).querySelector('nav section')!;
  return [...first.querySelectorAll('h3, b')].map(e => e.textContent);
};
beforeEach(() => { vi.mocked(fetch).mockImplementation(async url => (url === '/api/today' ? new Response(JSON.stringify(demo.demoToday('paper'))) : new Response('{}', { status: 500 }))); });
afterEach(() => { vi.restoreAllMocks(); });

test('pinned, moved and taken off: at once, kept on the phone, and first in the menu in that order', async () => {
  open();
  await screen.findByText('Nothing pinned yet.');
  for (const name of ['Order history', 'Calendar', 'Portfolio']) tap(`Pin ${name}`);
  expect(pinned()).toEqual(['Order history', 'Calendar', 'Portfolio']);
  expect(screen.queryByRole('button', { name: 'Pin Calendar' })).toBeNull();
  tap('Portfolio up'); tap('Order history down');
  expect(pinned()).toEqual(['Portfolio', 'Order history', 'Calendar']);
  tap('Unpin Calendar');
  expect([screen.getByText('2 of 5') !== null, kept()]).toEqual([true, ['portfolio', 'orders']]);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Portfolio up' }).disabled).toBe(true);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Order history down' }).disabled).toBe(true);
  expect(await inMenu()).toEqual(['Shortcuts', 'Portfolio', 'Order history']);
  open();
  expect(pinned()).toEqual(['Portfolio', 'Order history']);
});

test('a sixth asks which one goes, and takes its place; "Cancel" changes nothing', async () => {
  localStorage.setItem(KEY, JSON.stringify(['orders', 'news', 'risk', 'discover', 'calendar']));
  open();
  await screen.findByText('5 of 5');
  tap('Pin Portfolio');
  const asks = 'All 5 places are taken. Choose the one Portfolio replaces.';
  expect([screen.getByText(asks) !== null, pinned().length]).toEqual([true, 5]);
  tap('Cancel');
  expect([screen.queryByText(asks), kept()]).toEqual([null, ['orders', 'news', 'risk', 'discover', 'calendar']]);
  tap('Pin Portfolio');
  tap('Swap Risk controls for Portfolio');
  expect(pinned()).toEqual(['Order history', 'Market news', 'Portfolio', 'Discover', 'Calendar']);
  expect(screen.getByRole('button', { name: 'Pin Risk controls' })).toBeTruthy();
});

test('without a pinned one the menu is as it was', async () => {
  expect((await inMenu())[0]).toBe('Portfolio');
});

test.each(['no json', '{"a":1}', '["zebra",7,null,"orders","orders"]', '["a","orders","news","risk","discover","calendar","portfolio","run"]'])('what is kept and makes no sense breaks nothing: %s', async text => {
  localStorage.setItem(KEY, text);
  open();
  const list = (await screen.findByRole('heading', { name: 'Pinned' })) && pinned();
  expect(list).toEqual(text.includes('"news"') ? ['Order history', 'Market news', 'Risk controls', 'Discover', 'Calendar'] : text.includes('orders') ? ['Order history'] : ['Nothing pinned yet.']);
});

test('what the phone forgets, as at sign-out, is forgotten: no memory of the app brings it back', async () => {
  open();
  tap('Pin Calendar');
  localStorage.clear();
  open();
  await screen.findByText('Nothing pinned yet.');
});

test('the names on Today are something else: pinning a screen asks the Worker nothing', async () => {
  open();
  vi.mocked(fetch).mockClear();
  tap('Pin Calendar'); tap('Unpin Calendar');
  expect(vi.mocked(fetch).mock.calls).toEqual([]);
});

test('a phone that refuses storage keeps them until the app is closed', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('refused'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('refused'); });
  open();
  tap('Pin Market news');
  expect(pinned()).toEqual(['Market news']);
  expect(within(screen.getByRole('main')).getByText('1 of 5')).toBeTruthy();
  // Storage works again: from the next change on the phone keeps them, and the app's own memory is over.
  vi.restoreAllMocks();
  tap('Unpin Market news');
  expect(kept()).toEqual([]);
});
