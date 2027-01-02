// Broker and account (APP-244): each state has its words, and nothing on the page acts.
import { cleanup, render } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { BrokerPage } from '@pentad/shared/schemas';
import { demoBrokerPage } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { ACTS, openMore } from './open-more.ts';

const show = async (over: Partial<BrokerPage> = {}): Promise<string> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demoBrokerPage('paper'), ...over })));
  window.history.replaceState(null, '', '/account');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.querySelector('main')!.textContent;
};
beforeEach(() => { localStorage.clear(); });

test('APP-244: every state has words of its own, only one says that all is as it should be, and there is no button', async () => {
  const said = new Set<string>();
  for (const state of BrokerPage.shape.state.options) {
    const first = await show({ state });
    said.add(document.querySelector('[role="status"]')!.textContent);
    // What only the Owner can do is said without a tap.
    expect([state, /Look in Alpaca|until there are new ones|Change that at Alpaca/.test(first)]).toEqual([state, ['late', 'keys_refused', 'blocked', 'not_safe'].includes(state)]);
    openMore();
    const text = document.querySelector('main')!.textContent;
    expect([state, text.includes('as Pentad needs it')]).toEqual([state, state === 'ok']);
    expect(document.querySelectorAll(ACTS)).toHaveLength(0);
  }
  expect(said.size).toBe(BrokerPage.shape.state.options.length);
});

test('APP-244: what Alpaca did not say is not known, and live is said to be locked', async () => {
  const text = await show({ allows: null, buying_power_cents: null });
  expect(text.match(/Not known/g)).toHaveLength(5);
  expect(text).toContain('Live tradingLocked');
  localStorage.setItem('pentad:hide-amounts', '1');
  expect(await show()).not.toContain('$');
});
