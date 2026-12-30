// APP-017: a price that is not of now says from when it is, and no new answer makes an old one look new.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

const times = (): string[] => [...document.querySelectorAll('.at')].map(e => e.textContent);

test.each([
  [{ priced_on: '2026-12-28', priced_at: '2026-12-28T20:59:00.000Z' }, '28 Dec, 20:59'],
  [{ priced_on: '2026-12-28', priced_at: null }, '28 Dec close'],
  [{ priced_on: '2025-12-31', priced_at: null }, '31 Dec 2025 close'],
  [{ priced_on: '2026-12-29', priced_at: '2026-12-29T18:20:00.000Z' }, '18:20 UK'],
  [{ priced_on: '2026-12-28', priced_at: null, change_bps: null }, '28 Dec close'],
] as const)('Today: with a price of %o its list says "%s" once, in its heading', async (over, words) => {
  open('/', '/api/today', today(over));
  expect((await screen.findByText(words)).closest('.h2row')!.textContent).toContain('Watchlist');
  expect(times()).toEqual([words]);
});

test.each([
  ['of the last quarter of an hour', { priced_on: '2026-12-29', priced_at: '2026-12-29T18:43:10.000Z' }],
  ["that is today's close", { priced_on: '2026-12-29', priced_at: null }],
] as const)('Today: a price %s needs no word', async (_, over) => {
  open('/', '/api/today', today(over));
  await screen.findByText('$412.60');
  expect(times()).toEqual([]);
});

test('Today: a price of another time than the rest says its own, and an old one never passes for a new one', async () => {
  const t = demo.demoToday('paper'), at = (k: number, priced_on: string, priced_at: string | null): object => ({ ...t.watchlist[k]!, priced_on, priced_at });
  const show = async (...watchlist: object[]): Promise<Record<string, string>> => {
    open('/', '/api/today', { ...t, as_of: AS_OF, watchlist });
    await screen.findByText('$412.60');
    const own = Object.fromEntries([...document.querySelectorAll('.wl')].flatMap(r => { const w = r.querySelector('.at'); return w ? [[r.querySelector('.tk')!.textContent, w.textContent]] : []; }));
    cleanup();
    return own;
  };
  expect(await show(at(0, '2026-12-28', null), at(1, '2026-12-28', null), at(2, '2026-12-23', null))).toEqual({ [t.watchlist[2]!.symbol]: '23 Dec close' });
  // Two of now, a minute apart, are one group; the one of yesterday stands out.
  expect(await show(at(0, '2026-12-29', '2026-12-29T18:44:00.000Z'), at(1, '2026-12-29', '2026-12-29T18:43:00.000Z'), at(2, '2026-12-28', null))).toEqual({ [t.watchlist[2]!.symbol]: '28 Dec close' });
  // With most of them old it is the other way round: the heading says the old day, and the one of now its time.
  expect(await show(at(0, '2026-12-28', null), at(1, '2026-12-28', null), at(2, '2026-12-29', '2026-12-29T18:44:00.000Z'))).toEqual({ [t.watchlist[2]!.symbol]: '18:44 UK' });
});

test('Today: a name without a price has no time either', async () => {
  open('/', '/api/today', today({ price: null, change_bps: null, priced_on: null, priced_at: null }));
  expect((await screen.findByText('No price')).parentElement!.textContent).toBe('No price');
});

test('Discover: a name whose close is of another day than the rest shows it', async () => {
  const d = demo.demoDiscover('paper', 'today');
  open('/discover', '/api/discover', { ...d, names: d.names.map(n => (n.symbol === 'KITE' ? { ...n, priced_on: '2026-12-23' } : n)) });
  expect((await screen.findByText('23 Dec close')).closest('a')!.textContent).toContain('KITE');
  expect(times()).toEqual(['23 Dec close']); // the sample's day is 28 Dec: today's close needs no word
});

test('Price alert: the price that the target is measured from says from when it is, unless it is of now', async () => {
  const a = demo.demoAlerts('paper', 'NOVA')!, show = async (priced_on: string, priced_at: string | null): Promise<string> => {
    open('/asset/NOVA/alert', '/api/alerts', { ...a, as_of: AS_OF, form: { ...a.form!, priced_on, priced_at } });
    const words = (await screen.findByText('$412.60')).parentElement!.textContent;
    cleanup();
    return words;
  };
  expect([await show('2026-12-28', null), await show('2026-12-29', '2026-12-29T16:43:10.000Z'), await show('2026-12-29', '2026-12-29T18:43:10.000Z'), await show('2026-12-29', null)]).toEqual(['$412.6028 Dec close', '$412.6016:43 UK', '$412.60', '$412.60']);
});

test('Portfolio and Position: Alpaca gives no time for its price, so behind the "i" stands when it was read; stored figures say so without a tap', async () => {
  for (const [path, api, body] of [['/portfolio', '/api/portfolio', demo.demoPortfolio('paper')], ['/portfolio/MERI', '/api/positions/MERI', demo.demoPosition('paper', 'MERI', 'All')!]] as const) {
    open(path, api, body);
    fireEvent.click(await screen.findByRole('button', { name: 'About: these figures' }));
    screen.getByText('Read at 21:42 UK. Alpaca gives no time for its own prices.');
    cleanup();
    open(path, api, { ...body, valued_at: '2026-12-27T20:00:00Z' });
    await screen.findByText('Figures of 27 Dec, 20:00 UK');
    expect(screen.queryByRole('button', { name: 'About: these figures' })).toBeNull();
    cleanup();
  }
});

test('an answer that the version before saved has no day for its prices: the figures stand without one', async () => {
  const d = demo.demoDiscover('paper', 'today'), a = demo.demoAlerts('paper', 'NOVA')!;
  const without = (o: object): object => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('priced_')));
  for (const [path, api, body] of [['/discover', '/api/discover', { ...d, names: d.names.map(without) }], ['/asset/NOVA/alert', '/api/alerts', { ...a, form: without(a.form!) }]] as const) {
    open(path, api, body);
    await screen.findByText('$412.60');
    expect(document.querySelector('.at'), path).toBeNull();
    cleanup();
  }
});
