// What the screens after the first 20 say of their own: market movers (APP-229), the research schedule (APP-235) and the alert centre (APP-241).
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { stepBack } from '../src/router.tsx';
import { ACTS, openMore } from './open-more.ts';
import { LATER } from './screens.ts';

const open = async (id: string, state?: string): Promise<string> => {
  const s = LATER.find(x => x.id.startsWith(id))!;
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(state ? s.states[state] : s.answer)));
  window.history.replaceState(null, '', s.path);
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.querySelector('main')!.textContent;
};
const tickers = (): string[] => [...document.querySelectorAll('.tk')].map(e => e.textContent);
const press = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })); };
const row = (text: string | RegExp): HTMLElement => screen.getByText(text).closest('li')!;

test('movers: names the two closes, and has the largest rise and the largest fall first', async () => {
  expect(await open('29')).toContain('28 Dec against 24 Dec');
  openMore();
  screen.getByText('This compares the last prices of these two days, when New York closed. What has happened since isn’t in it.');
  const moves = [...document.querySelectorAll('.list')].map(l => [...l.querySelectorAll('.chg')].map(e => Number(e.textContent.replace('−', '-').replace('%', ''))));
  expect(moves).toHaveLength(2);
  expect(moves[0]).toEqual([...moves[0]!].sort((a, b) => b - a));
  expect(moves[1]).toEqual([...moves[1]!].sort((a, b) => a - b));
  expect(document.querySelector('main')!.textContent).not.toMatch(/today/i); // a close is no move of the running session
});
test('movers: shares and coins stand apart, each with its own closes', async () => {
  await open('29');
  const shares = tickers();
  press('Coins');
  expect(tickers().length).toBeGreaterThan(0);
  openMore();
  screen.getByText('This compares the prices at the end of these two days, at midnight UTC. What has happened since isn’t in it.'); // a coin has no US close
  expect(tickers().filter(t => shares.includes(t))).toEqual([]);
  expect(screen.getByText(/ against 27 Dec$/)).toBeTruthy();
});
test('movers: the coins carry the credit of whoever chose them, the shares do not (DAT-043)', async () => {
  const s = LATER.find(x => x.id.startsWith('29'))!, credit = { text: 'Powered by CoinGecko API', url: 'https://www.coingecko.com' };
  await open('29');
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...s.answer, period: 'week', credit })));
  press('One week');
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  expect(screen.queryByText(credit.text)).toBeNull();
  press('Coins');
  expect(screen.getByText(credit.text).getAttribute('href')).toBe(credit.url);
});
test('movers: another period asks for its own ranking, and the old one never stands under it', async () => {
  await open('29');
  let come = (): void => {};
  vi.mocked(fetch).mockImplementation(async url => { expect(url).toBe('/api/movers?period=week'); await new Promise<void>(done => { come = done; }); return new Response(JSON.stringify(demo.demoMovers('paper', 'week'))); });
  press('One week');
  await vi.waitFor(() => { expect(fetch).toHaveBeenCalledWith('/api/movers?period=week', expect.anything()); });
  expect(tickers()).toEqual([]);
  come();
  await screen.findByText(/ against 21 Dec$/);
});
test('movers: ten of each until all are asked for, and it says who is not ranked', async () => {
  expect(await open('29', 'many')).toContain('3 not ranked: a close is missing.');
  expect([tickers().length, screen.getByText('10 of 13')]).toEqual([20, expect.anything()]);
  press('Show all');
  expect(tickers()).toHaveLength(25); // one of the 26 did not move
  expect(screen.getByText('1 did not move.')).toBeTruthy();
});
test('movers: without two closes nothing is ranked', async () => {
  expect(await open('29', 'no-two-closes')).toContain('No two closes to compare yet.');
  expect(tickers()).toEqual([]);
});

test('schedule: the next runs with what they cover, and why New York is closed', async () => {
  await open('35');
  expect([...document.querySelectorAll('.list')][0]!.textContent).toBe('Tomorrow21:15Wednesday, 30 Dec21:15Thursday, 31 Dec21:15Friday, 1 Jan 2027Coins only: New Year\'s Day21:15Saturday, 2 Jan 2027Coins only: Weekend21:15Sunday, 3 Jan 2027Coins only: Weekend21:15Monday, 4 Jan 202721:15');
  openMore();
  expect(screen.getByText(/published so far, up to 31 Dec 2028/)).toBeTruthy();
  expect(document.querySelectorAll(ACTS)).toHaveLength(0); // it shows and does not act
});
test('schedule: what was missed says how, and leads to the run where there was one', async () => {
  await open('35', 'missed');
  expect(['Late, not finished yet', 'There was no run', 'The run failed', 'The run was incomplete', 'The run did not finish'].map(t => row(t).querySelector('a')?.getAttribute('href') ?? null)).toEqual(['/runs/demo', null, '/runs/demo', '/runs/demo', '/runs/demo']);
});
test('schedule: before there is a list of names nothing counts as "none missed", and a day the exchange has not said is not guessed', async () => {
  const first = await open('35', 'first-day');
  expect(first).toContain('No list of stocks yet, so no run was due.');
  expect(first).toContain('None yet.');
  expect(first).not.toContain('None.');
});
test('schedule: a day the exchange has not published is said to be so', async () => {
  expect(await open('35', 'days-not-known')).toContain('Not known yet whether New York is open');
});

test('alerts: price, state and when each last went off; those that are over stand apart', async () => {
  await open('41');
  expect(row('KITE falls below $24.00').textContent).toMatch(/Past its price.*Went off: Today, 15:10 UK/);
  openMore();
  screen.getByText('It has told you already. It tells you again only after the price has gone back and crosses your mark once more.');
  expect(row(/^NOVA rises above/).textContent).toContain('WaitingOnce a day at most');
  expect(screen.getByText('2 of 50')).toBeTruthy();
  expect(row(/^MERI rises above/).closest('ul')!.children).toHaveLength(1);
  expect(row(/^NOVA rises above/).querySelector('a')!.getAttribute('href')).toBe('/asset/NOVA/alert');
  expect([...document.querySelectorAll(ACTS)].map(b => b.textContent.trim())).toEqual(['New alert']); // it asks for a name and sets nothing
});
test('alerts: one nobody looked at, a split, and names that have left the list each say so', async () => {
  await open('41', 'every-state');
  expect(row(/^NOVA/).textContent).toMatch(/No price looked at yet.*app only/);
  expect(row(/^MERI/).textContent).toContain('the share has split');
  expect(row(/^OLDN/).textContent).toContain('Left the list. It still tells.');
  expect(row(/^OLDN/).querySelector('a')).toBeTruthy(); // it can still be removed
  expect(row(/^GONE/).querySelector('a')).toBeNull();
  expect(row(/^GONE/).textContent).toContain('Went off: 21 Dec 2025, 16:40 UK');
  expect(row(/^GONE/).querySelector('.at')!.textContent).toBe('21 Dec 2025, 16:40 UK');
});
test('alerts: a new one asks for the name first, and the name leads to its form', async () => {
  expect(await open('41', 'empty')).toContain('No price alert is set.');
  const other = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (url === '/api/names' ? new Response(JSON.stringify(demo.demoNames('paper'))) : other(url, init)));
  fireEvent.click(screen.getByRole('button', { name: 'New alert' }));
  const field = screen.getByRole('searchbox', { name: 'Stock, coin or ticker' });
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: 'lum' } });
  fireEvent.click(await screen.findByRole('button', { name: /^LUMA/ }));
  expect(window.location.pathname).toBe('/asset/LUMA/alert');
  act(() => stepBack());
  expect((await screen.findByRole<HTMLInputElement>('searchbox', { name: 'Stock, coin or ticker' })).value).toBe('LUMA');
});
