// The menu over a screen (APP-016), and the mark on the bell (APP-005).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Menu } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { LATER, search } from '../src/components/places.tsx';
import { stepBack } from '../src/router.tsx';
import { ROUTES } from '../src/routes.ts';
import spec from '../../../docs/10-product-spec.md?raw';

const open = async (menu: Partial<Menu> | null = {}): Promise<HTMLElement> => {
  vi.mocked(fetch).mockImplementation(async url => (url === '/api/today' ? new Response(JSON.stringify(demo.demoToday('paper'))) : url === '/api/menu' && menu ? new Response(JSON.stringify({ ...demo.demoMenu('paper'), ...menu })) : new Response('{}', { status: 500 })));
  render(<App />);
  await screen.findByText('$102,420');
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
  return screen.findByRole('dialog', { name: 'Menu' });
};
const type = (text: string): void => { fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } }); };
const rows = (): string[] => [...document.querySelectorAll('dialog .mrow b')].map(e => e.textContent);

/** The whole menu in its order. A later screen (ADR-026) is in it from the day it is in the app. */
const DRAWN = ['Portfolio', 'Discover', 'Watchlist', 'Market news', 'Calendar', 'Notifications', 'Price alerts', 'Order history', 'Daily run', 'Risk controls', 'Go to \u201cStop all trading\u201d', 'Open as a page', 'Sign out'];
const MENU = [
  'Portfolio', 'Cash ledger', 'Allocation', 'Profit and loss', 'Portfolio history', 'Performance breakdown',
  'Discover', 'Watchlist', 'Market news', 'Calendar', 'Market movers', 'Saved watchlists', 'Earnings calendar',
  'Notifications', 'Price alerts', 'Order history', 'Daily run', 'Activity', 'Trade ledger', 'Closed positions',
  'Research centre', 'Decision journal', 'Research schedule', 'AI usage and costs',
  'Risk controls', 'Go to \u201cStop all trading\u201d', 'Risk dashboard', 'Position protection', 'Reconciliation', 'Broker and account', 'Security', 'System health', 'Audit trail',
  'Settings', 'Search', 'Manage shortcuts', 'Notification preferences', 'Display and privacy', 'Get started', 'Learn', 'Help and glossary', 'Open as a page', 'Sign out',
].filter(name => DRAWN.includes(name) || ROUTES.some(r => r.name === name));

test('every later screen of docs/10 has its place in the menu, by its name and its address, but those that are always about one thing and what Settings leads to; "Price alerts" is the way to the Alert centre', () => {
  const later = [...spec.matchAll(/^\| (\d\d) \| ([^|]+) \| `(\/[^`]*)`/gm)].filter(([, n]) => Number(n) > 20).map(([, , name, path]) => [name, path]);
  expect(later).toHaveLength(38);
  const sorted = (all: unknown[][]): string[] => all.map(a => a.join(' ')).sort();
  expect(sorted(Object.values(LATER).flat().map(p => [p.label, p.to]))).toEqual(sorted(later.filter(([, path]) => !path!.includes(':') && path !== '/alerts' && path !== '/settings/limits')));
  expect(search('alert centre').map(p => [p.label, p.to])).toEqual([['Price alerts', '/alerts']]);
});

test.each([['cash', 'Portfolio'], ['history', 'Order history'], ['stop', 'Go to \u201cStop all trading\u201d'], ['stop', 'Risk controls'], ['security', 'Risk controls'], ['research', 'Daily run'], ['ORDER hist', 'Order history'], ['  scorecard ', 'Scorecard']])('the search finds "%s" as %s', (typed, label) => {
  expect(search(typed).map(p => p.label)).toContain(label);
});
test('every word has to fit, and signs find nothing by accident', () => {
  expect(search('order cash')).toEqual([]);
  expect(search('.*')).toEqual([]);
});

test('its rows, what is unread and how the run stands; the search takes their place and gives it back', async () => {
  await open({ unread: 3, run_status: 'failed' });
  await screen.findByText('Failed');
  expect(document.querySelector('dialog .badge')!.textContent).toBe('3');
  const all = rows();
  expect(all).toEqual(MENU);
  type('cash');
  expect(rows()).toEqual(MENU.filter(name => ['Portfolio', 'Cash ledger', 'Allocation'].includes(name)));
  type('zebra');
  expect([rows(), screen.getByText('Nothing in the menu by that name.').getAttribute('role')]).toEqual([[], 'status']);
  type('');
  expect(rows()).toEqual(all);
});

test('without an answer every row still leads somewhere, and nothing is made up at its right', async () => {
  await open(null);
  expect(rows()).toEqual(MENU);
  expect(document.querySelector('dialog :is(.badge, .mright)')).toBeNull();
  expect(screen.getByRole('link', { name: 'Price alerts' }).getAttribute('href')).toBe('/alerts');
});

test('a mark on the bell while something is unread, said in words too', async () => {
  const now = await import('../src/now.ts');
  const spy = vi.spyOn(now, 'useTimer');
  try {
    spy.mockReturnValue({ works: true, since: null, now: { unread: 2 } as never });
    await open();
    expect(document.querySelector('.bell')!.getAttribute('aria-label')).toBe('Notifications, 2 unread');
    expect(document.querySelector('.bell i')).toBeTruthy();
    cleanup();
    window.history.replaceState(null, '', '/'); // the menu was open
    spy.mockReturnValue({ works: true, since: null, now: { unread: 0 } as never });
    await open();
    expect([document.querySelector('.bell')!.getAttribute('aria-label'), document.querySelector('.bell i')]).toEqual(['Notifications', null]);
  } finally { spy.mockRestore(); }
});

test('a step back that leads nowhere does not hold up the next one', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined); // nothing to go back to: no popstate comes
  try {
    stepBack(); stepBack();
    expect(back).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    stepBack();
    expect(back).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(500);
  } finally { back.mockRestore(); }
});
