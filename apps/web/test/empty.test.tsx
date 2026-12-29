// APP-007: each screen's empty line is the one in its spec (design/screens), word for word. What a screen says of a part that is
// missing has its test beside the screen's others.
import { cleanup, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { App } from '../src/app.tsx';
import { SCREENS } from './screens.ts';

const specs = import.meta.glob<string>('../../../design/screens/*.md', { query: '?raw', import: 'default', eager: true });
const NOON = { as_of: '2026-12-28T12:00:00Z' };
const LINES: readonly (readonly [id: string, line: string])[] = [
  ['01-today', 'The first run is tonight at 21:15 UK.'], ['01-today', 'Pin up to five names from Discover.'],
  ['03-portfolio', 'All cash'], ['03-portfolio', 'Nothing held yet. Approved proposals appear here once they fill.'],
  ['06-watchlist', 'Add a name'], ['07-market-news', 'No news for these names in the last three days.'], ['08-calendar', 'Nothing scheduled this week for your names.'],
  ['12-notifications', 'Nothing yet. Proposals, fills and alerts appear here.'], ['14-daily-run', 'The first run is tonight at 21:15 UK.'],
  ['15-proposals', 'Nothing to review. The next run is tonight at 21:15 UK.'], ['19-order-history', 'No orders yet.'], ['20-scorecard', 'The paper trial has not started.'],
];
const show = (id: string, over: object): void => {
  cleanup();
  const s = SCREENS.find(x => x.id === id)!;
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ ...s.states.empty, ...over })));
  window.history.replaceState(null, '', s.path);
  render(<App />);
};

test.each(LINES)('%s: "%s"', async (id, line) => {
  const empty = /- \*\*Empty:\*\* (.*)/.exec(specs[`../../../design/screens/${id}.md`]!)![1];
  expect(empty).toContain(`"${line}"`);
  show(id, NOON);
  expect((await screen.findAllByText(line)).length).toBeGreaterThan(0);
});

test('from 21:15 in London the next run is tomorrow\'s, in winter and in summer', async () => {
  for (const [id, before] of [['01-today', 'The first run is '], ['14-daily-run', 'The first run is '], ['15-proposals', 'Nothing to review. The next run is ']] as const) {
    for (const [as_of, day] of [['2026-12-28T21:14:59Z', 'tonight'], ['2026-12-28T21:15:00Z', 'tomorrow'], ['2027-07-01T20:14:59Z', 'tonight'], ['2027-07-01T20:15:00Z', 'tomorrow']]) {
      show(id, { as_of });
      await screen.findByText(`${before}${day} at 21:15 UK.`);
    }
  }
});

test('live mode says that "the trial" has not started', async () => {
  show('20-scorecard', { mode: 'live' });
  await screen.findByText('The trial has not started.');
});
