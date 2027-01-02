// Incident (APP-240): seen and over are two times, and "not known" is never told as over.
import { cleanup, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Incident, IncidentKind } from '@pentad/shared/schemas';
import { demoIncident } from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { ACTS } from './open-more.ts';

const show = async (over: Partial<Incident>): Promise<string> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demoIncident('paper'), ...over })));
  window.history.replaceState(null, '', '/incidents/demo');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.querySelector('main')!.textContent;
};
beforeEach(() => { localStorage.clear(); });
const values = (): (string | null)[] => [...document.querySelectorAll('.kv-row dd')].map(e => e.textContent);

test('APP-240: over, not over and not known are three things', async () => {
  expect(await show({})).toContain('It is over.');
  expect(values()).toEqual(['A missing stop-loss', 'MERI', '21 Dec, 15:04 UK', '21 Dec, 15:07 UK']);
  expect(document.querySelector('.strongline')!.textContent).toBe('MERI had no working stop-loss');
  expect(await show({ state: 'open', over_at: null })).toContain('It is not over.');
  expect(document.querySelector('.strongline')!.textContent).toBe('MERI has no working stop-loss');
  expect(values().at(-1)).toBe('Not yet');
  expect(await show({ state: 'unknown', over_at: null, steps: [] })).toContain('Its end is not known');
  expect(values().at(-1)).toBe('Not known');
});

test('APP-255: every kind, cause and step has words of its own, and nothing on it acts', async () => {
  const titles = new Set<string>(), causes = new Set<unknown>(), steps = new Set<string>();
  for (const kind of IncidentKind.options) { await show({ kind }); titles.add(document.querySelector('.strongline')!.textContent); expect(document.querySelectorAll(ACTS)).toHaveLength(0); }
  for (const cause of Incident.shape.cause.unwrap().options) { await show({ kind: 'stopped', cause }); causes.add(values()[0]); }
  const all = Incident.shape.steps.element.shape.what.options;
  for (const what of all) { await show({ steps: [{ at: '2026-12-21T15:04:00Z', what, name: null, order: null }] }); steps.add(document.querySelector('.ag-row')!.textContent); }
  expect([titles.size, causes.size, steps.size]).toEqual([IncidentKind.options.length, 6, all.length]);
});

test('APP-240: a step about an order opens it', async () => {
  await show({});
  expect(screen.getByRole('link', { name: /Alpaca took a new stop-loss/ }).getAttribute('href')).toBe('/orders/demo');
});
