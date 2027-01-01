// The notice that comes over the screen and goes by itself, as a phone's own do (ADR-018, section 2).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { demoPasskeys } from '@pentad/shared/demo';
import type { Passkeys } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';

const own = { id: 'a1', kind: 'removed', text: 'A passkey was removed: Phone.', at: '2026-12-20T09:00:00Z' } as const;
const other = { id: 'o1', kind: 'other', text: 'The passkey reset was cancelled.', at: '2026-12-20T09:05:00Z' } as const;
const code = { id: 'c1', kind: 'code', text: 'Your recovery code is in force.', at: '2026-12-20T09:05:00Z' } as const;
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
/** The line has run out. jsdom knows no animations, so React listens there for the older name. */
const ranOut = (card: HTMLElement): void => { const line = card.querySelector('.pop-line i')!; for (const name of ['animationend', 'webkitAnimationEnd']) fireEvent(line, new Event(name, { bubbles: true })); };
const kept = (): unknown => JSON.parse(localStorage.getItem('pentad:told') ?? '[]');

test('it comes on any screen, leaves when its line has run out, and does not come again', async () => {
  await open('/nowhere', [own]);
  const card = await says(/^A passkey was removed: Phone\.20 Dec, 09:00 UK\. Not you\? Tap here\.$/);
  expect(card.closest('[aria-live="polite"]')).not.toBeNull();
  expect(kept()).toEqual([]); // the app closed at this moment: it is told again
  ranOut(card);
  expect([pop(), kept()]).toEqual([null, ['a1']]);
  await open('/menu', [own]);
  await new Promise(done => { setTimeout(done, 20); });
  expect(pop()).toBeNull();
});

test('two kinds: each has a turn of its own, the oldest first; more of one kind are counted', async () => {
  await open('/menu', [other, { ...own, id: 'a2', text: 'A passkey was removed: Laptop.', at: '2026-12-20T09:02:00Z' }, own]);
  fireEvent.click((await says(/^A passkey was removed: Laptop\.20 Dec, 09:02 UK\. And 1 more\./)).querySelector('.pop-x')!);
  ranOut(await says(/^The passkey reset was cancelled\./));
  expect(pop()).toBeNull();
  expect((kept() as string[]).sort()).toEqual(['a1', 'a2', 'o1']);
  // Only what is still told is remembered.
  const next = { ...own, id: 'a3', text: 'A passkey was removed: Tablet.' };
  await open('/menu', [next]);
  fireEvent.click((await says(/^A passkey was removed: Tablet/)).querySelector('.pop-x')!);
  expect(kept()).toEqual(['a3']);
});

test('a new passkey and a new recovery code have no line: they wait until they are touched', async () => {
  for (const [notice, words] of [[{ ...own, kind: 'added', text: 'A passkey was added: Phone.' }, /^A passkey was added/], [code, /^Your recovery code/]] as const) {
    localStorage.clear();
    await open('/menu', [notice]);
    const card = await says(words);
    expect(card.querySelector('.pop-line')).toBeNull();
    fireEvent.click(card.querySelector('.pop-x')!);
    expect([pop(), kept()]).toEqual([null, [notice.id]]);
  }
});

test('a tap leads to Agents, where all of it stands', async () => {
  await open('/menu', [own]);
  fireEvent.click((await says(/^A passkey was removed/)).querySelector('a')!);
  expect([window.location.pathname, pop(), kept()]).toEqual(['/agents', null, ['a1']]);
});

test('a finger on it holds the line; a swipe up or to the side puts it away, a small move does not', async () => {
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
  drag([100, 5]);
  expect(pop()).toBeNull();
});

test('what needs the Owner does not pop up and does not go: a running reset, and that there is no recovery code', async () => {
  const at = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();
  await open('/nowhere', [], { code: false, reset: { asked_at: at(-1), opens_at: at(23), closes_at: at(47) } });
  await screen.findByText('A passkey reset is running. Not you? Cancel it.');
  screen.getByText('You have no recovery code.');
  expect(pop()).toBeNull();
});
