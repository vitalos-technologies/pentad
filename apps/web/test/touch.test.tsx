// What a finger does that goes across or down the whole screen: it draws the menu in (APP-016) and asks the page anew (APP-310).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';

let asked: string[] = [], hold: Promise<void> | null = null, value = 10_000_000, down = false;
beforeEach(() => {
  asked = []; hold = null; value = 10_000_000; down = false; window.history.replaceState(null, '', '/');
  vi.mocked(fetch).mockImplementation(async input => {
    const path = (input as string).split('?')[0]!, today = demo.demoToday('paper');
    asked.push(path);
    if (path !== '/api/today') return new Response(path === '/api/menu' ? JSON.stringify(demo.demoMenu('paper')) : '{}', { status: path === '/api/menu' ? 200 : 404 });
    await hold;
    if (down) throw new TypeError('no answer');
    return new Response(JSON.stringify({ ...today, portfolio: { ...today.portfolio, value_cents: value } }));
  });
});
type Point = readonly [x: number, y: number];
/** One finger, from place to place. */
const stroke = (on: Element, ...points: readonly Point[]): void => {
  const at = ([clientX, clientY]: Point): { touches: { clientX: number; clientY: number }[] } => ({ touches: [{ clientX, clientY }] });
  fireEvent.touchStart(on, at(points[0]!));
  for (const p of points.slice(1)) fireEvent.touchMove(on, at(p));
  fireEvent.touchEnd(on, { touches: [] });
};
const figure = (): string => document.querySelector('.hero')!.textContent, menu = (): boolean => screen.queryByRole('dialog', { name: 'Menu' }) !== null;
const today = async (): Promise<HTMLElement> => { render(<App />); await screen.findByText('$100,000'); return document.querySelector<HTMLElement>('.content')!; };

test('APP-016: a finger from the left half to the right draws the menu in, and one to the left closes it', async () => {
  const page = await today();
  for (const [why, ...points] of [
    ['too short', [20, 300], [60, 300]], ['a scroll', [20, 300], [60, 340], [100, 420]], ['from the right half', [700, 300], [900, 300]], ['to the left', [300, 300], [200, 300]],
  ] as [string, ...Point[]][]) { stroke(page, ...points); expect(menu(), why).toBe(false); }
  const chart = document.querySelector('.finger')!; stroke(chart, [20, 300], [60, 300], [140, 300]); expect(menu(), 'it reads the chart').toBe(false);
  stroke(page, [20, 300], [60, 302], [140, 306]);
  await screen.findByRole('dialog', { name: 'Menu' });
  // The last move of the stroke before can come with the next one (Chrome): it counts for neither.
  const menuOf = screen.getByRole('dialog', { name: 'Menu' }), late = new Event('touchmove', { bubbles: true });
  fireEvent.touchStart(menuOf, { touches: [{ clientX: 250, clientY: 300 }] });
  Object.defineProperties(late, { timeStamp: { value: -1 }, touches: { value: [{ clientX: 140, clientY: 640 }] } }); act(() => { menuOf.dispatchEvent(late); });
  fireEvent.touchMove(menuOf, { touches: [{ clientX: 200, clientY: 302 }] }); fireEvent.touchMove(menuOf, { touches: [{ clientX: 120, clientY: 306 }] }); fireEvent.touchEnd(menuOf, { touches: [] });
  await vi.waitFor(() => expect(menu()).toBe(false));
});

test('APP-310: drawn down from the top, the page asks anew and keeps its figures until the new ones are here', async () => {
  const page = await today(), before = (): number => asked.filter(a => a === '/api/today').length, n = before();
  stroke(page, [200, 100], [200, 140], [200, 160]); expect(before(), 'not far enough').toBe(n);
  stroke(page, [200, 100], [240, 130], [420, 300]); expect(before(), 'across').toBe(n);
  let go = (): void => {}; hold = new Promise(done => { go = done; }); value = 10_100_000;
  stroke(page, [200, 100], [200, 180], [200, 320]);
  await vi.waitFor(() => expect(before()).toBe(n + 1));
  expect([figure(), document.querySelectorAll('.sk').length, screen.getByLabelText('Refreshing')]).toMatchObject(['$100,000', 0, {}]);
  stroke(page, [200, 100], [200, 180], [200, 320]); expect(before(), 'one at a time').toBe(n + 1);
  await act(async () => { go(); });
  await screen.findByText('$101,000');
  await vi.waitFor(() => expect(screen.queryByLabelText('Refreshing')).toBeNull());
});

test('APP-310: not from further down the page, nor under the open menu; without an answer the page says that its figures are saved ones', async () => {
  const page = await today(), n = asked.length, pull = (): void => stroke(page, [200, 100], [200, 180], [200, 320]);
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(40); pull(); expect(asked.length).toBe(n);
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(0);
  fireEvent.click(screen.getByRole('button', { name: 'Menu' })); await screen.findByRole('dialog', { name: 'Menu' });
  const m = asked.filter(a => a === '/api/today').length; pull(); expect(asked.filter(a => a === '/api/today').length).toBe(m);
  cleanup(); window.history.replaceState(null, '', '/');
  const again = await today(); down = true;
  stroke(again, [200, 100], [200, 180], [200, 320]);
  await screen.findByText(/Saved today/);
  expect(figure()).toBe('$100,000');
});

test('APP-308: while the balance is on its way a block stands in its place, and no dash', async () => {
  vi.mocked(fetch).mockImplementation(input => {
    const t = demo.demoToday('paper');
    if (input === '/api/today') return Promise.resolve(new Response(JSON.stringify({ ...t, sample: false, portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null, last_day: null }, equity: { days: [], pentad_cents: [], benchmark_cents: [] } })));
    return input === '/api/paper-balance' ? new Promise(() => {}) : Promise.resolve(new Response('{}', { status: 404 }));
  });
  render(<App />);
  const block = await screen.findByLabelText('Loading your balance');
  expect([block.querySelectorAll('.sk').length, document.querySelector('.hero'), document.querySelector('.pv')!.textContent.includes('—')]).toEqual([2, null, false]);
});
