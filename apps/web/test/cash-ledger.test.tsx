// Cash ledger (APP-224): every kind has its words, what isn't known is said, and the eye hides every amount.
import { cleanup, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { CashWhat, type Cash } from '@pentad/shared/schemas';
import { demoCash } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';

const show = async (over: Partial<Cash> = {}): Promise<string> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demoCash('paper'), ...over })));
  window.history.replaceState(null, '', '/cash');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.querySelector('main')!.textContent;
};
beforeEach(() => { localStorage.clear(); });
const one = demoCash('paper').items[0]!;

test('APP-224: the sample adds up from its start to the cash of Portfolio', () => {
  const { items, start, by_records_cents: end } = demoCash('paper');
  expect(items.reduce((sum, i) => sum + i.amount_cents, start!.cents)).toBe(end);
  expect(items[0]!.after_cents).toBe(end);
});

test('APP-224: each kind of line has words of its own', async () => {
  const said = new Set<string>();
  for (const what of CashWhat.options) { await show({ items: [{ ...one, what }] }); said.add(document.querySelector('.act-text')!.textContent); }
  expect(said.size).toBe(CashWhat.options.length);
});

test('APP-224: not known is said, never a zero; two figures that are apart lead to Reconciliation', async () => {
  const text = await show({ at_alpaca_cents: null, reserved_cents: null, buying_power_cents: null });
  expect(text.match(/Not known/g)).toHaveLength(3);
  expect(screen.queryByRole('link', { name: 'Reconciliation' })).toBeNull();
  await show({ at_alpaca_cents: 1 });
  expect(screen.getByRole('link', { name: 'Reconciliation' }).getAttribute('href')).toBe('/reconciliation');
});

test('APP-015: with the eye shut no amount is left', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  expect(await show()).not.toContain('$');
});

test('APP-021: two figures that are apart are said without a tap, and why that can be is behind the "i"', async () => {
  const text = await show({ at_alpaca_cents: 1 });
  expect(text).toContain('The two are not the same');
  expect(text).not.toContain('at the end of the day');
  openMore();
  expect(document.querySelector('main')!.textContent).toContain('at the end of the day');
});
