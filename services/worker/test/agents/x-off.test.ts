// X is off (ADR-008, DAT-050): the Worker has no address at X, asks for no key of X, and says "in the news". The screens'
// half of the same sentence is the app's to test.
import { expect, test } from 'vitest';
import trading from '../../../../config/trading.json';
import * as prompts from '../../src/agents/prompts/v3.ts';
import { ENDPOINTS } from '../../src/providers/endpoints.ts';
import { SECRET_NAMES } from '../../src/env.ts';

const code = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
const X = /(?:^|\.)(?:x|twitter|twimg)\.com$|^t\.co$/;

test('X is switched off, with no money for it', () => {
  expect([trading.budgets.X_ENABLED, trading.budgets.X_DAILY_BUDGET_USD]).toEqual([false, 0]);
});

test('no request can go to X: no address of it is in the code', () => {
  const hosts = Object.values(code).flatMap(text => Array.from(text.matchAll(/https?:\/\/([^/'"`\s:?#)]+)/g), m => m[1]!.toLowerCase()));
  for (const url of Object.values(ENDPOINTS)) expect(hosts).toContain(new URL(url).host); // the search finds the ones there are
  expect(hosts.filter(h => X.test(h))).toEqual([]);
  expect(['x.com', 'api.x.com', 'api.twitter.com', 't.co'].every(h => X.test(h))).toBe(true);
  expect(X.test('www.sec.gov') || X.test('netflix.com')).toBe(false);
});

test('no key of X is asked for or read', () => {
  expect(SECRET_NAMES.filter(n => /^X_|TWITTER/.test(n))).toEqual([]);
  expect(Object.entries(code).filter(([, text]) => /\bX_BEARER|\bX_API|TWITTER/i.test(text)).map(([file]) => file)).toEqual([]);
});

test('no agent is told of X, and a verdict speaks of the news', () => {
  for (const text of [prompts.FUNDAMENTALS, prompts.SENTIMENT, prompts.MANAGER]) expect(text).not.toMatch(/\b(?:on|from) X\b|\bX posts?\b|tweet|Twitter/i);
  expect(code['../../src/agents/write.ts']!).toContain('in the news`');
  for (const file of ['write', 'research']) expect(code[`../../src/agents/${file}.ts`]!).not.toMatch(/ on X\b/);
});
