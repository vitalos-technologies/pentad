// Risk dashboard (APP-237): each reason has its sentence and its way, and what is not known is never a figure.
import { cleanup, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { NoBuys, type Risk } from '@pentad/shared/schemas';
import { demoRisk } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { ACTS, openMore } from './open-more.ts';

const show = async (over: Partial<Risk> = {}): Promise<string> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demoRisk('paper'), ...over })));
  window.history.replaceState(null, '', '/risk');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.querySelector('main')!.textContent;
};
beforeEach(() => { localStorage.clear(); });

test('APP-237: each thing that stops a buy has a sentence of its own and leads somewhere, but for what could not be read', async () => {
  const said = new Set<string>();
  for (const why of NoBuys.options) {
    const text = await show({ buying: { state: 'stopped', reasons: [{ why, names: ['MERI'] }] } });
    expect([why, text.includes('No buy passes now'), text.includes('Buying is open')]).toEqual([why, true, false]);
    const row = document.querySelector('.ag-row')!;
    said.add(row.textContent);
    expect([why, row.getAttribute('href') !== null]).toEqual([why, why !== 'unread']);
  }
  expect(said.size).toBe(NoBuys.options.length);
});

test('APP-021: why no buy passes stands there without a tap; what explains is behind the "i"', async () => {
  const text = await show({ buying: { state: 'stopped', reasons: [{ why: 'switch_on', names: [] }, { why: 'no_stop', names: ['MERI'] }] }, read_at: null });
  for (const says of ['No buy passes now', 'Trading is stopped.', 'No working stop-loss: MERI.', 'Not read from Alpaca']) expect(text).toContain(says);
  expect(text).not.toContain('no agent can change them');
  openMore();
  expect(document.querySelector('main')!.textContent).toContain('no agent can change them');
});

test('APP-237: what is not known reads "Not known", never a zero', async () => {
  const text = await show({ read_at: null, position: { limit_bps: 1000, largest: null }, daily_loss: { limit_bps: 200, used: null, stopped: null }, new_trades: { limit: 3, used: null }, cash: null, buying: { state: 'stopped', reasons: [{ why: 'unread', names: [] }] } });
  expect(text.match(/Not known/g)).toHaveLength(5);
  expect(text).not.toMatch(/\$|0 of|0%/);
});

test('APP-237: it stops nothing itself: one link leads to the button, and there is no button here', async () => {
  await show();
  expect(screen.getByRole('link', { name: /Stop all trading/ }).getAttribute('href')).toBe('/agents#stop');
  expect(document.querySelectorAll(ACTS)).toHaveLength(0);
});

test('APP-015: with the eye shut the money is hidden and the percentages stay', async () => {
  expect(await show()).toContain('$84,442.20');
  localStorage.setItem('pentad:hide-amounts', '1');
  const text = await show();
  expect(text).not.toContain('$');
  expect(text).toContain('MERI 7.66% of 10%');
});

test('APP-237: what stops buying and a loss at its limit are coral; a loss under it is not', async () => {
  const look = async (used: string | null, stopped: boolean | null): Promise<string | null> => { await show({ daily_loss: { limit_bps: 200, used, stopped } }); return [...document.querySelectorAll('.kv-row')].find(r => r.textContent.startsWith('Loss today'))!.querySelector('dd')!.getAttribute('class'); }; // no class at all is white
  expect([await look('1.9%', false), await look('2.0%', false), await look('0.3%', true), await look(null, null)]).toEqual([null, 'c-coral', 'c-coral', null]);
  await show();
  expect(document.querySelector('.short')!.className).not.toContain('c-coral');
  await show({ buying: { state: 'stopped', reasons: [{ why: 'switch_on', names: [] }] } });
  expect(document.querySelector('.short')!.className).toContain('c-coral');
});
