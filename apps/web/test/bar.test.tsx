// How high the bar at the top is, for the row that stays right under it (APP-313).
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { TabHeader } from '../src/components/shell.tsx';

const set = (): string => document.documentElement.style.getPropertyValue('--bar');
afterEach(() => { document.documentElement.style.removeProperty('--bar'); vi.unstubAllGlobals(); });

test('the bar says its height, and a word that comes after it has left the page neither breaks nor changes anything', () => {
  const told: (() => void)[] = [];
  let ended = 0;
  vi.stubGlobal('ResizeObserver', class { constructor(word: () => void) { told.push(word); } observe(): void { /* the word comes later, as in a browser */ } disconnect(): void { ended++; } });
  render(<TabHeader screen="01" mode="paper" />);
  const bar = document.querySelector<HTMLElement>('.topbar')!;
  let height = 47.5;
  bar.getBoundingClientRect = () => ({ height }) as DOMRect;
  told[0]!();
  expect(set()).toBe('47.5px');
  cleanup();
  height = 0;
  expect(() => { told[0]!(); }).not.toThrow();
  expect([set(), ended]).toEqual(['47.5px', 1]);
});
test('a browser without that sign keeps the usual height', () => {
  render(<TabHeader screen="01" mode="paper" />);
  expect(set()).toBe('');
});
