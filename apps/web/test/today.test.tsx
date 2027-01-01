import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { Today } from '@pentad/shared/schemas';
import { demoProposals, demoToday } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { ROUTES, assetPath, partOf, positionPath, proposalPath, routeFor } from '../src/routes.ts';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const show = (change: Partial<Today> = {}): void => {
  vi.mocked(fetch).mockImplementation(async url => answer(url === '/api/today' ? { ...demoToday('paper'), ...change } : demoProposals('paper')));
  render(<App />);
};
const texts = (): string => document.querySelector('main')!.textContent;

test('what the letters mean: behind one "i" beside Watchlist, and in whole words for a screen reader', async () => {
  show();
  await screen.findByText('$102,420');
  expect(screen.getByRole('link', { name: /^NOVA.*Fundamentals positive\.\s*Sentiment positive\.\s*Technicals positive\./ })).toBeTruthy();
  expect(screen.queryByRole('link', { name: /F\+/ })).toBeNull();
  const i = screen.getByRole('button', { name: 'About: the letters F, S and T' });
  expect(screen.queryByText(/no verdict/)).toBeNull();
  fireEvent.click(i);
  expect(i.parentElement!.textContent).toContain('F Fundamentals, S Sentiment, T Technicals+ positive, = neutral, \u2212 negative, \u00b7 no verdict');
});

test('Today shows the mockup, word for word', async () => {
  show();
  await screen.findByText('$102,420');
  for (const t of ['Sample data', '+2.42% since start', '5 of 5 researched', 'Today, 21:42', '1 proposal to review', 'Buy NOVA · 4% of portfolio', 'Novaline Systems', 'Orbit · Crypto', '$412.60', '+1.8%', '\u22120.6%', '\u22122.9%', 'S\u2212']) expect(screen.getAllByText(t).length, t).toBeGreaterThan(0);
  expect(texts()).toContain('Buy & hold\u00a0 +1.10%');
  // A pinned name: its three signals, price, day change and call (APP-101).
  for (const w of ['F+', 'S+', 'T+', '$412.60', '+1.8%', 'Buy']) expect(screen.getByRole('link', { name: /^NOVA/ }).textContent).toContain(w);
  expect(screen.getAllByText('Hold')).toHaveLength(3);
  expect(screen.getByRole('img', { name: /Value over time: \+2\.42% since start/ })).toBeTruthy();
});

test('a loss since the start is in the colour of a loss, and a gain as the mockup has it; the line and its key stay lime', async () => {
  const look = async (bps: number, text: string): Promise<[string, string]> => { cleanup(); show({ portfolio: { ...demoToday('paper').portfolio, since_start_bps: bps } }); const b = await screen.findByText(text); return [b.className, b.parentElement!.className]; };
  expect(await look(-512, '\u22125.12% since start')).toEqual(['c-coral', 'lg c-lime']);
  expect(await look(242, '+2.42% since start')).toEqual(['', 'lg c-lime']);
  expect(await look(0, '0.00% since start')).toEqual(['', 'lg c-lime']);
});

test('every tap on Today goes where the mockup goes, and a held name opens its position', async () => {
  show();
  await screen.findByText('$102,420');
  const to = (name: string | RegExp): string | null => screen.getAllByRole('link', { name })[0]!.getAttribute('href');
  expect(Object.fromEntries([['wordmark', to('Pentad: Today')], ['pill', to('Paper mode')], ['bell', to('Notifications')], ['value', to('$102,420')], ['chart', to('Scorecard')], ['run', to(/researched/)], ['card', to(/to review/)], ['edit', to('Edit watchlist')], ['NOVA', to(/^NOVA/)], ['MERI', to(/MERI/)]]))
    .toEqual({ wordmark: '/', pill: '/agents', bell: '/notifications', value: '/portfolio', chart: '/scorecard', run: '/runs/latest', card: '/proposals', edit: '/watchlist', NOVA: '/asset/NOVA', MERI: '/portfolio/MERI' });
});

test('empty: no run, no pins, nothing to review', async () => {
  show({ run: null, watchlist: [], proposals: { waiting: 0, first: null }, equity: { pentad_cents: [], benchmark_cents: [] } });
  await screen.findByText('The first run is tomorrow at 21:15 UK.');
  expect(screen.getByText('Pin up to five names from Discover.')).toBeTruthy();
  expect(screen.queryByText(/to review/)).toBeNull();
});

test.each([
  ['scheduled', 'Next run today, 21:15 UK'], ['running', 'Researching: 64 of 150'], ['degraded', '64 of 150 researched'], ['failed', 'Last run failed'],
] as const)('run state %s', async (status, text) => {
  show({ run: { status, done: 64, total: 150, finished_at: null, practice: false } });
  await screen.findByText(text);
});

test('a practice evening is said in one line under the run, and only then', async () => {
  const run = { status: 'complete', done: 150, total: 150, finished_at: null } as const, line = 'Practice evening: nothing to approve';
  show({ run: { ...run, practice: true } });
  expect((await screen.findByText(line)).parentElement!.previousElementSibling!.textContent).toContain('150 of 150 researched');
  document.body.innerHTML = '';
  show({ run: { ...run, practice: false } });
  await screen.findByText('150 of 150 researched');
  expect(screen.queryByText(line)).toBeNull();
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

test('what is not known is said, never shown as zero', async () => {
  show({ portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null }, equity: { pentad_cents: [], benchmark_cents: [] }, watchlist: demoToday('paper').watchlist.slice(0, 1).map(w => ({ ...w, price: null, change_bps: null, call: null })) });
  await screen.findByText('No value yet');
  expect(screen.getByText('No price')).toBeTruthy();
  expect(texts()).not.toMatch(/\$|%(?! of portfolio)|since start|Buy & hold/);
});

test('a value is known before its return is', async () => {
  show({ portfolio: { value_cents: 10_000_000, since_start_bps: null, benchmark_bps: null }, equity: { pentad_cents: [], benchmark_cents: [] } });
  await screen.findByText('$100,000');
  expect(screen.getByText('Return not known yet')).toBeTruthy();
});

test('a coin\'s name and the id of a proposal about one go into every address and come out whole, in the older forms too', () => {
  const id = 'daily-a-2026-12-28:BTC/USD:proposal';
  for (const [path, name, screen_] of [
    [assetPath('BTC/USD'), 'BTC/USD', '09-asset'], [assetPath('BTC/USD', '/chart'), 'BTC/USD', '10-advanced-chart'], [assetPath('BTC/USD', '/alert'), 'BTC/USD', '11-price-alert'], [positionPath('BTC/USD'), 'BTC/USD', '04-position'],
    [proposalPath(id, 'risk'), id, '16-risk-review'], [proposalPath(id, 'review'), id, '17-review-order'], [assetPath('BRK.B', '/chart'), 'BRK.B', '10-advanced-chart'],
    ['/asset/BTC%2FUSD', 'BTC/USD', '09-asset'], ['/asset/BTC/USD', 'BTC/USD', '09-asset'], ['/asset/BTC/USD/chart', 'BTC/USD', '10-advanced-chart'], ['/portfolio/BTC/USD', 'BTC/USD', '04-position'],
    ['/proposals/daily-a-2026-12-28:BTC/USD:proposal/risk', id, '16-risk-review'], ['/asset/NOVA/chart', 'NOVA', '10-advanced-chart'],
  ] as const) expect([path, routeFor(path)?.id, partOf(path)]).toEqual([path, screen_, name]);
  for (const path of [assetPath('BTC/USD'), proposalPath(id, 'risk')]) expect(path).not.toMatch(/%2F/i); // the file server writes that out as a slash
  expect(partOf('/asset/%E0%A4%A')).toBeNull();
  expect(routeFor('/asset/NOVA/nothing')).toBeUndefined();
});
