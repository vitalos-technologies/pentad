import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

beforeEach(() => {
  // TST-001: a test that reaches for the network without saying what comes back fails.
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('no test may call the network'); }));
  vi.stubGlobal('scrollTo', vi.fn());
  // jsdom has neither of these.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  // What the test left on its way ends in the test: a change that is answered in the next one would ask there for reads that it did not cause.
  await new Promise(done => { setTimeout(done); });
  vi.unstubAllGlobals();
});
