// Display and privacy (APP-246): what this device remembers, and that it holds on the other screens and at the next visit.
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { applyDisplay } from '../src/display.ts';

const open = (path: string): void => { cleanup(); window.history.replaceState(null, '', path); render(<App />); };
const choice = (name: string): HTMLElement => screen.getByRole('switch', { name });
const larger = (): boolean => document.documentElement.hasAttribute('data-larger-rows');
afterEach(() => { document.documentElement.removeAttribute('data-larger-rows'); document.documentElement.removeAttribute('data-less-motion'); });

test('amounts hidden here are hidden on the other screens and at the next visit, and shown again when turned off', async () => {
  vi.mocked(fetch).mockImplementation(async url => new Response(JSON.stringify(url === '/api/portfolio' ? demo.demoPortfolio('paper') : {}), { status: url === '/api/portfolio' ? 200 : 404 }));
  open('/preferences');
  expect(choice('Hide amounts').getAttribute('aria-checked')).toBe('false');
  fireEvent.click(choice('Hide amounts'));
  open('/portfolio');
  expect((await screen.findAllByText('••••')).length).toBeGreaterThan(2);
  expect(document.body.textContent).not.toContain('$102,420');
  open('/preferences');
  fireEvent.click(choice('Hide amounts'));
  open('/portfolio');
  await screen.findByText('$102,420.00');
});
test('the dividends on Scorecard are the Owner\'s money too', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...demo.demoScorecard('paper', 'all'), dividends_added_cents: 2_000 })));
  open('/scorecard');
  expect((await screen.findByText(/of dividends that Alpaca has not paid/)).textContent).toContain('Pentad includes •••• of dividends');
});
test('larger rows are there at once, and at the next start before anything is drawn', () => {
  open('/preferences');
  fireEvent.click(choice('Larger rows'));
  expect([larger(), choice('Larger rows').getAttribute('aria-checked')]).toEqual([true, 'true']);
  document.documentElement.removeAttribute('data-larger-rows');
  applyDisplay();
  expect(larger()).toBe(true);
  open('/preferences');
  fireEvent.click(choice('Larger rows'));
  expect(larger()).toBe(false);
});
test('a phone that refuses storage still shows the choice, and nothing breaks', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('no'); });
  open('/preferences');
  fireEvent.click(choice('Larger rows'));
  expect(larger()).toBe(true);
  vi.restoreAllMocks();
});
test('less motion stops all that moves, and so does the setting of the phone', () => {
  open('/preferences');
  fireEvent.click(choice('Less motion'));
  document.documentElement.removeAttribute('data-less-motion');
  applyDisplay();
  expect([document.documentElement.hasAttribute('data-less-motion'), larger()]).toEqual([true, false]);
  open('/preferences');
  fireEvent.click(choice('Less motion'));
  expect(document.documentElement.hasAttribute('data-less-motion')).toBe(false);

  const src = path.join(import.meta.dirname, '../src'), files = (fs.readdirSync(src, { recursive: true }) as string[]).filter(f => /\.(css|tsx?)$/.test(f)).map(f => fs.readFileSync(path.join(src, f), 'utf8'));
  const css = files.join('\n'), moves = [...css.matchAll(/([^{}]*)\{[^{}]*\b(?:transition|animation)(?:-[a-z]+)?\s*:(?!\s*none)[^{}]*\}/g)].map(m => m[1]!.trim());
  expect(moves).toEqual(['.drawer']); // another one that moves is stopped in both places too, and then named here
  expect(css).toContain(':root[data-less-motion] .drawer { animation: none; }');
  expect(css).toContain('@media (prefers-reduced-motion: reduce) { .drawer { animation: none; } }');
  expect(css).not.toMatch(/(?<!over)scroll-behavior|behavior: 'smooth'|\.animate\(/);
});
