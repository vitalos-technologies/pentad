import { cleanup } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { loadRest } from '../src/screens.tsx';

// Every screen's file is here, as it is on a phone some seconds after the app was opened. on-demand.test.tsx and the browser test look at the time before.
beforeAll(loadRest);

// The app's timer has a test of its own (now.test.tsx). In the others it rests, so that they count only what the screens ask.
vi.mock('../src/now.ts', async load => ({ ...(await load<object>()), start: () => undefined }));

beforeEach(() => {
  // TST-001: a test that reaches for the network without saying what comes back fails.
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('no test may call the network'); }));
  // A screen with prices opens a line of its own (live.ts). Here nobody ever answers on it; live.test.tsx has one that does.
  vi.stubGlobal('WebSocket', class { readyState = 0; close(): void { /* never open */ } });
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
