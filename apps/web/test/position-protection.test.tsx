// Position protection (APP-238): only a stop-loss that Alpaca shows is called confirmed, and what is not known is not called safe.
import { cleanup, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Protected, type Protection } from '@pentad/shared/schemas';
import { demoProtection } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { ACTS, openMore } from './open-more.ts';

const one = demoProtection('paper').holdings![0]!;
const show = async (over: Partial<Protection>): Promise<string> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demoProtection('paper'), ...over })));
  window.history.replaceState(null, '', '/protection');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.querySelector('main')!.textContent;
};
beforeEach(() => { localStorage.clear(); });

test('APP-238: each state at Alpaca has words of its own, and only a whole one is confirmed', async () => {
  const said = new Set<string>();
  for (const state of Protected.shape.broker.shape.state.options) for (const sent of [false, true]) {
    const text = await show({ holdings: [{ ...one, sent, broker: { state, covers: state === 'unknown' ? null : '4', stop: state === 'whole' || state === 'part' ? '170.20' : null } }] });
    expect([state, text.includes('Confirmed'), text.includes('Every holding has its stop-loss'), text.includes('without a full stop-loss')]).toEqual([state, state === 'whole', state === 'whole', state === 'none' || state === 'part']);
    expect([state, sent, text.includes('Sent, not confirmed')]).toEqual([state, sent, sent && state === 'none']);
    said.add(document.querySelector('.kv-row dd')!.textContent);
  }
  expect(said.size).toBe(Protected.shape.broker.shape.state.options.length + 1);
});

test('APP-238: the watch says yes only while it is on', async () => {
  const said = new Set<string>();
  for (const state of Protected.shape.watch.shape.state.options) {
    await show({ holdings: [{ ...one, watch: { ...one.watch, state } }] });
    const text = document.querySelectorAll('.kv-row dd')[1]!.textContent;
    expect([state, text.startsWith('Yes')]).toEqual([state, state === 'on']);
    said.add(text);
  }
  expect(said.size).toBe(Protected.shape.watch.shape.state.options.length);
});

test('APP-238: not read, not connected and nothing held are three things, and nothing on it acts', async () => {
  expect(await show({ holdings: null })).toContain('Holdings not read. Look in Alpaca\u2019s own app.');
  expect(await show({ connected: false, holdings: null })).toContain('Alpaca is not connected');
  expect(await show({ holdings: [] })).toContain('Nothing is held');
  await show({});
  expect(document.querySelectorAll(ACTS)).toHaveLength(0);
  expect(screen.getByRole('link', { name: 'MERI' }).getAttribute('href')).toBe('/portfolio/MERI');
});

test('APP-021: a holding without a stop-loss and the price of a sale are said without a tap; how long a stop-loss lasts is behind the "i"', async () => {
  const text = await show({ holdings: [{ ...one, broker: { state: 'none', covers: '0', stop: null } }] });
  for (const says of ['1 of 1 holding without a full stop-loss', 'None', 'The sale can be at a lower price.']) expect(text).toContain(says);
  expect(text).not.toContain('after each close');
  openMore();
  expect(document.querySelector('main')!.textContent).toContain('your shares have no stop-loss until it runs again');
});
