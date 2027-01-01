// Nothing that waits stands still (the Owner, 31 Dec 2026; design/states.md): the mark turns on the blocks, and a ring in the button that was tapped.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';

const open = (path: string, reads: Record<string, object>): { answer: (r: Response) => void } => {
  const gate = { answer: ((): void => undefined) as (r: Response) => void };
  vi.mocked(fetch).mockImplementation((url, init) => {
    if (init?.method) return new Promise(done => { gate.answer = done; });
    const found = reads[url as string];
    return found ? Promise.resolve(new Response(JSON.stringify(found))) : url === path || url === `/api${path}` ? new Promise(() => undefined) : Promise.resolve(new Response('{}', { status: 404 }));
  });
  window.history.replaceState(null, '', path);
  render(<App />);
  return gate;
};
const turning = (): (string | null)[] => [...document.querySelectorAll('button[aria-busy="true"]')].map(b => b.textContent);

test('a screen that waits for its answer shows its blocks with the mark turning on them', async () => {
  open('/proposals', {});
  await waitFor(() => expect(document.querySelector('[aria-busy="true"] .sk')).not.toBeNull());
  expect(document.querySelectorAll('[aria-busy="true"] > .turning')).toHaveLength(1);
});

test('a ring turns in the button that was tapped, in no other, until the answer is here', async () => {
  const gate = open('/proposals', { '/api/proposals': demo.demoProposals('paper') });
  const approve = await screen.findByRole('button', { name: 'Approve paper trade' });
  expect(turning()).toEqual([]);
  fireEvent.click(approve);
  expect(turning()).toEqual(['Approve paper trade']);
  expect(screen.getByRole('button', { name: 'Skip' })).toHaveProperty('disabled', true);
  gate.answer(new Response(JSON.stringify({ error: { code: 'x', message: 'Not now.' } }), { status: 409 }));
  await screen.findByText('Not now.');
  expect(turning()).toEqual([]);
});
