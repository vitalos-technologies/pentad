// What happened to the passkeys: a notice that waits in the page (ADR-018, section 2). One without that question lies over the screen and goes by itself.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { demoPasskeys } from '@pentad/shared/demo';
import type { Passkeys } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { Pop } from '../src/components/pop.tsx';

const own = { id: 'a1', kind: 'removed', text: 'A passkey was removed: Phone.', at: '2026-12-20T09:00:00Z' } as const;
const other = { id: 'o1', kind: 'other', text: 'The passkey reset was cancelled.', at: '2026-12-20T09:05:00Z' } as const;
let keys: Passkeys;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-21T09:00:00Z') }); }); // a day of last year is told with its year
const open = async (path: string, notices: Passkeys['notices'], rest: Partial<Passkeys> = {}): Promise<void> => {
  cleanup();
  keys = { ...demoPasskeys('paper'), sample: false, notices, ...rest };
  let read = false;
  vi.mocked(fetch).mockImplementation(async url => { if (url !== '/api/passkeys') return new Response('{}', { status: 404 }); read = true; return new Response(JSON.stringify(keys)); });
  window.history.replaceState(null, '', path);
  render(<App />);
  await vi.waitFor(() => expect(read).toBe(true));
};
const pop = (): HTMLElement | null => document.querySelector('.pop');
const says = async (words: RegExp): Promise<HTMLElement> => { await vi.waitFor(() => expect(pop()?.textContent.trim()).toMatch(words)); return pop()!; };
const close = (card: HTMLElement): void => { fireEvent.click(card.querySelector('.pop-x')!); };
const kept = (): unknown => JSON.parse(localStorage.getItem('pentad:told') ?? '[]');

test('it comes on any screen, in the page and over nothing, waits until it is touched, and does not come again', async () => {
  await open('/nowhere', [own]);
  const card = await says(/^A passkey was removed: Phone\.20 Dec, 09:00 UK\. Not you\? Tap here\.$/);
  expect(card.closest('[aria-live="polite"]')).not.toBeNull();
  expect(kept()).toEqual([]); // the app closed at this moment: it is told again
  expect([card.querySelector('.pop-line'), card.classList.contains('waits'), card.closest('main') !== null]).toEqual([null, true, true]);
  fireEvent.click(screen.getByRole('link', { name: 'Portfolio' }));
  expect(pop()?.closest('main')).not.toBeNull(); // another screen, and it still waits
  close(pop()!);
  expect([pop(), kept()]).toEqual([null, ['a1']]);
  await open('/menu', [own]);
  await new Promise(done => { setTimeout(done, 20); });
  expect(pop()).toBeNull();
});

test('two kinds: each has a turn of its own, the oldest first; more of one kind are counted', async () => {
  await open('/menu', [other, { ...own, id: 'a2', text: 'A passkey was removed: Laptop.', at: '2026-12-20T09:02:00Z' }, own]);
  close(await says(/^A passkey was removed: Laptop\.20 Dec, 09:02 UK\. And 1 more\./));
  close(await says(/^The passkey reset was cancelled\./));
  expect(pop()).toBeNull();
  expect((kept() as string[]).sort()).toEqual(['a1', 'a2', 'o1']);
  // Only what is still told is remembered.
  const next = { ...own, id: 'a3', text: 'A passkey was removed: Tablet.' };
  await open('/menu', [next]);
  close(await says(/^A passkey was removed: Tablet/));
  expect(kept()).toEqual(['a3']);
});

test('one that only offers something lies over the screen and goes when its line has run out', () => {
  const gone = vi.fn();
  render(<Pop to="/learn" sign={null} title="Price" sub="Pentad Learn." gone={gone} />);
  // jsdom knows no animations, so React listens there for the older name.
  for (const name of ['animationend', 'webkitAnimationEnd']) fireEvent(pop()!.querySelector('.pop-line i')!, new Event(name, { bubbles: true }));
  expect([pop()!.classList.contains('waits'), gone.mock.calls.length]).toEqual([false, 1]);
});

test('a tap leads to Agents, where all of it stands', async () => {
  await open('/menu', [own]);
  fireEvent.click((await says(/^A passkey was removed/)).querySelector('a')!);
  expect([window.location.pathname, pop(), kept()]).toEqual(['/agents', null, ['a1']]);
});

test('a finger on it holds it; a swipe to the side puts it away, and a swipe up only one that lies over the screen', async () => {
  const drag = (to: [number, number]): void => {
    const card = pop()!;
    card.setPointerCapture = () => undefined;
    fireEvent.pointerDown(card, { clientX: 100, clientY: 40, pointerId: 1 });
    expect(card.className).toContain('held');
    fireEvent.pointerMove(card, { clientX: to[0], clientY: to[1], pointerId: 1 });
    fireEvent.pointerUp(card, { clientX: to[0], clientY: to[1], pointerId: 1 });
  };
  await open('/menu', [own]);
  await says(/^A passkey was removed/);
  drag([120, 45]);
  expect(pop()!.className).not.toContain('held');
  expect(pop()!.style.transform).toBe('');
  drag([200, 40]);
  expect(pop()).toBeNull();
  localStorage.clear();
  await open('/menu', [own]);
  await says(/^A passkey was removed/);
  drag([100, 5]); // the page is being scrolled, and nobody has read it yet
  expect([pop()!.style.transform, kept()]).toEqual(['', []]);
  cleanup();
  const gone = vi.fn();
  render(<Pop to="/learn" sign={null} title="Price" sub="Pentad Learn." gone={gone} />);
  drag([100, 5]);
  expect(gone).toHaveBeenCalledOnce();
});

test('what needs the Owner does not pop up and does not go: a running reset, and that there is no recovery code', async () => {
  const at = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();
  await open('/nowhere', [], { code: false, reset: { asked_at: at(-1), opens_at: at(23), closes_at: at(47) } });
  await screen.findByText('A passkey reset is running. Not you? Cancel it.');
  screen.getByText('You have no recovery code.');
  expect(pop()).toBeNull();
});
