// What a screen takes back from the entry of the history: only what it still knows, and only its own.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { demoPasskeys } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { go, stepBack } from '../src/router.tsx';
import { SCREENS } from './screens.ts';

/** The passkeys too: every screen asks for them, and without an answer it says so at the top, sooner or later than its own. */
const answers = new Map<string, object>([...SCREENS.map(s => [s.api.split('?')[0]!, s.answer] as const), ['/api/passkeys', demoPasskeys('paper')]]);
/** `ready` are words that only the answer brings. Two screens that both wait for theirs would be alike and prove nothing. */
const open = async (path: string, state: object | null, ready: string): Promise<void> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async url => { const body = answers.get((url as string).split('?')[0]!); return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 }); });
  window.history.replaceState(state, '', path);
  render(<App />);
  expect(screen.queryByText(ready)).toBeNull();
  await screen.findAllByText(ready);
  await waitFor(() => expect(document.querySelector('[aria-busy]')).toBeNull());
};
const chosen = (): (string | null)[] => [...document.querySelectorAll('.content [aria-pressed=true], [role=group] [aria-pressed=true]')].map(e => e.textContent);
const drawn = (): unknown[] => [chosen(), [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')].map(e => e.value), document.body.textContent];

const LOST = ['gone', 7, {}, ['All'], 'constructor', undefined];
const FIELDS = ([
  ['/discover', 'Market movers', ['group', 'more', 'sector', 'call', 'held', 'sort', 'period']], ['/orders', '9.895 shares · Limit', ['state', 'more', 'side', 'dates']], ['/news', 'Latest', ['tab']], ['/notifications', 'Alert settings', ['filter']],
  ['/calendar', '1 reminder set', ['day', 'filter', 'week']], ['/scorecard', 'Check accuracy', ['range']], ['/portfolio/MERI', 'Position details', ['range']],
] as const).flatMap(([path, ready, names]) => names.map(name => [path, name, ready] as const));
test.each(FIELDS)('%s with a word for "%s" in the entry that it does not know shows as it is drawn', async (path, name, ready) => {
  await open(path, null, ready);
  const before = drawn();
  for (const word of LOST) {
    // A sector that no name has is still one to look for.
    if (typeof word === 'string' && name === 'sector') continue;
    await open(path, { kept: { [name]: word } }, ready);
    expect([word, drawn()]).toEqual([word, before]);
  }
});

test('the parent that takes a screen\'s place gets nothing of what was chosen on it, and knows where that was opened from', async () => {
  await open('/calendar', { from: '/' }, '1 reminder set');
  fireEvent.click(screen.getByRole('button', { name: 'Earnings' }));
  expect(window.history.state).toEqual({ from: '/', kept: { filter: 'Earnings' } });
  fireEvent.click(document.querySelector('a.back')!);
  await waitFor(() => expect(window.location.pathname).toBe('/news'));
  expect(window.history.state).toEqual({ from: '/' });
  await screen.findByText('Latest');
});

test.each([['/discover', 'Market movers', '/news', 'Latest', ''], ['/orders?q=NOVA', '9.895 shares · Limit', '/news', 'Latest', 'NOVA']])('what is typed into the search of %s is there again after the phone\'s back, in no address and no history, and not on the screen opened anew', async (path, ready, other, there, first) => {
  await open(path, null, ready);
  const box = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('searchbox');
  expect(box().value).toBe(first);
  for (const text of ['my secret', 'my secret word']) fireEvent.change(box(), { target: { value: text } });
  expect([JSON.stringify(window.history.state), window.location.href].join()).not.toContain('secret');
  act(() => go(other));
  await screen.findAllByText(there);
  act(() => stepBack());
  await waitFor(() => expect(box().value).toBe('my secret word'));
  fireEvent.change(box(), { target: { value: '' } }); // emptied is a choice too, and no reason to begin again
  act(() => go(other));
  await screen.findAllByText(there);
  act(() => stepBack());
  await waitFor(() => expect(box().value).toBe(''));
  act(() => go(other));
  await screen.findAllByText(there);
  act(() => go(path));
  await waitFor(() => expect(box().value).toBe(first));
});
