import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { Today } from '@pentad/shared/schemas';
import { demoToday } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { ROUTES, routeFor } from '../src/routes.ts';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const show = (change: Partial<Today> = {}): void => {
  vi.mocked(fetch).mockImplementation(async () => answer({ ...demoToday('paper'), ...change }));
  render(<App />);
};
const texts = (): string => document.querySelector('main')!.textContent;

test('Today shows the mockup, word for word', async () => {
  show();
  await screen.findByText('$102,420');
  for (const t of ['Sample data', '+2.42% since start', '5 of 5 researched', 'Today, 21:42', '1 proposal to review', 'Buy NOVA · 4% of portfolio', 'Novaline Systems', 'Orbit · Crypto', '$412.60', '+1.8%', '\u22120.6%', '\u22122.9%', 'S\u2212']) expect(screen.getAllByText(t).length, t).toBeGreaterThan(0);
  expect(texts()).toContain('Buy & hold\u00a0 +1.10%');
  expect(screen.getAllByText('Hold')).toHaveLength(3);
  expect(screen.getByRole('img', { name: /Value over time: \+2\.42% since start/ })).toBeTruthy();
});

test('every tap on Today goes where the mockup goes, and a held name opens its position', async () => {
  show();
  await screen.findByText('$102,420');
  const to = (name: string | RegExp): string | null => screen.getAllByRole('link', { name })[0]!.getAttribute('href');
  expect(Object.fromEntries([['menu', to('Open menu')], ['pill', to('Paper mode')], ['bell', to('Notifications')], ['value', to('$102,420')], ['chart', to('Scorecard')], ['run', to(/researched/)], ['card', to(/to review/)], ['edit', to('Edit watchlist')], ['NOVA', to(/^NOVA/)], ['MERI', to(/MERI/)]]))
    .toEqual({ menu: '/menu', pill: '/agents', bell: '/notifications', value: '/portfolio', chart: '/scorecard', run: '/runs/latest', card: '/proposals', edit: '/watchlist', NOVA: '/asset/NOVA', MERI: '/portfolio/MERI' });
});

test('real data never says "Sample data"', async () => {
  show({ sample: false });
  await screen.findByText('$102,420');
  expect(screen.queryByText('Sample data')).toBeNull();
});

test('loading: the blocks are drawn before the data arrives', () => {
  vi.mocked(fetch).mockReturnValue(new Promise(() => {}));
  render(<App />);
  expect(screen.getByLabelText('Loading').children).toHaveLength(6);
});

test('empty: no run, no pins, nothing to review', async () => {
  show({ run: null, watchlist: [], proposals: { waiting: 0, first: null }, equity: { pentad_cents: [], benchmark_cents: [] } });
  await screen.findByText('The first run is tonight at 21:15 UK.');
  expect(screen.getByText('Pin up to five names from Discover.')).toBeTruthy();
  expect(screen.queryByText(/to review/)).toBeNull();
});

test('error: says so, and trying again works', async () => {
  vi.mocked(fetch).mockImplementationOnce(async () => answer({ error: { code: 'x', message: 'x' } }, 500));
  render(<App />);
  await screen.findByText('Could not load. Try again.');
  vi.mocked(fetch).mockImplementation(async () => answer(demoToday('paper')));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('$102,420');
});

test('offline: the last answer with the UK time it was saved', async () => {
  localStorage.setItem('pentad:saved:/api/today', JSON.stringify({ at: '2026-07-01T20:42:00Z', data: demoToday('paper') }));
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  render(<App />);
  await screen.findByText('Offline. Saved at 21:42.');
  expect(screen.getByText('$102,420')).toBeTruthy();
});

test('offline with nothing saved is an error, not an empty portfolio', async () => {
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  render(<App />);
  await screen.findByText('Could not load. Try again.');
});

test('an answer is kept for offline use only when it was a good one', async () => {
  vi.mocked(fetch).mockImplementation(async () => answer({ error: {} }, 503));
  render(<App />);
  await screen.findByText('Could not load. Try again.');
  expect(localStorage.getItem('pentad:saved:/api/today')).toBeNull();
});

test.each([401, 403])('signed out (%i): asks to sign in, and shows no saved amounts', async status => {
  localStorage.setItem('pentad:saved:/api/today', JSON.stringify({ at: '2026-07-01T20:42:00Z', data: demoToday('paper') }));
  vi.mocked(fetch).mockImplementation(async () => answer({}, status));
  render(<App />);
  await screen.findByRole('button', { name: 'Sign in' });
  expect(screen.queryByText('$102,420')).toBeNull();
  expect(localStorage.getItem('pentad:saved:/api/today')).toBeNull();
});

test('signed out: the redirect to the sign-in page is recognised', async () => {
  vi.mocked(fetch).mockResolvedValue({ type: 'opaqueredirect', status: 0, ok: false } as Response);
  render(<App />);
  await screen.findByText('You are signed out.');
});

test.each([
  ['scheduled', 'Next run today, 21:15 UK'], ['running', 'Researching: 64 of 150'], ['degraded', '64 of 150 researched'], ['failed', 'Last run failed'],
] as const)('run state %s', async (status, text) => {
  show({ run: { status, done: 64, total: 150, finished_at: null } });
  await screen.findByText(text);
});

test('several proposals are counted', async () => {
  show({ proposals: { waiting: 3, first: { side: 'sell', symbol: 'KITE', weight_bps: null } } });
  await screen.findByText('3 proposals to review');
  expect(screen.getByText('Sell KITE')).toBeTruthy();
});

test('the eye hides money, keeps percentages, and this phone remembers', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Hide amounts' }));
  expect(screen.queryByText('$102,420')).toBeNull();
  expect(screen.getByText('••••')).toBeTruthy();
  expect(screen.getByText('+2.42% since start')).toBeTruthy();
  expect(localStorage.getItem('pentad:hide-amounts')).toBe('1');
});

test('a tap changes the screen in place, and Back returns', async () => {
  show();
  fireEvent.click(await screen.findByRole('link', { name: 'Proposals' }));
  expect(screen.getByRole('heading', { name: 'Proposals' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Proposals' }).getAttribute('aria-current')).toBe('page');
  window.history.back();
  await waitFor(() => expect(window.location.pathname).toBe('/'));
  await screen.findByText('$102,420');
});

test('every screen has one address, and a wrong one says so', () => {
  for (const r of ROUTES) expect(routeFor(r.path.replace(/:\w+/g, 'NOVA'))?.id).toBe(r.id);
  expect(routeFor('/nothing')).toBeUndefined();
  window.history.replaceState(null, '', '/nothing');
  render(<App />);
  expect(screen.getByText('There is no screen at this address.')).toBeTruthy();
});
