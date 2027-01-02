// Screens 02, 03 and 04 (APP-103, APP-104, APP-105).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { ChartRange, Portfolio, Position } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const show = (path: string, body: object): void => {
  vi.mocked(fetch).mockImplementation(async () => answer(body));
  window.history.replaceState(null, '', path);
  render(<App />);
};
const to = (name: string | RegExp): string | null => screen.getAllByRole('link', { name })[0]!.getAttribute('href');
const row = (label: string): string | null | undefined => screen.getByText(label).parentElement!.querySelector('dd')?.textContent;

test('Menu: every tap goes where the mockup goes', async () => {
  show('/menu', demo.demoMenu('paper'));
  await screen.findByText('$102,420.00');
  expect(['Paper portfolio', 'Discover', 'Watchlist', 'Market news', 'Calendar', 'Notifications', 'Price alerts', 'Order history', 'Daily run', 'Risk controls'].map(n => to(new RegExp(n))))
    .toEqual(['/portfolio', '/discover', '/watchlist', '/news', '/calendar', '/notifications', '/alerts', '/orders', '/runs/latest', '/agents']);
  expect(to('Today')).toBe('/');
  expect(to(/Notifications/)).toBe('/notifications');
  for (const t of ['2', 'Complete', 'Live locked']) expect(screen.getByText(t)).toBeTruthy();
});

test.each([['scheduled', 'Scheduled'], ['running', 'Running'], ['degraded', 'Incomplete'], ['failed', 'Failed'], [null, 'Scheduled']] as const)('Menu: run state %s reads "%s"', async (run_status, words) => {
  show('/menu', { ...demo.demoMenu('paper'), run_status });
  await screen.findByText(words);
});

test('Menu: no badge at zero, no "Live locked" once it is not', async () => {
  show('/menu', { ...demo.demoMenu('paper'), unread: 0, live_locked: false });
  await screen.findByText('$102,420.00');
  expect(document.querySelector('.badge')).toBeNull();
  expect(screen.queryByText('Live locked')).toBeNull();
});

test('Menu: its links still work when the answer did not come', async () => {
  vi.mocked(fetch).mockImplementation(async () => answer({}, 500));
  window.history.replaceState(null, '', '/menu');
  render(<App />);
  await screen.findByText('Could not load. Try again.');
  expect(to('Order history')).toBe('/orders');
  for (const t of ['Complete', 'Scheduled', 'Live locked']) expect(screen.queryByText(t)).toBeNull();
});

test('Portfolio: a holding opens its position, and the mix is told in words too', async () => {
  show('/portfolio', demo.demoPortfolio('paper'));
  await screen.findByText('$17,977.80');
  expect(['MERI', 'ORBT', 'HELX'].map(s => to(new RegExp(`^${s}`)))).toEqual(['/portfolio/MERI', '/portfolio/ORBT', '/portfolio/HELX']);
  for (const w of ['$7,840.80', '+5.96%']) expect(screen.getByRole('link', { name: /^MERI.*Meridian/ }).textContent).toContain(w);
  for (const w of ['$102,420.00', '+2.42% since start', '$84,442.20']) screen.getByText(w);
  expect(to('Order history')).toBe('/orders');
  expect(screen.getByRole('img', { name: 'Investment mix: MERI 44%, ORBT 32%, HELX 24%' })).toBeTruthy();
  expect(screen.getByText('\u22122.07%').className).toContain('neg');
});

test('Portfolio: nothing held, and a loss since the start', async () => {
  show('/portfolio', { ...demo.demoPortfolio('paper'), since_start_bps: -150, invested_cents: 0, mix: [], holdings: [] } satisfies Portfolio);
  await screen.findByText('All cash');
  expect(screen.getByText('Nothing held yet.')).toBeTruthy();
  expect(screen.getByText('\u22121.50% since start').className).toContain('neg');
});

test('Portfolio: before Alpaca is connected nothing is shown as zero or as "nothing held"', async () => {
  show('/portfolio', { ...demo.demoPortfolio('paper'), valued_at: null, value_cents: null, since_start_bps: null, invested_cents: null, cash_cents: null, mix: [], holdings: [] } satisfies Portfolio);
  await screen.findByText('No value yet');
  openMore();
  screen.getByText('What you have in all shows here once Alpaca is connected and has answered.');
  expect(document.body.textContent).not.toMatch(/\$|Nothing held|All cash|Return/);
  expect(to('Order history')).toBe('/orders');
});

test('Portfolio: figures that are not known are said to be, and stored ones carry their time', async () => {
  const p = demo.demoPortfolio('paper'), [first, ...rest] = p.holdings;
  show('/portfolio', { ...p, valued_at: '2026-12-28T21:00:00Z', value_cents: null, since_start_bps: null, invested_cents: null, mix: [], holdings: [...rest, { ...first!, value_cents: null, return_bps: null }] } satisfies Portfolio);
  await screen.findByText(/^Figures of today, 21:00 UK$/);
  for (const words of ['Return not known yet', 'A holding has no price.', 'No price', 'Not known', '$84,442.20']) expect(screen.getByText(words)).toBeTruthy();
});

test('Portfolio: beyond six holdings the rest are Other', async () => {
  show('/portfolio', { ...demo.demoPortfolio('paper'), mix: ['A', 'B', 'C', 'D', 'E', 'F', null].map((symbol, k) => ({ symbol, pct: k ? 10 : 40 })) } satisfies Portfolio);
  await screen.findByText('Other');
});

test('the eye on Today hides what is owned on these screens too, and leaves percentages and market prices', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  show('/portfolio/MERI', demo.demoPosition('paper', 'MERI', 'All')!);
  await screen.findByText('$196.02');
  expect(document.body.textContent).not.toMatch(/7,840|440\.80/);
  expect(screen.getByText(/\+5\.96%/)).toBeTruthy();
});

test('Position: details, actions and the manager\'s view', async () => {
  show('/portfolio/MERI', demo.demoPosition('paper', 'MERI', 'All')!);
  await screen.findByText('$7,840.80');
  expect(['Average cost', 'Last price', 'Portfolio weight', 'Stop-loss'].map(row)).toEqual(['$185.00', '$196.02', '7.66%', '$170.20']);
  expect([to('Set alert'), to('History'), to(/Manager view/), to('Portfolio')]).toEqual(['/asset/MERI/alert', '/orders?q=MERI', '/research/demo/MERI', '/portfolio']);
  expect([to(/^Meridian Cloud/), to('Advanced chart')]).toEqual(['/asset/MERI', '/asset/MERI/chart']);
  expect(screen.getByText('MERI · 40 shares')).toBeTruthy();
});

test('Position: while the evening of the manager\'s words has no report, they lead to the whole run', async () => {
  const p = demo.demoPosition('paper', 'MERI', 'All')!;
  show('/portfolio/MERI', { ...p, manager: { ...p.manager!, run_id: null } } satisfies Position);
  await screen.findByText('$7,840.80');
  expect(to(/Manager view/)).toBe('/runs/latest');
});

test('Position: a stop that is not resting is said in coral, not left out', async () => {
  show('/portfolio/MERI', { ...demo.demoPosition('paper', 'MERI', 'All')!, stop_loss: null });
  expect((await screen.findByText('Not working')).className).toBe('c-coral');
});

test('Position: without its cost there is no return and no line, and the rest stays', async () => {
  const p = demo.demoPosition('paper', 'MERI', 'All')!;
  show('/portfolio/MERI', { ...p, return_cents: null, return_bps: null, avg_cost: null, last_price: null, weight_bps: null, series: { range: 'All', days: [], prices: [] } } satisfies Position);
  await screen.findByText('Return not known');
  expect(['Average cost', 'Last price', 'Portfolio weight', 'Stop-loss'].map(row)).toEqual(['Not known', 'Not known', 'Not known', '$170.20']);
  expect(screen.getByText('No line: cost not known.')).toBeTruthy();
});

test('Position: a range asks for its own line; if that fails only the chart says so', async () => {
  const asked: string[] = [];
  let down = true;
  vi.mocked(fetch).mockImplementation(async url => {
    asked.push(url as string);
    const range = new URL(url as string, 'http://x').searchParams.get('range') as ChartRange;
    return range === '1M' && down ? answer({}, 500) : answer(demo.demoPosition('paper', 'MERI', range));
  });
  window.history.replaceState(null, '', '/portfolio/MERI');
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '1M' }));
  await screen.findByText('Could not load. Try again.');
  expect(screen.getByText('$7,840.80')).toBeTruthy();
  down = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('img', { name: /^Meridian Cloud, 1M/ });
  expect(screen.getByRole('button', { name: '1M' }).getAttribute('aria-pressed')).toBe('true');
  expect(asked.filter(a => a !== '/api/passkeys').every(a => a.startsWith('/api/positions/MERI?range='))).toBe(true);
});

test('Position: a name that is not held says so, with nothing to try again', async () => {
  vi.mocked(fetch).mockImplementation(async () => answer({ error: {} }, 404));
  window.history.replaceState(null, '', '/portfolio/NOVA');
  render(<App />);
  await screen.findByText('You do not hold this stock or coin.');
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('a real name gets its first letter in a colour that never changes (APP-013)', async () => {
  const draw = async (): Promise<string | null | undefined> => {
    show('/portfolio', { ...demo.demoPortfolio('paper'), holdings: [{ symbol: 'QQZ', sub: 'A real name', logo: null, value_cents: 1, return_bps: 0 }] } satisfies Portfolio);
    await screen.findByText('QQZ');
    const el = document.querySelector('.row .logo')!;
    expect(el.textContent).toBe('Q');
    return el.getAttribute('style');
  };
  const first = await draw();
  document.body.innerHTML = '';
  expect(first).toContain('var(--');
  expect(await draw()).toBe(first);
});

test('how the last day went, with its day; the one holding that changed the most is named on Portfolio and not on Today', async () => {
  const last_day = { from: '2026-12-24', to: null, change_cents: -31_050, change_bps: -30, largest: { symbol: 'MERI', change_cents: -28_000 } };
  const line = (): string[] => [...document.querySelectorAll('.lastday, .lastmost')].map(e => e.textContent);
  show('/portfolio', { ...demo.demoPortfolio('paper'), last_day });
  await screen.findByText('since 24 Dec');
  expect(line()).toEqual(['\u2212$310.50 (\u22120.30%)since 24 Dec', 'Largest change: MERI \u2212$280.00']);
  cleanup();
  const today = demo.demoToday('paper');
  show('/', { ...today, portfolio: { ...today.portfolio, last_day: { ...last_day, to: '2026-12-28' } } });
  await screen.findByText('on 28 Dec');
  expect(line()).toEqual(['\u2212$310.50 (\u22120.30%)on 28 Dec']);
});

test('a last day that is not known says so of the change, and not of the value above it', async () => {
  const last_day = { from: '2026-12-24', to: null, change_cents: null, change_bps: null, largest: null };
  show('/portfolio', { ...demo.demoPortfolio('paper'), last_day });
  await screen.findByText('Change since 24 Dec not known');
  screen.getByText('$102,420.00');
});
