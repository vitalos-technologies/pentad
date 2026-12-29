// The prompts are fixed text with a version, and the documents show the same text (AGT-003, AGT-030).
import { expect, test } from 'vitest';
import prices from '../../../../config/ai-prices.json';
import doc from '../../../../docs/31-agents.md?raw';
import * as v1 from '../../src/agents/prompts/v1.ts';
import { agentSetups, PROMPT_VERSION } from '../../src/agents/setups.ts';
import { validateSentiment } from '../../src/agents/validate.ts';
import { novaNews, rules } from './sheets.ts';

const hash = async (text: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

test('version 1 has not changed: a new wording is a new file and a new version', async () => {
  expect([v1.VERSION, await hash(v1.FUNDAMENTALS), await hash(v1.SENTIMENT), await hash(v1.MANAGER)]).toEqual(['v1', '41d318123b9f309d', 'bc4131121254707d', 'de0567095f0a27e9']);
});

test('docs/31-agents.md shows the prompts in use', () => {
  for (const text of [v1.FUNDAMENTALS, v1.SENTIMENT, v1.MANAGER]) expect(doc).toContain(`\`\`\`\n${text}\n\`\`\``);
});

test('no prompt uses a banned word, which the model could copy', () => {
  const all = `${v1.FUNDAMENTALS} ${v1.SENTIMENT} ${v1.MANAGER}`.toLowerCase();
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
  const given = [...v1.SENTIMENT.replace(/\n/g, ' ').matchAll(/"(The news does not make a \w+ case\.)"/g)].map(m => m[1]!);
  expect(given).toEqual(['The news does not make a bull case.', 'The news does not make a bear case.']);
  const labels = novaNews.items.map(i => ({ id: i.id, label: 'neutral' }));
  expect(validateSentiment(JSON.stringify({ labels, bull_case: given[0], bear_case: given[1], cited: [] }), novaNews, rules)).toMatchObject({ ok: true });
});
