// The screens' half of DAT-050: with X off, no screen fed from real data names X (ADR-008). The sample does, as the mockup
// does, so every answer here is the sample's with what a verdict says when X is off.
import { render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';
import { ALL, SCREENS } from './screens.ts';

const X = /\bX\b|twitter|tweet/i;
const words = (v: unknown): unknown => JSON.parse(JSON.stringify(v).replaceAll(' on X', ' in the news'));
const xOff = (body: object): object => ({ ...(words(body) as object), sample: false, ...('x_on' in body && { x_on: false }) });
const show = async (path: string, body: object): Promise<string> => {
  document.body.innerHTML = '';
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(body)));
  window.history.replaceState(null, '', path);
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  openMore(); // what stands behind an "i" counts too
  return `${document.body.textContent} ${[...document.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label')).join(' ')}`;
};

test.each(ALL)('$id names X nowhere, in any of its states', async ({ path, answer, states }) => {
  expect(await show(path, xOff(answer))).not.toMatch(X);
  for (const [name, body] of Object.entries(states)) expect(await show(path, xOff(body)), name).not.toMatch(X);
});

test('the three sentences that follow the source', async () => {
  const of = (id: string) => SCREENS.find(s => s.id === id)!;
  const agents = of('13-agents'), proposals = of('15-proposals');
  const text = await show(agents.path, xOff(agents.answer));
  expect(text).toContain('Sentiment reads the news and weighs what speaks for and against.');
  expect(text).toContain('AI budget');
  expect(await show(proposals.path, xOff(proposals.answer))).toContain('62% bullish in the news');
  expect(await show(agents.path, agents.answer)).toMatch(X); // the search does find it
});

test('with X on the three read as in the mockup', async () => {
  const of = (id: string) => SCREENS.find(s => s.id === id)!;
  const agents = await show(of('13-agents').path, of('13-agents').answer);
  expect(agents).toContain('Sentiment reads posts on X and weighs what speaks for and against.');
  expect(agents).toMatch(/X data budget\$2\/day/);
  expect(agents).not.toMatch(/AI budget|reads the news/);
  expect(await show(of('15-proposals').path, of('15-proposals').answer)).toContain('62% bullish on X');
});
