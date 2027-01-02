// Reconciliation (APP-239): a match is said only of a comparison that finished and found nothing, and nothing on the page acts.
import { cleanup, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Reconciliation } from '@pentad/shared/schemas';
import { demoReconciliation } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { ACTS, openMore } from './open-more.ts';

const show = async (over: Partial<Reconciliation>): Promise<string> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demoReconciliation('paper'), ...over })));
  window.history.replaceState(null, '', '/reconciliation');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.querySelector('main')!.textContent;
};
beforeEach(() => { localStorage.clear(); });
const first = (): string => screen.getByRole('status').textContent;
const APART: Partial<Reconciliation> = { state: 'apart', rounds: 1, differences: [{ kind: 'cash', alpaca_cents: 999, pentad_cents: 1_000 }, { kind: 'holding', symbol: 'MERI', alpaca_qty: '41', pentad_qty: '40' }], orders: [{ id: 'o', symbol: 'NOVA', open_at: 'pentad' }] };

test('APP-239: "Everything matches" only when the last try finished and found nothing', async () => {
  await show({});
  expect(first()).toBe('Everything matches');
  for (const over of [{ failed_at: '2026-12-28T21:42:00Z' }, { state: 'accepted' }, { state: 'never', compared_at: null }, { state: 'never', compared_at: null, connected: false }, APART] as const) {
    expect(await show(over)).not.toContain('Everything matches');
  }
});

test('APP-239: every open difference has its line, and how often it was found', async () => {
  const once = await show(APART);
  for (const text of ['Cash: Alpaca has $0.01 less.', 'MERI: Alpaca has 1 share more.', 'NOVA: Alpaca does not list an order that Pentad has open.']) expect(once).toContain(text);
  const opened = (): string => { openMore(); return document.querySelector('main')!.textContent; };
  expect(opened()).toContain('That was found once.');
  expect(await show({ ...APART, rounds: 2, switch_on: true })).toContain('Trading is stopped'); // without a tap
  expect(opened()).toContain('That was found 2 times in a row.');
  expect(await show({ ...APART, rounds: 2 })).not.toContain('Trading is stopped');
  localStorage.setItem('pentad:hide-amounts', '1');
  expect(await show(APART)).not.toContain('$');
});

test('APP-239: a question leads to Order history, and there is no button here', async () => {
  await show({ ...APART, questions: [{ id: 'q', text: 'A trade in KITE was made outside Pentad.', at: '2026-12-28T18:05:00Z' }] });
  expect(screen.getByRole('link', { name: /KITE/ }).getAttribute('href')).toBe('/orders');
  expect(document.querySelectorAll(ACTS)).toHaveLength(0);
});
