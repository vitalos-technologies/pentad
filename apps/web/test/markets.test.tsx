// Screens 05, 06, 09, 10 and 11 (APP-106, 107, 110, 111, 112).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Alerts, Asset, Bar, Bars, ChartRange, Discover, Period, Watchlist } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';
import { weekly } from '../src/components/candles.tsx';
import { keepPins } from '../src/pins.ts';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
let sent: { path: string; method: string; body: unknown }[] = [];
const open = (path: string, reads: Record<string, object> = {}, changed: () => Response = () => answer({ error: { code: 'x', message: 'unexpected' } }, 500)): void => {
  sent = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = new URL(input as string, 'http://x');
    if (init?.method) { sent.push({ path: url.pathname, method: init.method, body: JSON.parse(init.body as string) }); return changed(); }
    const [, , kind, symbol, more] = url.pathname.split('/');
    const body = reads[url.pathname] ?? (kind === 'discover' ? demo.demoDiscover('paper', url.searchParams.get('period') as Period)
      : kind === 'watchlist' ? demo.demoWatchlist('paper', url.searchParams.get('add') ?? undefined)
      : kind === 'alerts' ? demo.demoAlerts('paper', url.searchParams.get('symbol')!)
      : kind === 'assets' ? (more === 'ticket' ? demo.demoTicket('paper', symbol!) : more ? demo.demoBars('paper', symbol!, url.searchParams.get('range') as ChartRange) : demo.demoAsset('paper', symbol!))
      : kind === 'today' ? demo.demoToday('paper') : null);
    return answer(body, body ? 200 : 404);
  });
  window.history.replaceState(null, '', path);
  render(<App />);
};
const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name });
const tap = (name: string | RegExp): void => { fireEvent.click(button(name)); };
const href = (name: string | RegExp): string | null => screen.getAllByRole('link', { name })[0]!.getAttribute('href');
const at = (): string => window.location.pathname + window.location.search;
const rows = (): string[] => [...document.querySelectorAll('.list .tk')].map(e => e.textContent);

test('Asset detail: every tap goes where the mockup goes', async () => {
  open('/asset/NOVA');
  await screen.findByText('Positive · 7/10');
  expect([on('NOVA in your watchlist'), href('Advanced chart'), href(/Fundamentals/), href(/Technicals/), href(/Buy NOVA/), href('Today')]).toEqual(['true', '/asset/NOVA/chart', '/news', '/asset/NOVA/chart', '/proposals', '/']);
  expect(screen.getByText('3 of 3 agree')).toBeTruthy();
  expect(screen.queryByText('Paper mode')).toBeNull(); // as in the mockup, on the sample only
});

test('Asset detail: a name not pinned can be added, no proposal shows no card, and a verdict that is missing says why', async () => {
  open('/asset/LUMA');
  await screen.findByText('$84.20');
  expect(on('LUMA in your watchlist')).toBe('false');
  expect(screen.queryByText(/of portfolio/)).toBeNull();
  expect([screen.getAllByText('No research in the sample.').length, screen.queryByText('No verdict')]).toEqual([1, null]); // the same reason three times is said once
  expect(screen.queryByText(/agree/)).toBeNull();
  cleanup();
  const a = demo.demoAsset('paper', 'NOVA')!;
  open('/asset/NOVA', { '/api/assets/NOVA': { ...a, research: { ...a.research, fundamentals: { ...a.research.fundamentals, unchanged_since: '2026-12-27T21:19:00Z' } } } satisfies Asset });
  await screen.findByText(/Unchanged since 27 Dec\.$/);
});

test('Asset detail: what is held says from when its figures are when the broker did not answer, and the chart says behind its "i" which line is which', async () => {
  const a = demo.demoAsset('paper', 'MERI')!;
  open('/asset/MERI');
  await screen.findByText('You own');
  expect(screen.queryByText(/^Figures of/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'About: the chart' }));
  screen.getByText(/^The bright line is the price\. The dashed line is the average price of the last 200 days\./);
  cleanup();
  open('/asset/MERI', { '/api/assets/MERI': { ...a, holding: { ...a.holding!, at: '2026-12-27T17:55:00Z' } } satisfies Asset });
  await screen.findByText('Figures of 27 Dec, 17:55 UK');
});

test('Asset detail: a name that only rose too fast says that it waits, where its proposal would stand', async () => {
  const a = demo.demoAsset('paper', 'NOVA')!, waiting = 'Rose too fast: waiting';
  open('/asset/NOVA', { '/api/assets/NOVA': { ...a, proposal: null, waiting } satisfies Asset });
  await screen.findByText(waiting);
  cleanup();
  for (const other of [{ ...a, waiting }, { ...a, proposal: null, waiting: null }] satisfies Asset[]) { // with a proposal it was bought after all
    open('/asset/NOVA', { '/api/assets/NOVA': other });
    await screen.findByText('$412.60');
    expect(screen.queryByText(waiting)).toBeNull();
    cleanup();
  }
});

test('a last close says which day it is of, a name without prices says so, and an agent\'s text is only text', async () => {
  const a = demo.demoAsset('paper', 'NOVA')!, b = demo.demoBars('paper', 'NOVA', '3M')!;
  const real = { ...a, sample: false, priced_on: '2026-12-26', research: { ...a.research, sentiment: { ...a.research.sentiment, text: '<b>Buy now</b> at http://x.example' } } } satisfies Asset;
  open('/asset/NOVA', { '/api/assets/NOVA': real });
  await screen.findByText('+1.8% on 26 Dec');
  expect(screen.queryByText(/today/)).toBeNull();
  const said = screen.getByText('<b>Buy now</b> at http://x.example'); // AGT-043: no tag and no link of it. The row it stands in is our own link, whatever the text says
  expect([said.children.length, said.closest('a')!.getAttribute('href'), said.querySelector('a')]).toEqual([0, '/intelligence/NOVA', null]);
  cleanup();
  const none = { price: null, change_bps: null, priced_on: null };
  open('/asset/NOVA', { '/api/assets/NOVA': { ...real, ...none, series: { days: [], prices: [], average: [] } } satisfies Asset });
  await screen.findByText('No price yet');
  expect(document.body.textContent).not.toMatch(/\$0|0\.0%|null/);
  cleanup();
  open('/asset/NOVA/chart', { '/api/assets/NOVA/bars': { ...b, ...none, bars: [], average: [], trend: null } satisfies Bars });
  await screen.findByText('No prices yet.');
  expect(screen.getByText('Not enough history')).toBeTruthy();
  cleanup();
  open('/asset/NOVA/chart', { '/api/assets/NOVA/bars': { ...b, change_bps: null, trend: { result: 'mixed', above_bps: 120, rising_weeks: 2 } } satisfies Bars });
  await screen.findByText('Mixed'); // neither a pass nor a fail
});

test('a name Pentad does not cover says so', async () => {
  open('/asset/ZZZ');
  await screen.findByText('Pentad does not cover this stock or coin.');
});

test('Advanced chart: ranges, candles or a line, each indicator, and a line drawn by hand', async () => {
  open('/asset/NOVA/chart');
  await screen.findByRole('img', { name: 'Novaline Systems, 3M: last price $412.60, 200-day average $368.39.' });
  expect([href('Set price alert'), href(/Novaline Systems/), href('NOVA')]).toEqual(['/asset/NOVA/alert', '/asset/NOVA', '/asset/NOVA']);
  const svg = (): Element => document.querySelector('.candles')!;
  const marks = (): [candles: number, volume: number, average: number] => [svg().querySelectorAll('rect[rx="0.6"]').length, svg().querySelectorAll('rect[opacity]').length, svg().querySelectorAll('path[stroke="var(--purple)"]').length];
  expect(marks()).toEqual([44, 44, 1]);
  tap('Indicators');
  fireEvent.click(screen.getByRole('checkbox', { name: '200-day average' }));
  expect(marks()).toEqual([44, 44, 0]);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Volume' }));
  tap('Show a line');
  expect(marks()).toEqual([0, 0, 0]);
  tap('Show candles');
  fireEvent.change(screen.getByRole('combobox', { name: 'Each candle' }), { target: { value: '1W' } });
  expect(marks()[0]).toBeGreaterThan(5);
  expect(marks()[0]).toBeLessThan(12);
  tap('1M');
  await screen.findByRole('img', { name: /, 1M:/ });
  tap('Draw a line');
  svg().getBoundingClientRect = () => ({ top: 0, height: 213 }) as DOMRect;
  fireEvent.pointerDown(svg(), { clientY: 100 });
  expect(svg().querySelectorAll('line[stroke="var(--amber)"]')).toHaveLength(1);
  tap('Draw a line');
  expect(svg().querySelectorAll('line[stroke="var(--amber)"]')).toHaveLength(0);
  tap('Full screen');
  expect(document.querySelector('.full .paper')?.textContent).toBe('Paper mode'); // it covers the header, so it says the mode itself
  expect(window.history.state).toMatchObject({ full: true });
  tap('Close');
  expect(document.querySelector('.full')).toBeNull();
  await vi.waitFor(() => expect(window.history.state).not.toMatchObject({ full: true })); // its step back, which would end in the next test
});

test('weekly candles: the first open, the extremes, the last close and all the volume, Monday to Sunday', () => {
  const bar = (at: string, open: string, high: string, low: string, close: string): Bar => ({ at: `${at}T12:00:00Z`, open, high, low, close, volume: 10 });
  expect(weekly([bar('2026-12-18', '9', '9.5', '8', '9'), bar('2026-12-21', '10', '12', '9', '11'), bar('2026-12-23', '11', '15', '10', '14'), bar('2026-12-27', '14', '14', '100', '13')], ['1', '2', null, '4'])).toEqual({
    bars: [bar('2026-12-18', '9', '9.5', '8', '9'), { ...bar('2026-12-27', '10', '15', '9', '13'), volume: 30 }], average: ['1', '4'],
  });
});

test('Price alert: steps, turning round, typing, and what is sent', async () => {
  open('/asset/NOVA/alert', {}, () => answer(demo.demoSaveAlert('paper', { symbol: 'NOVA', direction: 'below', target: '400.00', frequency: 'daily', push: false }), 201));
  await screen.findByText('+1.79% from last price');
  openMore();
  screen.getByText('When the price gets there, Pentad tells you. It only sends a notification. It won’t place an order.'); // APP-112
  tap('Higher');
  expect(screen.getByText('$420.10')).toBeTruthy();
  tap('Lower'); tap('Lower');
  expect(screen.getByText('$419.90')).toBeTruthy();
  tap('Falls below');
  expect(screen.getByText('$405.30')).toBeTruthy(); // as far under the price as it was over
  expect(screen.getByText('\u22121.77% from last price')).toBeTruthy();
  tap(/^Target \$405\.30/);
  const box = screen.getByRole('textbox', { name: 'Target price' });
  fireEvent.change(box, { target: { value: '399.97' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(screen.getByText('$400.00')).toBeTruthy(); // the nearest price it can trade at
  fireEvent.change(screen.getByRole('combobox', { name: 'Frequency' }), { target: { value: 'daily' } });
  fireEvent.click(screen.getByRole('switch', { name: 'Push notification' }));
  tap('Create alert');
  await vi.waitFor(() => expect(at()).toBe('/notifications'));
  expect(sent).toEqual([{ path: '/api/alerts', method: 'POST', body: { symbol: 'NOVA', direction: 'below', target: '400.00', frequency: 'daily', push: false } }]);
});

test('Price alert: a target already passed is refused before it is sent, and nonsense changes nothing', async () => {
  open('/asset/NOVA/alert');
  await screen.findByText('+1.79% from last price');
  for (const [typed, words] of [['410', 'NOVA is already above $410.00.'], ['abc', 'NOVA is already above $410.00.'], ['0', 'NOVA is already above $410.00.']] as const) {
    tap(/^Target /);
    const box = screen.getByRole('textbox', { name: 'Target price' });
    fireEvent.change(box, { target: { value: typed } });
    fireEvent.blur(box);
    expect(screen.getByText(words)).toBeTruthy();
    expect(button('Create alert').disabled).toBe(true);
  }
  expect(sent).toEqual([]);
});

test.each([[false, 'No new alert: it has left the list.'], [true, 'No price now, so no new alert.']] as const)('Price alert without a form (covered: %s): what is set can be removed, and no new one is offered', async (covered, says) => {
  open('/asset/NOVA/alert', { '/api/alerts': { ...demo.demoAlerts('paper', 'NOVA')!, covered, form: null, alerts: [{ id: 'a1', symbol: 'NOVA', direction: 'above', target: '410.00', frequency: 'always', push: true }] } satisfies Alerts });
  await screen.findByText(says);
  expect(screen.queryByRole('button', { name: 'Create alert' })).toBeNull();
  tap(/^Remove/);
  await vi.waitFor(() => expect(sent.map(s => [s.method, s.path])).toEqual([['DELETE', '/api/alerts/a1']]));
});

test('Price alert: an answer saved before it said whether the name is covered claims nothing about the name', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { form, covered, ...rest } = demo.demoAlerts('paper', 'NOVA')!;
  expect(covered).toBe(true);
  localStorage.setItem('pentad:saved:/api/alerts?symbol=NOVA', JSON.stringify({ at: new Date().toISOString(), data: { ...rest, ...form } }));
  window.history.replaceState(null, '', '/asset/NOVA/alert');
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  render(<App />);
  await screen.findByText('Price alert could not load');
  expect(document.body.textContent).not.toMatch(/left the list|no price/);
});

test('Price alert: the alerts already set are listed, and Remove removes that one', async () => {
  const a = demo.demoAlerts('paper', 'NOVA')!;
  open('/asset/NOVA/alert', { '/api/alerts': { ...a, alerts: [{ id: 'a1', symbol: 'NOVA', direction: 'above', target: '410.00', frequency: 'daily', push: true }] } satisfies Alerts }, () => answer({}));
  await screen.findByText('Rises above $410.00');
  tap('Remove');
  await vi.waitFor(() => expect(sent.map(s => [s.method, s.path])).toEqual([['DELETE', '/api/alerts/a1']]));
});

test('Discover says when the names were chosen by how much is traded in them (ADR-019)', async () => {
  open('/discover', { '/api/discover': { ...demo.demoDiscover('paper', 'today'), ranked_by: 'dollars_traded' } satisfies Discover });
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'zzz' } });
  screen.getByText('No stock or coin matches.');
  openMore();
  screen.getByText('Pentad only covers 150 large stocks and coins, the ones that are traded most. Yours may not be one of them.');
});

test('a price of now says its UK time, and one of an earlier day its day too', async () => {
  const a = demo.demoAsset('paper', 'NOVA')!, real = { ...a, sample: false, as_of: '2026-12-29T18:45:00.000Z', price: '412.60', change_bps: 180, priced_on: '2026-12-29' };
  for (const [priced_at, says] of [['2026-12-29T18:43:10.000Z', '+1.8% at 18:43 UK'], ['2026-12-28T20:59:00.000Z', '+1.8% on 28 Dec, 20:59 UK'], [null, '+1.8% today']] as const) {
    open('/asset/NOVA', { '/api/assets/NOVA': { ...real, priced_at } satisfies Asset });
    expect((await screen.findAllByText(says)).length).toBeGreaterThan(0);
    cleanup();
  }
});

test('Discover: movers, groups, search, filters and the period', async () => {
  open('/discover');
  await screen.findByText('$84.20');
  expect(rows()).toEqual(['LUMA', 'KITE', 'NOVA', 'VOLT', 'ORBT']);
  expect([href(/NOVA/), href(/ORBT/), href(/Research watchlist/)]).toEqual(['/asset/NOVA', '/portfolio/ORBT', '/watchlist']);
  tap('Crypto');
  expect(rows()).toEqual(['ORBT']);
  tap('All');
  const box = screen.getByRole('searchbox');
  fireEvent.change(box, { target: { value: 'meri' } });
  expect(rows()).toEqual(['MERI']); // the whole universe, not only the movers
  fireEvent.change(box, { target: { value: 'zzz' } });
  screen.getByText('No stock or coin matches.');
  openMore();
  screen.getByText('Pentad only covers 150 stocks and coins, the largest it can trade. Yours may not be one of them.');
  fireEvent.change(box, { target: { value: '' } });
  // Each sector with its trend: the line, and its figure in words (APP-106).
  for (const x of demo.demoDiscover('paper', 'today').sectors) expect(screen.getByRole('button', { name: new RegExp(`^${x.name}, [+\u2212]?\\d+\\.\\d%$`) }).querySelectorAll('svg')).toHaveLength(2);
  tap(/^Energy, /);
  expect(rows()).toEqual(['KITE', 'VOLT']);
  tap(/^Energy, /);
  tap('Sort and filter');
  tap('Held');
  expect(rows()).toEqual(['MERI', 'HELX', 'ORBT']);
  tap('A to Z');
  expect(rows()).toEqual(['HELX', 'MERI', 'ORBT']);
  fireEvent.change(screen.getByRole('combobox', { name: 'Period' }), { target: { value: 'month' } });
  await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenLastCalledWith('/api/discover?period=month', expect.anything()));
});

test('Discover: a provider\'s credit shows with its link when its figures are there, and only an https one', async () => {
  const d = demo.demoDiscover('paper', 'today');
  for (const [url, shown] of [['https://www.coingecko.com/', 1], ['http://www.coingecko.com/', 0]] as const) {
    open('/discover', { '/api/discover': { ...d, credit: { text: 'Powered by CoinGecko API', url } } satisfies Discover });
    await screen.findByText('$84.20');
    expect(screen.queryAllByRole('link', { name: 'Powered by CoinGecko API' })).toHaveLength(shown);
    cleanup();
  }
});

const on = (label: string): string | null => button(label).getAttribute('aria-pressed');
test('APP-107: the star on Discover is filled for what is on the watchlist; one tap adds, the next takes off, and a refusal puts it back and says why', async () => {
  let saved = ['NOVA', 'MERI', 'ORBT', 'HELX', 'KITE'], full = false;
  const d = demo.demoDiscover('paper', 'today');
  open('/discover', { get '/api/discover'() { return { ...d, names: d.names.map(n => ({ ...n, pinned: saved.includes(n.symbol) })) } satisfies Discover; } }, () => {
    const { path, method } = sent.at(-1)!, symbol = decodeURIComponent(path.split('/')[3]!);
    if (full) return answer({ error: { code: 'watchlist_full', message: 'Your watchlist is full at 50. Take one off first. Nothing was changed.' } }, 422);
    saved = method === 'PUT' ? [...saved, symbol] : saved.filter(s => s !== symbol);
    return answer(demo.demoWatchlist('paper'));
  });
  await screen.findByText('5 of 50 places in use');
  expect([on('KITE in your watchlist'), on('LUMA in your watchlist')]).toEqual(['true', 'false']);
  tap('KITE in your watchlist');
  expect(on('KITE in your watchlist')).toBe('false'); // at once
  await screen.findByText('4 of 50 places in use'); screen.getByText('KITE is off your watchlist.');
  for (const s of ['LUMA', 'KITE']) { tap(`${s} in your watchlist`); await vi.waitFor(() => expect(button(`${s} in your watchlist`).disabled).toBe(false)); }
  await screen.findByText('6 of 50 places in use');
  expect(sent.map(s => `${s.method} ${s.path}`)).toEqual(['DELETE /api/watchlist/KITE', 'PUT /api/watchlist/LUMA', 'PUT /api/watchlist/KITE']);
  expect(screen.getAllByRole('link', { name: 'See it' })[0]!.getAttribute('href')).toBe('/watchlist');
  full = true;
  tap('LUMA in your watchlist');
  await screen.findByText(/full at 50/);
  expect([on('LUMA in your watchlist'), at()]).toEqual(['true', '/discover']);
});

test('APP-107: the star of a stock stands filled on its own page, follows the list, and works with a coin; a saved answer sends nothing', async () => {
  const a = demo.demoAsset('paper', 'ORBT')!;
  let pinned = false;
  open('/asset/BTC~USD', { get '/api/assets/BTC%2FUSD'() { return { ...a, symbol: 'BTC/USD', pinned }; } }, () => { pinned = sent.at(-1)!.method === 'PUT'; return answer(demo.demoWatchlist('paper')); });
  await vi.waitFor(() => expect(button('BTC/USD in your watchlist').disabled).toBe(false));
  expect(on('BTC/USD in your watchlist')).toBe('false');
  tap('BTC/USD in your watchlist');
  expect([on('BTC/USD in your watchlist'), document.querySelector('.hdr-right svg')!.getAttribute('fill')]).toEqual(['true', 'currentColor']);
  await screen.findByText('BTC/USD is on your watchlist.');
  await vi.waitFor(() => expect(button('BTC/USD in your watchlist').disabled).toBe(false));
  expect(on('BTC/USD in your watchlist')).toBe('true');
  // Taken off on another device: the star follows.
  pinned = false;
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await vi.waitFor(() => expect(on('BTC/USD in your watchlist')).toBe('false'));
  expect(sent.map(s => `${s.method} ${s.path}`)).toEqual(['PUT /api/watchlist/BTC%2FUSD']);
});

test('APP-107: Add stocks opens the whole list to choose from, and what is followed beyond the five has a list of its own', async () => {
  const w = demo.demoWatchlist('paper'), d = demo.demoDiscover('paper', 'today');
  open('/watchlist', { '/api/watchlist': { ...w, more: [{ ...w.items[0]!, symbol: 'LUMA', sub: 'Luma Energy', held: false }] } satisfies Watchlist }, () => answer(w));
  await screen.findByText('More you follow');
  expect([screen.getByText('5 of 5').textContent, document.querySelectorAll('.row.swap').length, document.querySelectorAll('.row.follow').length]).toEqual(['5 of 5', 5, 1]);
  tap('LUMA in your watchlist');
  await vi.waitFor(() => expect(sent.map(s => `${s.method} ${s.path}`)).toEqual(['DELETE /api/watchlist/LUMA']));
  fireEvent.click(screen.getByRole('link', { name: 'Add stocks and coins' }));
  await screen.findByText('Tap a star to add it to your watchlist. Tap it again to take it off.');
  expect([at(), document.querySelectorAll('.row.mover').length]).toEqual(['/discover?pick', d.names.length]);
  fireEvent.click(screen.getByRole('link', { name: 'Done' }));
  await screen.findByText('Your five');
});

test('Watchlist: Swap goes to Discover and back with the choice in that place, and nothing is saved until Save', async () => {
  open('/watchlist', {}, () => answer(demo.demoWatchlist('paper')));
  await screen.findByText('Meridian Cloud');
  expect([href(/^NOVA/), href(/^MERI/), href(/Add stocks and coins/)]).toEqual(['/asset/NOVA', '/portfolio/MERI', '/discover?pick']);
  tap('Swap MERI');
  await screen.findByText("What takes MERI's place?");
  tap("LUMA takes MERI's place");
  await screen.findByText('Not saved yet.');
  expect(rows()).toEqual(['NOVA', 'LUMA', 'ORBT', 'HELX', 'KITE', 'MERI']); // the five, and MERI behind them
  tap('Reorder');
  tap('LUMA up');
  fireEvent.keyDown(button(/^Move KITE/), { key: 'ArrowUp' });
  expect(rows()).toEqual(['LUMA', 'NOVA', 'ORBT', 'KITE', 'HELX', 'MERI']);
  expect(button('LUMA up').disabled).toBe(true);
  expect(sent).toEqual([]);
  tap('Save watchlist');
  await vi.waitFor(() => expect(at()).toBe('/'));
  expect(sent).toEqual([{ path: '/api/watchlist', method: 'PUT', body: { symbols: ['LUMA', 'NOVA', 'ORBT', 'KITE', 'HELX'] } }]);
});

test('APP-107: who leaves the five stays on the list, in the place of the one that came up, and a full list says before it is saved who goes off it', async () => {
  const w = demo.demoWatchlist('paper'), one = (symbol: string): Watchlist['items'][number] => ({ ...w.items[0]!, symbol, sub: symbol, held: false }), follow = (): string[] => [...document.querySelectorAll('.row.follow .tk')].map(e => e.textContent);
  const list = (n: number, adding: string): Watchlist => ({ ...w, more: Array.from({ length: n }, (_, k) => one(`F${k}`)), adding: one(adding) });
  const openAt = (query: string, data: Watchlist): void => { window.history.replaceState(null, '', '/'); open(`/watchlist?${query}`, { '/api/watchlist': data }, () => answer(w)); };
  openAt('swap=MERI&add=F1', list(3, 'F1')); await screen.findByText('Not saved yet.');
  expect([rows().slice(0, 2), follow(), screen.queryByText(/is full/)]).toEqual([['NOVA', 'F1'], ['F0', 'MERI', 'F2'], null]);
  cleanup(); keepPins(null);
  openAt('swap=MERI&add=LUMA', list(3, 'LUMA')); await screen.findByText('Not saved yet.');
  expect([follow(), screen.queryByText(/is full/)]).toEqual([['F0', 'F1', 'F2', 'MERI'], null]);
  cleanup(); keepPins(null);
  openAt('add=LUMA', list(45, 'LUMA')); await screen.findByText('What does LUMA replace? Your list is full at 50, so what you choose goes off it.');
  tap('Swap MERI for LUMA'); await screen.findByText('Your list is full at 50: MERI goes off it when you save.');
  expect([follow().length, sent]).toEqual([45, []]);
  keepPins(null);
});

test('Watchlist: a name taken off elsewhere stays off, whatever is not saved here yet', async () => {
  let saved = ['NOVA', 'MERI', 'ORBT', 'HELX', 'KITE'];
  const list = (): Watchlist => ({ ...demo.demoWatchlist('paper'), items: saved.map(symbol => demo.demoSaveWatchlist('paper', [symbol])!.items[0]!) });
  const names = demo.demoDiscover('paper', 'today').names;
  const reads = { get '/api/watchlist'() { return list(); }, get '/api/discover'() { return { ...demo.demoDiscover('paper', 'today'), names: names.map(n => ({ ...n, pinned: saved.includes(n.symbol) })) }; } };
  const open1 = (path: string): void => open(path, reads, () => { const { method, body } = sent.at(-1)!; saved = method === 'DELETE' ? saved.filter(s => !sent.at(-1)!.path.endsWith(`/${s}`)) : (body as { symbols: string[] }).symbols; return answer(list()); });
  // Swap, then Cancel: nothing was changed, so nothing is kept.
  open1('/watchlist');
  await screen.findByText('Meridian Cloud');
  tap('Swap NOVA');
  fireEvent.click(await screen.findByRole('link', { name: 'Cancel' }));
  await screen.findByRole('button', { name: 'Swap NOVA' });
  expect(screen.queryByText('Not saved yet.')).toBeNull();
  // Then KITE is taken off on Discover.
  cleanup();
  open1('/discover');
  await screen.findByText('$84.20');
  tap('KITE in your watchlist');
  await screen.findByText('4 of 50 places in use');
  cleanup();
  open1('/watchlist');
  await screen.findByText('Meridian Cloud');
  expect([rows(), screen.queryByText('Not saved yet.')]).toEqual([['NOVA', 'MERI', 'ORBT', 'HELX'], null]);
  // With a real change waiting, one made on another device comes in under it, on an open screen too.
  tap('Reorder');
  tap('HELX up');
  saved = ['NOVA', 'ORBT', 'HELX', 'LUMA'];
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await vi.waitFor(() => expect(rows()).toEqual(['NOVA', 'HELX', 'ORBT', 'LUMA']));
  saved = ['ORBT', 'HELX', 'LUMA'];
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await vi.waitFor(() => expect(rows()).toEqual(['HELX', 'ORBT', 'LUMA']));
  tap('LUMA up');
  tap('Save watchlist');
  await vi.waitFor(() => expect(at()).toBe('/'));
  expect(sent.at(-1)!.body).toEqual({ symbols: ['HELX', 'LUMA', 'ORBT'] });
});

test('a coin with a slash in its name opens on every screen that is about a name', async () => {
  const coin = { symbol: 'BTC/USD', held: false }, w = demo.demoWatchlist('paper'), a = demo.demoAsset('paper', 'ORBT')!;
  const reads = {
    '/api/watchlist': { ...w, items: [{ ...w.items[0]!, ...coin }, { ...w.items[1]!, symbol: 'ETH/USD', held: true }] } satisfies Watchlist,
    '/api/assets/BTC%2FUSD': { ...a, ...coin }, '/api/assets/BTC%2FUSD/bars': { ...demo.demoBars('paper', 'ORBT', '3M')!, ...coin },
    '/api/alerts': { ...demo.demoAlerts('paper', 'ORBT')!, symbol: 'BTC/USD' }, '/api/positions/BTC%2FUSD': { ...demo.demoPosition('paper', 'ORBT', 'All')!, symbol: 'BTC/USD' },
  };
  open('/watchlist', reads);
  await screen.findByText('BTC/USD');
  expect([href(/^BTC/), href(/^ETH/)]).toEqual(['/asset/BTC~USD', '/portfolio/ETH~USD']);
  fireEvent.click(screen.getByRole('link', { name: /^BTC/ }));
  await screen.findByRole('link', { name: 'Advanced chart' });
  fireEvent.click(screen.getByRole('link', { name: 'Advanced chart' }));
  await screen.findByRole('heading', { name: 'Advanced chart' });
  fireEvent.click((await screen.findAllByRole('link', { name: 'Set price alert' }))[0]!);
  await screen.findByRole('button', { name: 'Create alert' });
  expect([at(), href('BTC/USD')]).toEqual(['/asset/BTC~USD/alert', '/asset/BTC~USD']);
  cleanup();
  open('/portfolio/BTC%2FUSD', reads);
  expect((await screen.findByRole('link', { name: 'Set alert' })).getAttribute('href')).toBe('/asset/BTC~USD/alert');
  cleanup();
  open('/asset/%E0%A4%A');
  await screen.findByText('There is no screen at this address.');
});

test('Watchlist: a row is dragged by its handle', async () => {
  open('/watchlist', {}, () => answer(demo.demoWatchlist('paper')));
  await screen.findByText('Meridian Cloud');
  const list = document.querySelector('ul.list')!;
  list.getBoundingClientRect = () => ({ top: 0, height: 250 }) as DOMRect;
  const grip = button(/^Move NOVA/);
  grip.setPointerCapture = () => {};
  fireEvent.pointerDown(grip, { pointerId: 1 });
  fireEvent.pointerMove(grip, { clientY: 130 });
  fireEvent.pointerUp(grip);
  fireEvent.pointerMove(grip, { clientY: 240 });
  expect(rows()).toEqual(['MERI', 'ORBT', 'NOVA', 'HELX', 'KITE']);
  tap('Save watchlist');
  await vi.waitFor(() => expect(at()).toBe('/'));
});

test('Watchlist: free slots invite a name; more than five are "Your watchlist"', async () => {
  const w = demo.demoWatchlist('paper');
  open('/watchlist', { '/api/watchlist': { ...w, slots: 8 } satisfies Watchlist });
  await screen.findByText('Your watchlist');
  expect(within(document.querySelector('ul.list')!).getAllByRole('link', { name: 'Add a stock or coin' })).toHaveLength(3);
  expect(screen.getByText('5 of 8')).toBeTruthy();
  await act(async () => {});
});

test('AGT-043: what an agent wrote is plain text: no tag, no link, no command', async () => {
  const said = '<img src=x onerror=alert(1)> <a href="https://evil.example">Buy</a> [now](javascript:alert(1))';
  const asset = demo.demoAsset('paper', 'NOVA')!, position = demo.demoPosition('paper', 'MERI', 'All')!, verdict = { ...asset.research.sentiment, label: said, text: said };
  for (const [path, body] of [['/asset/NOVA', { ...asset, research: { fundamentals: verdict, sentiment: verdict, technicals: verdict } }], ['/portfolio/MERI', { ...position, manager: { call: 'hold', view: said } }]] as const) {
    document.body.innerHTML = '';
    vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(body)));
    window.history.replaceState(null, '', path);
    render(<App />);
    expect((await screen.findAllByText(said)).length, path).toBeGreaterThan(0);
    expect(document.querySelector('img[src="x"], a[href*="evil"], a[href^="javascript"]'), path).toBeNull();
  }
});

test('Your own order: a point alone is no amount yet, and an account that is worth nothing can buy nothing', async () => {
  open('/asset/NOVA/order');
  const spend = await screen.findByLabelText('For how much?'), type = (value: string): void => { fireEvent.change(spend, { target: { value } }); };
  type('.');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Review buy' }).disabled).toBe(true);
  type('4096');
  screen.getByText('9.893 shares');
  cleanup();
  open('/asset/NOVA/order', { '/api/assets/NOVA/ticket': { ...demo.demoTicket('paper', 'NOVA')!, value_cents: 0, cash_cents: 0 } });
  fireEvent.change(await screen.findByLabelText('For how much?'), { target: { value: '4096' } });
  screen.getByText('Up to $0.00');
  // With amounts hidden, what the account can spend stays hidden here too.
  cleanup();
  localStorage.setItem('pentad:hide-amounts', '1');
  open('/asset/NOVA/order');
  fireEvent.change(await screen.findByLabelText('For how much?'), { target: { value: '99999999' } });
  screen.getByText('The most now is ••••.');
});

const ticketOf = (symbol: string, over: object = {}): object => ({ ...demo.demoTicket('paper', symbol)!, sample: false, ...over });
const checksOf = demo.demoProposal('paper', 'prop_demo_nova')!.proposal.checks;
const made = (outcome: 'ready' | 'blocked', checks = checksOf): Response => answer({ as_of: '2026-12-28T21:42:00Z', mode: 'paper', sample: false, proposal_id: 'own_1', outcome, message: 'Nothing was sent.', risk: { passed: checks.filter(c => c.ok).length, of: 5, checks }, reasons: [] });

test('Your own order: a buy sends the amount alone, a sale nothing but its side, and both go on to Review order (ADR-036)', async () => {
  open('/asset/LUMA/order', { '/api/assets/LUMA/ticket': ticketOf('LUMA') }, () => made('ready'));
  fireEvent.change(await screen.findByLabelText('For how much?'), { target: { value: '1500.50' } });
  tap('Review buy');
  await vi.waitFor(() => expect(at()).toBe('/proposals/own_1/review'));
  expect(sent).toEqual([{ path: '/api/assets/LUMA/order', method: 'POST', body: { side: 'buy', amount_cents: 150_050 } }]);
  cleanup();
  open('/asset/MERI/order', { '/api/assets/MERI/ticket': ticketOf('MERI') }, () => made('ready'));
  await screen.findByText('All 40 shares');
  expect(screen.queryByLabelText('For how much?')).toBeNull();
  tap('Review sale');
  await vi.waitFor(() => expect(at()).toBe('/proposals/own_1/review'));
  expect(sent).toEqual([{ path: '/api/assets/MERI/order', method: 'POST', body: { side: 'sell' } }]);
});

test('Your own order: one that a check blocks stays on the form with the reason, and says that nothing was sent', async () => {
  const failing = checksOf.map(c => (c.key === 'daily_loss' ? { ...c, ok: false, title: 'Daily loss limit reached', text: 'The limit is 2%.' } : c));
  open('/asset/LUMA/order', { '/api/assets/LUMA/ticket': ticketOf('LUMA') }, () => made('blocked', failing));
  fireEvent.change(await screen.findByLabelText('For how much?'), { target: { value: '1500' } });
  tap('Review buy');
  await screen.findByText('Daily loss limit reached');
  expect([at(), screen.queryByText('Nothing was sent.') !== null]).toEqual(['/asset/LUMA/order', true]);
  fireEvent.change(screen.getByLabelText('For how much?'), { target: { value: '900' } });
  expect(screen.queryByText('Daily loss limit reached')).toBeNull(); // it was about the other amount
});

test('Your own order: while none can be made the page says why, with no form and no button that could send', async () => {
  const LINES = {
    practice: 'Orders by hand are not open yet', not_connected: 'Your Alpaca account is not connected yet', stopped: 'Trading is stopped', buys_stopped: 'Buying is stopped for now', own_waiting: 'Your own order is waiting for you',
    own_open: 'Your last buy is still open', not_on_list: 'Pentad does not buy this name', no_price: 'No price of now for this name', not_read: 'Alpaca does not answer', ticker_unclear: 'This share may have a new ticker', tries_used: 'No more tries today', evening_run: 'The evening run is at work',
  };
  for (const [code, line] of Object.entries(LINES)) {
    open('/asset/LUMA/order', { '/api/assets/LUMA/ticket': ticketOf('LUMA', { why_not: { code, proposal_id: code === 'own_waiting' ? 'own_1' : null } }) });
    await screen.findByText(line);
    expect([code, screen.queryByText(/^Review (buy|sale)$/), screen.queryByLabelText('For how much?')]).toEqual([code, null, null]);
    if (code === 'own_waiting') expect(href('Open Review order')).toBe('/proposals/own_1/review');
    cleanup();
  }
  open('/asset/LUMA/order', { '/api/assets/LUMA/ticket': ticketOf('LUMA', { limit_price: null, stop_price: null }) });
  await screen.findByText(LINES.no_price);
});

test('Buy stands on the page of a name that is not held, and Sell on one that is, on real data too', async () => {
  for (const [path, symbol, word] of [['/asset/LUMA', 'LUMA', 'Buy'], ['/asset/MERI', 'MERI', 'Sell'], ['/portfolio/MERI', 'MERI', 'Sell this holding']] as const) {
    open(path, path.startsWith('/asset') ? { [`/api/assets/${symbol}`]: { ...demo.demoAsset('paper', symbol)!, sample: false } } : { '/api/positions/MERI': { ...demo.demoPosition('paper', 'MERI', 'All'), sample: false } });
    expect((await screen.findByRole('link', { name: word })).getAttribute('href')).toBe(`/asset/${symbol}/order`);
    cleanup();
  }
});
