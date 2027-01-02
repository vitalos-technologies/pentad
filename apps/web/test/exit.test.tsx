// The phone's back where the app begins (APP-314).
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Exit } from '../src/components/exit.tsx';
import { back, entry, go, openMenu } from '../src/router.tsx';

/** As Android's Chrome does it: the newest watcher hears of one step back, and is used up by it. Without one the step is the history's own. */
let watching: Watcher[], touch: boolean, left: number;
class Watcher {
  onclose: (() => void) | null = null;
  constructor() { watching.push(this); }
  destroy(): void { watching = watching.filter(w => w !== this); }
}
const phone = async (): Promise<void> => { await act(async () => { const top = watching.at(-1); if (top) { top.destroy(); top.onclose?.(); } else left++; await Promise.resolve(); }); };
const told = (): string | null => screen.queryByRole('status')?.textContent ?? null;
const words = 'Press back again to leave Pentad.';
beforeEach(() => {
  watching = []; touch = true; left = 0;
  vi.stubGlobal('CloseWatcher', Watcher);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' && touch }));
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

test('the first step back says so and stays, the second one within three seconds leaves', async () => {
  render(<Exit />);
  expect([told(), watching.length]).toEqual([null, 1]);
  await phone();
  expect([told(), left, watching.length]).toEqual([words, 0, 0]);
  await phone();
  expect(left).toBe(1);
});
test('after three seconds it asks anew', async () => {
  render(<Exit />);
  await phone();
  await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
  expect([told(), watching.length]).toEqual([null, 1]);
  await phone();
  expect([told(), left]).toEqual([words, 0]);
});
test('with a screen or the menu behind it, back is the app\u2019s own and nothing is asked', async () => {
  render(<Exit />);
  act(() => { go('/news'); });
  expect([entry().from, watching.length]).toEqual(['/', 0]);
  act(() => { window.history.replaceState(null, '', '/'); openMenu(); });
  expect(watching.length).toBe(0);
});
test('where the browser knows of screens behind it, as after a notification in an open window, nothing is asked', async () => {
  const behind = { canGoBack: true };
  vi.stubGlobal('navigation', behind);
  render(<Exit />);
  expect([entry().from, watching.length]).toEqual([undefined, 0]);
  await phone();
  expect([told(), left]).toEqual([null, 1]);
  cleanup(); behind.canGoBack = false;
  render(<Exit />);
  await phone();
  expect([told(), left]).toEqual([words, 1]);
});
test('Today takes the place of the first screen, and Today on Today adds nothing', () => {
  for (const first of ['/proposals', '/']) {
    window.history.replaceState(null, '', first);
    const before = window.history.length;
    act(() => { go('/'); });
    expect([window.location.pathname, entry(), window.history.length]).toEqual(['/', {}, before]);
  }
});
test('going on while it says so takes the words away', async () => {
  render(<Exit />);
  await phone();
  act(() => { go('/news'); });
  expect([told(), watching.length]).toEqual([null, 0]);
});
test('with a keyboard, or in a browser without that sign, nothing is asked and nothing is held', async () => {
  touch = false; render(<Exit />);
  await phone();
  expect([told(), left, watching.length]).toEqual([null, 1, 0]);
  cleanup(); touch = true; vi.unstubAllGlobals(); vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<Exit />);
  expect(told()).toBeNull();
});
test('Today is the beginning again, however many screens were open, and a way back to it leaves nothing of the app behind', async () => {
  vi.useRealTimers();
  for (const last of [() => { go('/'); }, () => { back('/'); }]) {
    window.history.replaceState(null, '', '/');
    const before = window.history.length;
    act(() => { go('/news'); go('/agents'); go('/runs'); });
    expect(entry()).toEqual({ from: '/agents', deep: 3 });
    act(last);
    await vi.waitFor(() => { expect([window.location.pathname, entry()]).toEqual(['/', {}]); });
    act(() => { go('/news'); });
    expect([entry().deep, window.history.length - before <= 2]).toEqual([1, true]);
    window.history.back();
    await vi.waitFor(() => { expect(window.location.pathname).toBe('/'); });
  }
});
