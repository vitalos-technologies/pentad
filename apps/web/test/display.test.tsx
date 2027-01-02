// Display and privacy (APP-246): what this device remembers, and that it holds on the other screens and at the next visit.
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { App } from '../src/app.tsx';
import { applyDisplay } from '../src/display.ts';
import { clearPhone, loadedAgain } from '../src/storage.ts';
import { openMore } from './open-more.ts';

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
  await screen.findByText('Check accuracy');
  openMore();
  expect(screen.getByText(/of them that Alpaca has not paid/).textContent).toContain('Pentad includes •••• of them');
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
  const css = files.join('\n').replace(/\/\*[^]*?\*\//g, ''), moves = [...css.matchAll(/([^{}]*)\{[^{}]*\b(?:transition|animation)(?:-[a-z]+)?\s*:(?!\s*none)[^{}]*\}/g)].map(m => m[1]!.trim());
  // Another one that moves is stopped in both places too, and then named here. `.turning` only comes into sight.
  expect(moves.filter(m => !m.startsWith(':root[data-less-motion]')).sort()).toEqual(['#splash', '#splash b', '#splash svg', '.built .bar i', '.drawer', '.fell', '.lcard', '.learn-paths summary .ic', '.learn-top .mark', '.lend .mark', '.ln-breath', '.ln-under', '.ln-way', ':is(.ln-way, .ln-under, .ln-late, .ln-dot, .ln-breath)', '.pop', '.pop-line i', '.pull.asks .ic', '.rose',
    ".ring, .btn[aria-busy='true']::before, .hit[aria-busy='true']::before, .set-val[aria-busy='true']::before", ".sk, .turning .ic, .pull.asks .ic, .ring, [aria-busy='true']::before, .toggle[aria-busy='true'] i", '.sk::after', ".toggle[aria-busy='true'] i", '.turning', '.turning .ic', '.wel-pic', 'html:has(:is(.keynews, .safe)) .pop:not(.waits)'].sort());
  const faint = '{ animation: faint 1.6s ease-in-out infinite !important; }', less = ':root[data-less-motion]';
  for (const own of [`${less} :is(.drawer, .wel-pic, #splash, #splash svg, #splash b, .lcard, .learn-top .mark, .lend .mark, .learn-paths summary .ic, .built .bar i, .ln-way, .ln-under, .ln-late, .ln-dot, .ln-breath, .rose, .fell) { animation: none; transition: none; }`, `${less} .pop { animation: none !important; }`,
    `${less} .pop-line i { animation-timing-function: steps(8); }`, `${less} .sk::after { display: none; }`, `${less} :is(.sk, .turning .ic, .pull.asks .ic, .ring, .toggle[aria-busy='true'] i) ${faint}`, `${less} :is(.btn, .hit, .set-val)[aria-busy='true']::before ${faint}`]) expect(css).toContain(own);
  for (const own of ['.drawer { animation: none; }', '.wel-pic { animation: none; }', '#splash, #splash :is(svg, b) { animation: none; transition: none; }', '.built .bar i { transition: none; }', '.lcard, .learn-top .mark, .lend .mark { animation: none; } .learn-paths summary .ic { transition: none; }',
    ':is(.ln-way, .ln-under, .ln-late, .ln-dot, .ln-breath) { animation: none; transition: none; }', ':is(.rose, .fell) { animation: none; }', 'html .pop { animation: none !important; } .pop-line i { animation-timing-function: steps(8); }', `.sk::after { display: none; } .sk, .turning .ic, .pull.asks .ic, .ring, [aria-busy='true']::before, .toggle[aria-busy='true'] i ${faint}`]) expect(css).toContain(`@media (prefers-reduced-motion: reduce) { ${own} }`);
  expect(css).not.toMatch(/(?<!over)scroll-behavior|behavior: 'smooth'|\.animate\(/);
});
test('a sign-out forgets larger rows and less motion, and keeps hidden amounts', () => {
  open('/preferences');
  for (const name of ['Hide amounts', 'Larger rows', 'Less motion']) fireEvent.click(choice(name));
  clearPhone();
  loadedAgain();
  applyDisplay();
  expect([larger(), document.documentElement.hasAttribute('data-less-motion'), localStorage.getItem('pentad:hide-amounts')]).toEqual([false, false, '1']);
});
test('the line says what a sign-out forgets, and where it is not installed the way to install stands there', () => {
  open('/preferences');
  expect(screen.queryByText(/Signing out forgets/)).toBeNull();
  openMore();
  expect(screen.getByText(/“Larger rows” and “Less motion” are switched off again\. Hidden amounts stay hidden/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'How to install Pentad' }).getAttribute('href')).toBe('/help/start/install');
});
