// The three lists under the balance on Today (APP-306, APP-307) and the look at the balance at Alpaca (APP-308). Names and figures are invented.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Discover, PaperBalance } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const d = demo.demoDiscover('paper', 'today'), GROUPS = ['us', 'global', 'crypto'] as const;
const many: Discover = { ...d, names: Array.from({ length: 150 }, (_, k) => ({ ...d.names[0]!, symbol: `N${k}`, name: `Name ${k}`, sub: `Name ${k}`, held: k === 7, group: GROUPS[k < 100 ? 0 : k < 130 ? 1 : 2] })) };
const today = demo.demoToday('paper'), EMPTY = { portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null }, equity: { days: [], pentad_cents: [], benchmark_cents: [] } };
/** What each address answers; what isn't named here is the sample's. Gives back every address that was asked. */
function open(answers: Record<string, () => Response> = {}): string[] {
  const asked: string[] = [], all: Record<string, () => Response> = { '/api/today': () => json(today), '/api/discover?period=today': () => json(many), '/api/portfolio': () => json(demo.demoPortfolio('paper')), ...answers };
  vi.mocked(fetch).mockImplementation(async url => { const path = url as string; asked.push(path); return all[path]?.() ?? json({ error: { code: 'not_found', message: '' } }, 404); });
  window.history.replaceState(null, '', '/');
  render(<App />);
  return asked;
}
const tab = async (name: string): Promise<void> => { const lists = await screen.findByRole('group', { name: 'List' }); fireEvent.click(within(lists).getByRole('button', { name })); };
const pressed = (): string[] => within(screen.getByRole('group', { name: 'List' })).getAllByRole('button', { pressed: true }).map(b => b.textContent);
const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.row.nm')];

test('APP-306: three lists, the watchlist first; each asks for its answer only when it is opened', async () => {
  const asked = open();
  await screen.findByRole('link', { name: /^NOVA/ });
  expect([pressed(), within(screen.getByRole('group', { name: 'List' })).getAllByRole('button').map(b => b.textContent)]).toEqual([['Watchlist'], ['Watchlist', 'All stocks', 'Portfolio']]);
  expect(asked.filter(p => /discover|portfolio|balance/.test(p))).toEqual([]);
  expect(screen.getByRole('link', { name: 'Edit watchlist' }).getAttribute('href')).toBe('/watchlist');
  await tab('All stocks');
  await waitFor(() => { expect(rows()).toHaveLength(150); });
  expect(asked.filter(p => /discover|portfolio/.test(p))).toEqual(['/api/discover?period=today']);
  await tab('Portfolio');
  expect((await screen.findByRole('link', { name: 'Full portfolio' })).getAttribute('href')).toBe('/portfolio');
  // What is held is one and the same part here and on the whole page.
  expect([...document.querySelectorAll('.row.hold')].map(r => r.getAttribute('href'))).toEqual(demo.demoPortfolio('paper').holdings.map(h => `/portfolio/${h.symbol}`));
});
test('APP-307: every name is there with its price, its move and its page, in one list; the chips say how many of each there are', async () => {
  open();
  await tab('All stocks');
  await screen.findByText('150 stocks and coins');
  expect([rows()[0]!.getAttribute('href'), rows()[7]!.getAttribute('href'), rows()[149]!.textContent]).toEqual(['/asset/N0', '/portfolio/N7', expect.stringContaining('N149')]);
  for (const r of rows()) expect(r.textContent).toMatch(/\$[\d,.]+[+\u2212]?\d+\.\d%/);
  const chips = screen.getByRole('group', { name: 'Group' });
  for (const [name, words] of [['US', '100 stocks'], ['Global', '30 stocks'], ['Crypto', '20 coins'], ['All', '150 stocks and coins']] as const) {
    fireEvent.click(within(chips).getByRole('button', { name }));
    expect([name, document.querySelector('.listhead span')!.textContent, rows().length]).toEqual([name, words, parseInt(words, 10)]);
  }
  expect(screen.getByRole('link', { name: 'Search and filter' }).getAttribute('href')).toBe('/discover');
});
test('APP-306: the list and the chip that were open are open again on the way back from a name', async () => {
  open({ '/api/assets/N100': () => json({ error: { code: 'not_found', message: '' } }, 404) });
  await tab('All stocks'); await screen.findByText('150 stocks and coins');
  fireEvent.click(screen.getByRole('button', { name: 'Global' }));
  fireEvent.click(rows()[0]!);
  await waitFor(() => { expect(window.location.pathname).toBe('/asset/N100'); });
  act(() => { window.history.back(); });
  await screen.findByText('30 stocks');
  expect(pressed()).toEqual(['All stocks']);
});
test('APP-306: a list that does not come leaves the rest of Today as it is, and can be asked for again', async () => {
  let up = false;
  open({ '/api/discover?period=today': () => (up ? json(many) : json({ error: { code: 'internal', message: '' } }, 500)) });
  await tab('All stocks');
  const again = await screen.findByRole('button', { name: /try again/i });
  expect([screen.getByText('$102,420').textContent, document.querySelector('.runrow') !== null]).toEqual(['$102,420', true]);
  up = true; fireEvent.click(again);
  await screen.findByText('150 stocks and coins');
});
test('APP-306: before the broker is connected the tab Portfolio says that what is held is not known, never that nothing is', async () => {
  const p = demo.demoPortfolio('paper');
  open({ '/api/portfolio': () => json({ ...p, valued_at: null, value_cents: null, since_start_bps: null, invested_cents: null, cash_cents: null, holdings: [] }) });
  await tab('Portfolio');
  await screen.findByText('Not known yet');
  expect(screen.queryByText('Nothing held yet.')).toBeNull();
});
test('APP-306: what is held is never shown as of now when it is not: the tab says of when the figures are, as the whole page does', async () => {
  const p = demo.demoPortfolio('paper');
  open({ '/api/portfolio': () => json({ ...p, valued_at: '2026-12-26T21:00:00Z' }) });
  await tab('Portfolio');
  await screen.findByText('Figures of 26 Dec, 21:00 UK');
  fireEvent.click(screen.getByRole('link', { name: 'Full portfolio' }));
  await waitFor(() => { expect([window.location.pathname, document.querySelectorAll('.split').length]).toEqual(['/portfolio', 1]); });
  expect(screen.getByText('Figures of 26 Dec, 21:00 UK').className).toBe('plain');
});
test('APP-306: a list that the phone had kept says so, also when Today itself has a new answer', async () => {
  let up = true;
  const or = (body: unknown) => (): Response => { if (!up) throw new TypeError('no answer'); return json(body); };
  open({ '/api/portfolio': or(demo.demoPortfolio('paper')), '/api/discover?period=today': or(many) });
  await tab('Portfolio'); await screen.findByRole('link', { name: 'Full portfolio' });
  await tab('All stocks'); await screen.findByText('150 stocks and coins');
  expect(screen.queryByText(/Saved/)).toBeNull();
  up = false;
  await tab('Portfolio');
  await screen.findByText(/^No answer from Pentad\. Saved today, \d\d:\d\d\.$/);
  expect([document.querySelectorAll('.row.hold').length > 0, screen.getByText('$102,420').textContent]).toEqual([true, '$102,420']);
  await tab('All stocks');
  await screen.findByText('150 stocks and coins');
  await screen.findByText(/^No answer from Pentad\. Saved today, \d\d:\d\d\.$/);
});

const look = (state: PaperBalance['state'], account: PaperBalance['account'] = null): (() => Response) => () => json({ as_of: today.as_of, mode: 'paper', sample: false, state, account } satisfies PaperBalance);
const before = { '/api/today': () => json({ ...today, sample: false, ...EMPTY }) };
test('APP-308: before Pentad has a value, the balance at Alpaca stands there with its time and says whose it is', async () => {
  open({ ...before, '/api/paper-balance': look('read', { equity_cents: 10_012_345, cash_cents: 10_000_000, read_at: '2026-12-28T12:05:00Z' }) });
  await screen.findByText('$100,123');
  fireEvent.click(screen.getByText('Alpaca paper account, 28 Dec, 12:05 UK').closest('.short')!.querySelector('button')!);
  await screen.findByText(/can’t place orders there yet, so a gain or a loss here is not Pentad’s doing/);
  expect(document.body.textContent).not.toMatch(/since start|Buy & hold/);
  fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
  expect(screen.queryByText('$100,123')).toBeNull();
});
test.each([['no_answer', 'Alpaca did not answer'], ['later', 'Not asked just now'], ['off', 'No value yet']] as const)('APP-308: %s is said, and no figure stands there', async (state, words) => {
  open({ ...before, '/api/paper-balance': look(state) });
  await screen.findByText(words);
  expect([document.querySelector('.hero')!.textContent, document.querySelector('.hero')!.closest('section')!.textContent.includes('$')]).toEqual(['\u2014', false]);
});
test('APP-308: the phone keeps no balance of Alpaca\u2019s, and once Pentad has a value it is not asked for', async () => {
  open({ ...before, '/api/paper-balance': look('read', { equity_cents: 10_012_345, cash_cents: 10_000_000, read_at: '2026-12-28T12:05:00Z' }) });
  await screen.findByText('$100,123');
  const kept = Object.entries(localStorage).map(([k, v]) => `${k} ${String(v)}`).join('\n');
  expect(kept).toContain('/api/today');
  expect(kept).not.toMatch(/paper-balance|10012345/);
  document.body.innerHTML = '';
  const asked = open();
  await screen.findByText('$102,420');
  expect(asked).not.toContain('/api/paper-balance');
});
