// Figures stand only under the choice they belong to, however late their answer comes.
import { routeFor } from '../src/routes.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Period, ScoreRange } from '@pentad/shared/schemas';
import { again } from '../src/api.ts';
import { App } from '../src/app.tsx';

const SCREENS = [
  { path: '/scorecard', choice: 'range', body: (v: string) => demo.demoScorecard('paper', v as ScoreRange), figure: '24 of 42 calls correct', choose: () => { fireEvent.click(screen.getByRole('button', { name: '30 days' })); }, chosen: '30' },
  { path: '/discover', choice: 'period', body: (v: string) => demo.demoDiscover('paper', v as Period), figure: '$412.60', choose: () => { fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'month' } }); }, chosen: 'month' },
  { path: '/news', choice: 'tab', body: (v: string) => demo.demoNews('paper', v), figure: 'Exchanges agree on one format for proof of reserves', choose: () => { fireEvent.click(screen.getByRole('button', { name: 'Crypto' })); }, chosen: 'crypto' },
  { path: '/profit-loss', choice: 'range', body: (v: string) => demo.demoProfitLoss('paper', v as ScoreRange), figure: 'Gains made by selling', choose: () => { fireEvent.click(screen.getByRole('button', { name: '30 days' })); }, chosen: '30' },
  { path: '/analytics', choice: 'range', body: (v: string) => demo.demoPerformance('paper', v as ScoreRange), figure: 'What the trades earned', choose: () => { fireEvent.click(screen.getByRole('button', { name: '30 days' })); }, chosen: '30' },
] as const;

/** The first choice is answered at once; every answer about another waits until it is let go. */
const open = async ({ path, choice, body, figure }: typeof SCREENS[number]): Promise<((failed?: boolean) => void)[]> => {
  const late: ((failed?: boolean) => void)[] = [];
  let first: string | null = null;
  vi.mocked(fetch).mockImplementation(async input => {
    const url = new URL(input as string, 'http://x'), value = url.searchParams.get(choice);
    if (value === null) return new Response('{}', { status: 404 });
    first ??= value;
    if (value !== first) { const failed = await new Promise<boolean | undefined>(go => { late.push(go); }); if (failed) return new Response('{}', { status: 500 }); }
    return new Response(JSON.stringify(body(value)));
  });
  window.history.replaceState(null, '', path);
  render(<App />);
  await screen.findAllByText(figure);
  return late;
};
const busy = (): boolean => document.querySelector('[aria-busy]') !== null;

test.each(SCREENS)('$path: after another $choice is chosen, no figure of the one before stands under it', async s => {
  const late = await open(s);
  s.choose();
  await vi.waitFor(() => expect(late).toHaveLength(1));
  expect([screen.queryAllByText(s.figure).length, busy()]).toEqual([0, true]);
  expect(document.querySelector('.sector')).toBeNull(); // Discover's sectors move with the period as well
  late[0]!();
  await screen.findAllByText(s.figure);
  expect(busy()).toBe(false);
});

test.each(SCREENS)('$path: when the answer to the new $choice fails, it says so and shows no figure', async s => {
  const late = await open(s);
  s.choose();
  await vi.waitFor(() => expect(late).toHaveLength(1));
  late[0]!(true);
  await screen.findByText(`${routeFor(s.path)!.name} could not load`);
  expect(screen.queryAllByText(s.figure)).toHaveLength(0);
});

test.each(SCREENS)('$path: the app reading by itself meanwhile, and answered first, brings the new $choice and holds nothing back', async s => {
  const late = await open(s);
  s.choose();
  await vi.waitFor(() => expect(late).toHaveLength(1));
  void again('self');
  await vi.waitFor(() => expect(late).toHaveLength(2));
  late[1]!();
  await screen.findAllByText(s.figure);
  late[0]!();
  await new Promise(done => { setTimeout(done); });
  expect([busy(), screen.queryByText('This has changed.')]).toEqual([false, null]);
  cleanup();
});

test.each(SCREENS)('$path: the app reading by itself meanwhile fails first, and the answer to the tap still comes', async s => {
  const late = await open(s);
  s.choose();
  await vi.waitFor(() => expect(late).toHaveLength(1));
  void again('self');
  await vi.waitFor(() => expect(late).toHaveLength(2));
  late[1]!(true);
  await screen.findByText(`${routeFor(s.path)!.name} could not load`);
  late[0]!();
  await screen.findAllByText(s.figure);
  expect(screen.queryByText(`${routeFor(s.path)!.name} could not load`)).toBeNull();
});
