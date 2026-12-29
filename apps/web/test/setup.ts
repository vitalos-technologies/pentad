import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

beforeEach(() => {
  // TST-001: a test that reaches for the network without saying what comes back fails.
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('no test may call the network'); }));
  vi.stubGlobal('scrollTo', vi.fn());
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
