// Saved watchlists (APP-228): a list is made, changed and removed here; the pins are only ever changed on Watchlist.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { demoNames, demoSavedLists, demoWatchlist } from '@pentad/shared/demo';
import type { SavedLists } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { keepPins } from '../src/pins.ts';
import { openMore } from './open-more.ts';

const base = demoSavedLists('paper'), sent: [string, string, unknown][] = [], asked: string[] = [];
beforeEach(() => { keepPins(null); sent.length = asked.length = 0; });
const open = async (data: SavedLists = base, status = 200): Promise<void> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = input as string;
    asked.push(url);
    if (init?.method && init.method !== 'GET') { sent.push([init.method, url, JSON.parse(init.body as string)]); return new Response(JSON.stringify(status === 200 ? data : { error: { code: 'changed_elsewhere', message: 'This list was changed or removed since you opened it. Nothing was changed.' } }), { status }); }
    const answer = url === '/api/lists' ? data : url === '/api/names' ? demoNames('paper') : url.startsWith('/api/watchlist') ? demoWatchlist('paper') : null;
    return new Response(JSON.stringify(answer ?? {}), { status: answer ? 200 : 404 });
  });
  window.history.replaceState(null, '', '/lists');
  render(<App />);
  await screen.findByRole('button', { name: 'New list' });
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

test('a new list: a name, a ticker picked on the phone, and one change that carries both', async () => {
  await open();
  fireEvent.click(button('New list'));
  expect([(button('Save list') as HTMLButtonElement).disabled, button('Save list').getAttribute('aria-busy')]).toEqual([true, null]); // it has no name yet, and nothing is being sent
  fireEvent.change(screen.getByRole('textbox', { name: 'Name of the list' }), { target: { value: ' My words ' } });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Add a stock or coin' }), { target: { value: 'volt' } });
  fireEvent.click(await screen.findByRole('button', { name: /^VOLT,/ }));
  screen.getByText('1 stock or coin');
  fireEvent.click(button('Save list'));
  await screen.findByRole('button', { name: 'New list' });
  expect(sent).toEqual([['POST', '/api/lists', { name: 'My words', symbols: ['VOLT'] }]]);
  expect(asked.join(' ')).not.toMatch(/words|volt/i); // nothing that is typed is in an address
});
test('a list is opened, a name taken off and saved on the version it was opened with', async () => {
  await open();
  fireEvent.click(button(/Energy and space/));
  expect(screen.queryByRole('button', { name: 'Save list' })).toBeNull();
  fireEvent.click(button('Take ORBT off'));
  fireEvent.click(button('Save list'));
  await vi.waitFor(() => expect(sent).toEqual([['PUT', '/api/lists/demo-1', { version: 1, name: 'Energy and space', symbols: ['KITE', 'HELX'] }]]));
});
test('one that was changed elsewhere says so and keeps what was typed', async () => {
  await open(base, 409);
  fireEvent.click(button(/To read about/));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Mine' } });
  fireEvent.click(button('Save list'));
  await screen.findByText(/changed or removed since you opened it/);
  expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('Mine');
});
test('removing asks once more, and "Keep it" sends nothing', async () => {
  await open();
  fireEvent.click(button(/Energy and space/));
  fireEvent.click(button('Remove list'));
  fireEvent.click(button('Keep it'));
  expect(sent).toEqual([]);
  fireEvent.click(button('Remove list'));
  fireEvent.click(document.querySelector<HTMLElement>('dialog .danger')!);
  await vi.waitFor(() => expect(sent).toEqual([['DELETE', '/api/lists/demo-1', { version: 1 }]]));
});
test('a list goes to Watchlist as a change that is not saved: at most five names, and nothing is sent', async () => {
  const names = ['VOLT', 'LUMA', 'KITE', 'HELX', 'ORBT', 'NOVA'].map(symbol => ({ symbol, sub: symbol, logo: null, held: false }));
  await open({ ...base, lists: [{ id: 'l', version: 1, name: 'Six', names }] });
  fireEvent.click(button(/Six/));
  screen.getByText('Nothing changes until you save there');
  openMore();
  screen.getByText(/The first 5 stand there in place of what is pinned now/);
  fireEvent.click(button('Take to Watchlist'));
  await screen.findByText('Not saved yet.');
  expect(window.location.pathname).toBe('/watchlist');
  expect([...document.querySelectorAll('.swap .tk')].map(e => e.textContent)).toEqual(['VOLT', 'LUMA', 'KITE', 'HELX', 'ORBT']);
  expect(sent).toEqual([]);
});
test('the top line leads from a list to all lists, and from there to Watchlist', async () => {
  await open();
  const back = (): HTMLElement => document.querySelector<HTMLElement>('.back')!;
  expect([back().textContent, back().getAttribute('href')]).toEqual(['Watchlist', '/watchlist']);
  fireEvent.click(button(/Energy and space/));
  expect([back().textContent, screen.queryByRole('button', { name: 'All lists' })]).toEqual(['Saved watchlists', null]);
  fireEvent.click(back());
  await screen.findByRole('button', { name: 'New list' });
  expect([window.location.pathname, back().textContent, sent]).toEqual(['/lists', 'Watchlist', []]);
  fireEvent.click(button('New list'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'A' } });
  fireEvent.click(button('Go back without saving'));
  expect([button('New list') !== null, sent]).toEqual([true, []]);
});
