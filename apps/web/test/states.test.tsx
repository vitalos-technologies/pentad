// What every screen must do in every state (APP-005, APP-006, APP-007, APP-012, TST-006).
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { App } from '../src/app.tsx';
import { ROUTES, routeFor } from '../src/routes.ts';
import { SCREENS } from './screens.ts';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const open = (path: string): void => { window.history.replaceState(null, '', path); render(<App />); };
const text = (): string => document.body.textContent;
const save = (key: string, body: unknown): void => localStorage.setItem(`pentad:saved:${key}`, JSON.stringify({ at: '2026-07-01T20:42:00Z', data: body }));

describe.each(SCREENS)('$id', ({ id, path, api, answer: body, figure, states }) => {
  const serve = (change: object = {}): void => { vi.mocked(fetch).mockImplementation(async url => { expect(url).toBe(api); return answer({ ...body, ...change }); }); };

  test('sample data says so once, and real data never does', async () => {
    serve();
    open(path);
    await screen.findAllByText(figure);
    expect(screen.getAllByText('Sample data')).toHaveLength(1);
  });
  test('real data has no "Sample data" on it', async () => {
    serve({ sample: false });
    open(path);
    await screen.findAllByText(figure);
    expect(screen.queryByText('Sample data')).toBeNull();
  });
  test('the header says the mode the answer has, and live mode has no paper wording', async () => {
    serve({ mode: 'live' });
    open(path);
    await screen.findAllByText(figure);
    expect(screen.getByRole('link', { name: 'Live' }).getAttribute('href')).toBe('/agents');
    expect(text()).not.toMatch(/paper/i);
  });
  test('its tab is lit, and every link goes to a screen that exists', async () => {
    serve();
    open(path);
    await screen.findAllByText(figure);
    expect(document.querySelector('nav [aria-current=page]')?.textContent.toLowerCase()).toBe(ROUTES.find(r => r.id === id)!.tab);
    const links = [...document.querySelectorAll('a')].map(a => new URL(a.href).pathname);
    expect(links.filter(l => !routeFor(l))).toEqual([]);
    expect(screen.getByRole('link', { name: 'Paper mode' }).getAttribute('href')).toBe('/agents');
  });
  test('loading: blocks, no figures, and no guess at the mode', () => {
    vi.mocked(fetch).mockReturnValue(new Promise(() => {}));
    open(path);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText(figure)).toBeNull();
    expect(text()).not.toMatch(/paper|live mode/i);
  });
  test('error: says so, never invents a figure, and trying again works', async () => {
    vi.mocked(fetch).mockImplementation(async () => answer({ error: { code: 'x', message: 'x' } }, 503));
    open(path);
    await screen.findByText('Could not load. Try again.');
    expect(screen.getByText('Mode unknown')).toBeTruthy();
    expect(screen.queryByText(figure)).toBeNull();
    expect(localStorage.getItem(`pentad:saved:${api}`)).toBeNull();
    serve();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findAllByText(figure);
  });
  test('offline: the saved figures, with the UK date and time they were saved', async () => {
    save(api, body);
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    open(path);
    await screen.findByText(/^Offline\. Saved 1 Jul( 2026)?, 21:42\.$/);
    expect(screen.getAllByText(figure).length).toBeGreaterThan(0);
  });
  test('offline with nothing saved is an error, not an empty screen', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    open(path);
    await screen.findByText('Could not load. Try again.');
  });
  test.each([401, 403, 'redirect'] as const)('signed out (%s): asks to sign in, and no screen\'s figures stay on the phone', async how => {
    save(api, body);
    save('/api/another', body);
    vi.mocked(fetch).mockImplementation(async () => (how === 'redirect' ? ({ type: 'opaqueredirect', status: 0, ok: false } as Response) : answer({}, how)));
    open(path);
    await screen.findByText('You are signed out.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByText(figure)).toBeNull();
    expect(Object.keys(localStorage).filter(k => k.startsWith('pentad:saved:'))).toEqual([]);
  });
  test.each(Object.entries(states))('state "%s" draws without an error', async (_, body) => {
    vi.mocked(fetch).mockImplementation(async () => answer(body));
    open(path);
    await screen.findByText('Sample data');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

test('saved today says "today"', async () => {
  const { api, answer: body } = SCREENS[0]!;
  localStorage.setItem(`pentad:saved:${api}`, JSON.stringify({ at: new Date().toISOString(), data: body }));
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  open('/');
  await screen.findByText(/^Offline\. Saved today, \d\d:\d\d\.$/);
});

test('while a screen loads, the header keeps the mode of the last answer', async () => {
  localStorage.setItem('pentad:mode', 'live');
  vi.mocked(fetch).mockReturnValue(new Promise(() => {}));
  open('/');
  expect(screen.getByText('Live')).toBeTruthy();
});
