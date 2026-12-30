// Closed positions (APP-231): what a row says of a loss, of one day, and of an outcome that nobody can tell.
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { ClosedPositions } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { LATER } from './screens.ts';

const its = LATER.find(s => s.id === '31-closed-positions')!;
const open = async (answer: ClosedPositions): Promise<(string | null)[][]> => {
  vi.mocked(fetch).mockImplementation(async url => new Response(JSON.stringify(url === '/api/closed-positions' ? answer : {}), { status: url === '/api/closed-positions' ? 200 : 404 }));
  window.history.replaceState(null, '', '/closed-positions');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('.dayrow')).not.toBeNull(); });
  return [...document.querySelectorAll('.dayrow')].map(e => [...['.act-text', '.sub', '.row-num'].map(c => e.querySelector(c)!.textContent), e.querySelector('a')!.getAttribute('href')]);
};

test('a loss, one of the same day, one that cannot be told and one bought in no record; a name that went without a word is named', async () => {
  const rows = await open(its.states['mixed'] as ClosedPositions);
  expect(rows).toEqual([
    ['KITE', '-4.69% · Held 23 days, from 30 Nov · 2 fills', '-$123.45', '/trades?name=KITE'],
    ['KITE', '0.00% · Bought the same day · 5 fills', '$0.00', '/trades?name=KITE'],
    ['KITE', 'Outcome not known · Held 21 days, from 30 Nov · 2 fills', '—', '/trades?name=KITE'],
    ['KITE', 'Outcome not known · Bought in no record · 1 fill', '—', '/trades?name=KITE'],
  ].map(r => r.map(c => c.replace(/^-|(?<= )-/, '−'))));
  screen.getByText('Nothing is held any more of HELX, and no record says how that came.');
  expect(document.querySelector('.row-num .neg')!.textContent).toBe('−$123.45');
});
test('a hidden outcome is hidden here, and the percentage is not', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  const [row] = await open(its.states['mixed'] as ClosedPositions);
  expect([row![1], row![2]]).toEqual(['−4.69% · Held 23 days, from 30 Nov · 2 fills', '••••']);
});
