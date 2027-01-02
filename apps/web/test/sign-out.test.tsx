// The way out at the end of the menu (APP-023): it leaves nothing on the phone, says only what is true, and changes nothing at the Worker.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { waitFor } from '../src/components/cleared.tsx';
import { skip } from '../src/skip.ts';
import { loadedAgain, put } from '../src/storage.ts';
import { openMore } from './open-more.ts';

let signedIn: boolean, connected: boolean, asked: string[];
const refuse = (): Response => new Response('{}', { status: 401 });
const open = async (path = '/'): Promise<void> => { cleanup(); window.history.replaceState(null, '', path); render(<App />); await screen.findByText(path === '/' ? '$102,420' : '$102,420.00'); };
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const keys = (): string[] => Object.keys(localStorage).sort();
const menu = (): HTMLElement => { fireEvent.click(button('Menu')); return screen.getByRole('dialog'); };
const ask = (): HTMLElement => { fireEvent.click(within(menu()).getByRole('button', { name: 'Sign out' })); return screen.getByRole('alertdialog'); };
const leave = (): void => { fireEvent.click(within(ask()).getByRole('button', { name: 'Sign out' })); };
const settled = (): Promise<unknown> => new Promise(done => { setTimeout(done); });
beforeEach(() => {
  signedIn = true; connected = true; asked = [];
  vi.mocked(fetch).mockImplementation(async url => {
    asked.push(url as string);
    if (!connected) throw new TypeError('offline');
    if (url === '/cdn-cgi/access/logout') { signedIn = false; return new Response(''); }
    if (!signedIn) return refuse();
    const answers: Record<string, unknown> = { '/api/today': demo.demoToday('paper'), '/api/menu': demo.demoMenu('paper'), '/api/now': {} };
    return typeof url === 'string' && url in answers ? new Response(JSON.stringify(answers[url])) : new Response('{}', { status: 404 });
  });
});
afterEach(() => { loadedAgain(); waitFor(null); });

test('it is the last row of the menu, after every screen, and on Menu too; the search finds it by everyday words', async () => {
  await open();
  const drawer = menu(), all = [...drawer.querySelectorAll('a, button')];
  expect(all.at(-1)!.textContent.trim()).toBe('Sign out');
  for (const typed of ['sign out', 'log', 'leave']) {
    fireEvent.change(within(drawer).getByRole('searchbox'), { target: { value: typed } });
    expect(within(drawer).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(within(drawer).queryByRole('status')).toBeNull(); // "Nothing in the menu by that name."
  }
  fireEvent.change(within(drawer).getByRole('searchbox'), { target: { value: 'cash' } });
  expect(within(drawer).queryByRole('button', { name: 'Sign out' })).toBeNull();
  await open('/menu');
  expect([...document.querySelectorAll('main a, main button')].at(-1)!.textContent.trim()).toBe('Sign out');
});

test('one tap only asks, and says how far it reaches and what goes on without it; "Stay signed in" changes nothing', async () => {
  localStorage.setItem('pentad:some-later-screen', 'x');
  await open();
  const before = keys(), question = ask();
  for (const words of [/everything else behind the same Cloudflare sign-in/, /Pentad goes on, and so do your stop-losses/]) expect(question.textContent).toMatch(words);
  fireEvent.click(within(question).getByRole('button', { name: 'Stay signed in' }));
  expect([keys(), screen.queryByRole('alertdialog'), asked.includes('/cdn-cgi/access/logout')]).toEqual([before, null, false]);
  expect(screen.getByRole('dialog')).toBeTruthy(); // the menu, as it was
});

test('signing out: the phone first, then Cloudflare, and "signed out" only once the Worker refuses; it asks the Worker for nothing else', async () => {
  for (const [k, v] of Object.entries({ 'pentad:hide-amounts': '0', 'pentad:push-stored': 'https://push.example/x', 'pentad:some-later-screen': 'x', 'not-ours': 'x' })) localStorage.setItem(k, v);
  await open();
  expect(keys()).toEqual(expect.arrayContaining(['pentad:mode', 'pentad:saved:/api/today']));
  const question = ask();
  await settled();
  asked = [];
  fireEvent.click(within(question).getByRole('button', { name: 'Sign out' }));
  expect(keys()).toEqual(['not-ours', 'pentad:hide-amounts']); // before any answer
  expect(document.body.textContent).not.toMatch(/\$|NOVA/);
  await screen.findByText('You are signed out.');
  expect(asked).toEqual(['/cdn-cgi/access/logout', '/api/now']);
});

test.each(['granted', 'default', 'denied', null] as const)('notifications, with the phone\u2019s permission "%s": the question and the page after it speak of them only where they can come', async permission => {
  if (permission) vi.stubGlobal('Notification', { permission }); else vi.stubGlobal('Notification', undefined);
  if (!permission) delete (window as { Notification?: unknown }).Notification;
  await open();
  const question = ask(), can = permission === 'granted';
  expect(/If notifications are on here, they still come\./.test(question.textContent)).toBe(can);
  fireEvent.click(within(question).getByRole('button', { name: 'Sign out' }));
  await screen.findByText('You are signed out.');
  openMore();
  // "Proposal alerts" off would leave the safety messages: only removing the phone ends them.
  expect([screen.queryByText('If notifications are on here, they still come.') !== null, screen.queryByText('To stop them, sign in, open Notifications and remove this phone at the end of that page.') !== null]).toEqual([can, can]);
  vi.unstubAllGlobals();
});

test('Cloudflare leads to its sign-in instead of refusing: that is signed out too', async () => {
  const usual = vi.mocked(fetch).getMockImplementation()!;
  // As a browser gives a redirect that it was told not to follow. No code can make such an answer itself.
  vi.mocked(fetch).mockImplementation(async (url, init) => (signedIn || url === '/cdn-cgi/access/logout' ? usual(url, init) : { type: 'opaqueredirect', status: 0, ok: false } as Response));
  await open();
  leave();
  await screen.findByText('You are signed out.');
});

test('the sign-in ends only once a skip that was sent first has its answer', async () => {
  let answer: ((r: Response) => void) | null = null;
  const usual = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => { if (url !== '/api/proposals/p1/skip') return usual(url, init); asked.push(url); return new Promise(done => { answer = done; }); });
  await open();
  skip('p1', 'NOVA');
  leave();
  await vi.waitFor(() => expect(answer).not.toBeNull());
  await settled();
  expect(asked).not.toContain('/cdn-cgi/access/logout');
  answer!(new Response('{}'));
  await screen.findByText('You are signed out.');
});

test('a skip that still waits for its Undo is sent first, while there is a sign-in', async () => {
  await open();
  skip('p1', 'NOVA');
  leave();
  await screen.findByText('You are signed out.');
  const at = (path: string): number => asked.indexOf(path);
  expect(at('/api/proposals/p1/skip')).toBeGreaterThan(-1);
  expect(at('/api/proposals/p1/skip')).toBeLessThan(at('/cdn-cgi/access/logout'));
});

test('without a connection the phone is cleared and it says that the sign-in still stands; done again with one, it ends', async () => {
  localStorage.setItem('pentad:some-later-screen', 'x');
  await open();
  connected = false;
  leave();
  await screen.findByText('You are still signed in until you do this with a connection.');
  expect([screen.getByRole('status').textContent, screen.queryByText('You are signed out.'), keys()]).toEqual(['This phone is cleared.', null, []]);
  connected = true;
  fireEvent.click(button('Sign out again'));
  await screen.findByText('You are signed out.');
});

test('Cloudflare did not end it: the Worker still answers, so it is not called signed out', async () => {
  const usual = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (url === '/cdn-cgi/access/logout' ? new Response('') : usual(url, init)));
  await open();
  leave();
  await screen.findByText('You are still signed in until you do this with a connection.');
});

test('nothing writes afterwards: an answer on its way, a tap, a page put away', async () => {
  let late: ((r: Response) => void) | null = null;
  await open();
  const usual = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (url === '/api/today' ? new Promise(done => { late = done; }) : usual(url, init)));
  document.dispatchEvent(new Event('visibilitychange')); // the screen is read again
  await vi.waitFor(() => expect(late).not.toBeNull());
  leave();
  await screen.findByText('You are signed out.');
  late!(new Response(JSON.stringify(demo.demoToday('paper'))));
  document.dispatchEvent(new Event('visibilitychange'));
  document.body.click();
  put('pentad:saved:x', 'x');
  await settled();
  expect(keys()).toEqual([]);
});

test('another tab hears of it, shows nothing any more and keeps nothing', async () => {
  await open();
  // As the browser tells it: the other tab has emptied the storage that both share.
  localStorage.clear();
  window.dispatchEvent(new StorageEvent('storage', { key: 'pentad:cleared', newValue: '2026-12-28T21:42:00Z' }));
  await screen.findByText('This phone is cleared.');
  expect([screen.queryByText('$102,420'), screen.queryByText(/still signed in/)]).toEqual([null, null]);
  document.dispatchEvent(new Event('visibilitychange'));
  document.body.click();
  await settled();
  expect(keys()).toEqual([]);
});

test('only one file writes what the phone keeps', () => {
  const code = import.meta.glob<string>('../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
  expect(Object.entries(code).filter(([, text]) => /(?:local|session)Storage\.setItem|indexedDB|document\.cookie/.test(text)).map(([f]) => f)).toEqual(['../src/storage.ts']);
});
