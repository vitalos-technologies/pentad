// The prompts are fixed text with a version, and the documents show the same text (AGT-003, AGT-030).
import { expect, test } from 'vitest';
import prices from '../../../../config/ai-prices.json';
import doc from '../../../../docs/31-agents.md?raw';
import * as v1 from '../../src/agents/prompts/v1.ts';
import * as inUse from '../../src/agents/prompts/v2.ts';
import { agentSetups, PROMPT_VERSION } from '../../src/agents/setups.ts';
import { validateSentiment } from '../../src/agents/validate.ts';
import { novaNews, rules } from './sheets.ts';

const hash = async (text: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

test('no version has changed: a new wording is a new file and a new version', async () => {
  const pinned = { v1: ['41d318123b9f309d', '6fb22651ce7321ce', 'de0567095f0a27e9'], v2: ['d48381a8897ea041', '1fb0487321f6f703', '6017ae1e49d40e68'] };
  for (const v of [v1, inUse]) expect([v.VERSION, [await hash(v.FUNDAMENTALS), await hash(v.SENTIMENT), await hash(v.MANAGER)]]).toEqual([v.VERSION, pinned[v.VERSION]]);
  expect(PROMPT_VERSION).toBe(inUse.VERSION);
});

test('each length is asked for in words, so far below its limit that a third too much still fits', () => {
  // On the real model a text came out about a third longer than asked, at about six characters a word (29 Dec 2026).
  const asked = (prompt: string, words: RegExp): number => Number(words.exec(prompt.replace(/\n/g, ' '))![1]);
  const fits = (n: number, limit: number): boolean => n * 1.36 * 6 <= limit;
  expect(fits(asked(inUse.FUNDAMENTALS, /at most (\d+) words in all/), 220)).toBe(true);
  expect(fits(asked(inUse.FUNDAMENTALS, /short reason is at most (\d+) words/), 60)).toBe(true);
  expect(fits(asked(inUse.SENTIMENT, /one short sentence of at most (\d+) words/), 110)).toBe(true);
  expect(fits(asked(inUse.MANAGER, /one sentence of at most (\d+) words/), 140)).toBe(true);
});

test('docs/31-agents.md shows the prompts in use', () => {
  for (const text of [inUse.FUNDAMENTALS, inUse.SENTIMENT, inUse.MANAGER]) expect(doc).toContain(`\`\`\`\n${text}\n\`\`\``);
});

test('no prompt uses a banned word, which the model could copy', () => {
  const all = `${inUse.FUNDAMENTALS} ${inUse.SENTIMENT} ${inUse.MANAGER}`.toLowerCase();
  expect(rules.banned.filter(w => new RegExp(`(?<![a-z])${w}(?![a-z])`).test(all))).toEqual([]);
});

test('each agent has its model from the configuration, its limits and the prompt version', () => {
  const s = agentSetups({ research: 'model-r', manager: 'model-m' });
  expect([s.fundamentals, s.sentiment, s.manager].map(a => [a.agent, a.model, a.maxTokens, a.promptVersion])).toEqual([
    ['fundamentals', 'model-r', 700, PROMPT_VERSION], ['sentiment', 'model-r', 700, PROMPT_VERSION], ['manager', 'model-m', 8000, PROMPT_VERSION],
  ]);
  expect(new Set([s.fundamentals.system, s.sentiment.system, s.manager.system]).size).toBe(3);
});

test('no model id is written in the code; the default ones have a price', () => {
  const sources = import.meta.glob('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  expect(Object.keys(sources).length).toBeGreaterThan(20);
  for (const [file, text] of Object.entries(sources)) expect([file, /claude-(?:haiku|sonnet|opus|fable)-\d/.test(text as string)]).toEqual([file, false]);
  expect(Object.keys(prices.models)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6']);
});

test('the words the Sentiment prompt gives for an empty case pass the validator', () => {
  const given = [...inUse.SENTIMENT.replace(/\n/g, ' ').matchAll(/"(The news does not make a \w+ case\.)"/g)].map(m => m[1]!);
  expect(given).toEqual(['The news does not make a bull case.', 'The news does not make a bear case.']);
  const labels = novaNews.items.map(i => ({ id: i.id, label: 'neutral' }));
  expect(validateSentiment(JSON.stringify({ labels, bull_case: given[0], bear_case: given[1], cited: [] }), novaNews, rules)).toMatchObject({ ok: true });
});
