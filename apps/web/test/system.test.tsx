// System health (APP-247): each part by itself, and nothing that is not known looks well.
import { render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { demoSystem } from '@pentad/shared/demo';
import type { System } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { ACTS, openMore } from './open-more.ts';

const open = async (parts: System['parts']): Promise<HTMLElement[]> => {
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demoSystem('paper'), sample: false, parts })));
  window.history.replaceState(null, '', '/system');
  render(<App />);
  await screen.findByText('Each part by itself');
  return within(document.querySelector('ul')!).getAllByRole('listitem');
};
const all = demoSystem('paper').parts, part = (k: number, state: System['parts'][number]['state'], last: string | null): System['parts'][number] => ({ ...all[k]!, state, last_good_at: last });

test('five parts, each with its own state in a word, its last success, and the way to where more of it stands', async () => {
  const rows = await open([part(0, 'ok', '2026-12-28T21:40:00Z'), part(1, 'bad', '2026-12-27T21:40:00Z'), part(2, 'late', '2026-12-28T20:00:00Z'), part(3, 'unknown', null), part(4, 'off', null)]);
  expect(rows.map(r => [r.querySelector('b')!.textContent, r.querySelector('.sys-top span')!.textContent, r.querySelector('.sub')!.textContent, r.querySelector('a')!.getAttribute('href')])).toEqual([
    ['Prices', 'Working', 'Last success today, 21:40 UK', '/runs/latest'], ['Research', 'Not working', 'Last success 27 Dec, 21:40 UK', '/runs/latest'], ['Broker', 'Overdue', 'Last success today, 20:00 UK', '/account'],
    ['Match with Alpaca', 'Not known', 'No success yet', '/reconciliation'], ['Notifications', 'Not in use', 'No phone gets them yet.', '/notifications'],
  ]);
  expect(rows.map(r => r.querySelector('.c-mint') !== null)).toEqual([true, false, false, false, false]);
});
test('it says what "Working" does not promise, and has no button that does anything', async () => {
  await open([...all]);
  expect(screen.queryByText(/It says nothing about the next one/)).toBeNull();
  openMore();
  expect(screen.getByText(/It says nothing about the next one/)).toBeTruthy();
  expect(document.querySelectorAll(ACTS)).toHaveLength(0);
});
