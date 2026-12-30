// APP-017: every price says from when it is, and no new answer makes an old one look new.
import { cleanup, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';

const AS_OF = '2026-12-29T18:45:00.000Z';
const open = (path: string, api: string, body: object): void => {
  vi.mocked(fetch).mockImplementation(async url => new Response(JSON.stringify((url as string).split('?')[0] === api ? body : {}), { status: (url as string).split('?')[0] === api ? 200 : 404 }));
  window.history.replaceState(null, '', path);
  render(<App />);
};
const today = (over: object, more: object = {}): object => { const t = demo.demoToday('paper'); return { ...t, as_of: AS_OF, watchlist: [{ ...t.watchlist[0]!, ...over }], ...more }; };
const HELD = 'No newer price can be asked for today.';

test.each([
  [{ priced_on: '2026-12-29', priced_at: '2026-12-29T18:43:10.000Z' }, '18:43 UK'],
  [{ priced_on: '2026-12-28', priced_at: '2026-12-28T20:59:00.000Z' }, '28 Dec, 20:59'],
  [{ priced_on: '2026-12-28', priced_at: null }, '28 Dec close'],
  [{ priced_on: '2025-12-31', priced_at: null }, '31 Dec 2025 close'],
  [{ priced_on: '2026-12-28', priced_at: null, change_bps: null }, '28 Dec close'],
] as const)('Today: a price of %o reads "%s"', async (over, words) => {
  open('/', '/api/today', today(over));
  expect((await screen.findByText(words)).closest('a')!.textContent).toContain('$412.60');
});

test('Today: a name without a price has no time either', async () => {
  open('/', '/api/today', today({ price: null, change_bps: null, priced_on: null, priced_at: null }));
  expect((await screen.findByText('No price')).parentElement!.textContent).toBe('No price');
});

test('Discover: each name shows the day of its own close', async () => {
  const d = demo.demoDiscover('paper', 'today');
  open('/discover', '/api/discover', { ...d, names: d.names.map(n => (n.symbol === 'KITE' ? { ...n, priced_on: '2026-12-23' } : n)) });
  expect((await screen.findByText('23 Dec close')).closest('a')!.textContent).toContain('KITE');
  expect(screen.getAllByText('28 Dec close')).toHaveLength(d.movers.length - 1);
});

test('Price alert: the price that the target is measured from says from when it is', async () => {
  const a = demo.demoAlerts('paper', 'NOVA')!;
  open('/asset/NOVA/alert', '/api/alerts', { ...a, as_of: AS_OF, form: { ...a.form!, priced_on: '2026-12-29', priced_at: '2026-12-29T18:43:10.000Z' } });
  expect((await screen.findByText('18:43 UK')).parentElement!.textContent).toBe('$412.6018:43 UK');
});

test('Portfolio and Position: Alpaca gives no time for its price, so they say when it was read; stored figures say so instead', async () => {
  for (const [path, api, body] of [['/portfolio', '/api/portfolio', demo.demoPortfolio('paper')], ['/portfolio/MERI', '/api/positions/MERI', demo.demoPosition('paper', 'MERI', 'All')!]] as const) {
    open(path, api, body);
    await screen.findByText('Read at 21:42 UK');
    cleanup();
    open(path, api, { ...body, valued_at: '2026-12-27T20:00:00Z' });
    await screen.findByText(/^The last figures stored: /);
    expect(screen.queryByText(/^Read at/)).toBeNull();
    cleanup();
  }
});

test('when no newer price may be asked for today, every screen with one says so, and else none does', async () => {
  for (const [path, api, body] of [['/', '/api/today', demo.demoToday('paper')], ['/asset/NOVA', '/api/assets/NOVA', demo.demoAsset('paper', 'NOVA')!],
    ['/asset/NOVA/chart', '/api/assets/NOVA/bars', demo.demoBars('paper', 'NOVA', '1M')!], ['/asset/NOVA/alert', '/api/alerts', demo.demoAlerts('paper', 'NOVA')!]] as const) {
    open(path, api, { ...body, prices_held: true });
    await screen.findByText(HELD);
    cleanup();
    open(path, api, body);
    await screen.findAllByText(/\$412\.60/);
    expect(screen.queryByText(HELD), path).toBeNull();
    cleanup();
  }
});
