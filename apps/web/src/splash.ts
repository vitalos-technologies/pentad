// The first thing on the screen while Pentad opens (APP-257). It is part of the page itself, so it is there before the app is.
/** From the start of the page: long enough to be seen, short enough not to be waited for. Today is asked for and drawn beneath it meanwhile. */
const SHOWN_MS = 700;

export function endSplash(): void {
  const splash = document.getElementById('splash');
  if (!splash) return;
  const [how] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  // Only where Pentad is opened: not on a reload, and not for whoever comes from a message to something of its own.
  if (window.location.pathname !== '/' || how?.type !== 'navigate') { splash.remove(); return; }
  setTimeout(() => {
    splash.classList.add('gone');
    setTimeout(() => splash.remove(), 250);
  }, Math.max(0, SHOWN_MS - performance.now()));
}
