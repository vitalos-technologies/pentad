// Screen 45 (APP-245): what it says of the passkeys and the code, and a sign-out that leaves nothing on the phone.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Security } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { waitFor } from '../src/components/cleared.tsx';
import { pin } from '../src/shortcuts.ts';
import { loadedAgain } from '../src/storage.ts';

let data: Security, signedIn: boolean, asked: string[];
const refuse = (): Response => new Response('{}', { status: 401 });
const open = (path = '/security'): void => { cleanup(); window.history.replaceState(null, '', path); render(<App />); };
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const keys = (): string[] => Object.keys(localStorage).sort();
const leave = async (): Promise<void> => { fireEvent.click(await screen.findByRole('button', { name: 'Sign out' })); fireEvent.click(screen.getAllByRole('button', { name: 'Sign out' }).at(-1)!); };
beforeEach(() => {
  data = demo.demoSecurity('paper'); signedIn = true; asked = [];
  vi.mocked(fetch).mockImplementation(async url => {
    asked.push(url as string);
    if (url === '/cdn-cgi/access/logout') { signedIn = false; return new Response(''); }
    if (!signedIn) return refuse();
    return url === '/api/security' ? new Response(JSON.stringify(data)) : url === '/api/today' ? new Response(JSON.stringify(demo.demoToday('paper'))) : url === '/api/now' ? new Response('{}') : new Response('{}', { status: 404 });
  });
});
afterEach(() => { loadedAgain(); waitFor(null); });

test('each passkey with its day and its last use, in words from a list; the code with its day', async () => {
  const at = '2026-12-28T20:00:00Z';
  data.passkeys = (['order', 'resume', 'figures', 'passkey', 'code', 'other'] as const).map(x => ({ name: x, created_at: '2026-12-10T18:20:00Z', last_used: { at, for: x } }));
  open();
  await screen.findByText('Last used today, 20:00 UK, for an order');
  for (const words of ['resuming trading', "taking over Alpaca's figures", 'a new passkey', 'a new recovery code', 'something else']) expect(screen.getByText(`Last used today, 20:00 UK, for ${words}`)).toBeTruthy();
  expect(screen.getAllByText('Added 10 Dec')).toHaveLength(6);
  expect(screen.getByText('One works, since 10 Dec')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Passkeys in Agents' }).getAttribute('href')).toBe('/agents#passkeys');
});

test('a code that was never typed back does not look like a good one, and a name is text', async () => {
  data.passkeys = [{ name: '<b>Phone</b>', created_at: '2026-12-10T18:20:00Z', last_used: null }]; data.code_since = null; data.code_waits = true;
  open();
  await screen.findByText('<b>Phone</b>');
  expect(screen.getByText('Not used yet')).toBeTruthy();
  expect(screen.getByText('None works')).toBeTruthy();
  expect(screen.getByText('One was never typed back')).toBeTruthy();
  data.code_since = '2026-12-10T18:20:00Z';
  open();
  await screen.findByText('A newer one was never typed back');
});

const fill = (): void => {
  for (const [k, v] of Object.entries({ 'pentad:hide-amounts': '1', 'pentad:searches': '["nova"]', 'pentad:push-stored': 'https://push.example/x', 'pentad:some-later-screen': 'x', 'not-ours': 'x' })) localStorage.setItem(k, v);
  pin([]);
};

test('signing out: the phone first, then Cloudflare, and "signed out" only once the Worker refuses', async () => {
  fill(); open();
  await screen.findByText('Phone');
  expect(keys()).toEqual(expect.arrayContaining(['pentad:mode', 'pentad:saved:/api/security', 'pentad:shortcuts', 'pentad:visit']));
  asked = [];
  await leave();
  expect(keys()).toEqual(['not-ours', 'pentad:hide-amounts']); // before any answer
  await screen.findByText('You are signed out.');
  expect(asked).toEqual(['/cdn-cgi/access/logout', '/api/now']);
  expect(document.body.textContent).not.toMatch(/Phone\b(?! )|\$/);
});

test('the question stays when the screen\'s answer comes under it', async () => {
  let late: ((r: Response) => void) | null = null;
  const usual = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (url === '/api/security' ? new Promise(done => { late = done; }) : usual(url, init)));
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
  late!(new Response(JSON.stringify(data)));
  await screen.findByText('Phone');
  expect(screen.getByText('Sign out?')).toBeTruthy();
});

test('"Stay signed in" changes nothing', async () => {
  fill(); open();
  await screen.findByText('Phone');
  const before = keys();
  fireEvent.click(button('Sign out'));
  fireEvent.click(button('Stay signed in'));
  expect([keys(), screen.getByText('Phone') !== null, asked.includes('/cdn-cgi/access/logout')]).toEqual([before, true, false]);
});
