// The prompts are fixed text with a version, and the documents show the same text (AGT-003, AGT-030).
import { expect, test } from 'vitest';
import prices from '../../../../config/ai-prices.json';
import doc from '../../../../docs/31-agents.md?raw';
import * as v1 from '../../src/agents/prompts/v1.ts';
import * as v2 from '../../src/agents/prompts/v2.ts';
import * as inUse from '../../src/agents/prompts/v3.ts';
import { REASON_KEYS } from '../../src/agents/reasons.ts';
import { THEME_KEYS } from '../../src/agents/themes.ts';
import { agentSetups, PROMPT_VERSION } from '../../src/agents/setups.ts';
import { BANNED } from './sheets.ts';

const hash = async (text: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

test('no version has changed: a new wording is a new file and a new version', async () => {
  const pinned = { v1: ['41d318123b9f309d', '6fb22651ce7321ce', 'de0567095f0a27e9'], v2: ['d48381a8897ea041', '1fb0487321f6f703', '6017ae1e49d40e68'], v3: ['737069a559305e69', 'eaca73fa97a2bd83', 'bd2892096a022013'] };
  for (const v of [v1, v2, inUse]) expect([v.VERSION, [await hash(v.FUNDAMENTALS), await hash(v.SENTIMENT), await hash(v.MANAGER)]]).toEqual([v.VERSION, pinned[v.VERSION]]);
  expect(PROMPT_VERSION).toBe(inUse.VERSION);
});

test('the closed lists stand in the prompts whole', () => {
  for (const key of THEME_KEYS) expect(inUse.SENTIMENT).toMatch(new RegExp(`\\b${key}\\b`));
  for (const key of REASON_KEYS) expect(inUse.MANAGER).toContain(`\n${key}: for a `);
});

test('docs/31-agents.md shows the prompts in use', () => {
  for (const text of [inUse.FUNDAMENTALS, inUse.SENTIMENT, inUse.MANAGER]) expect(doc).toContain(`\`\`\`\n${text}\n\`\`\``);
});

test('no prompt uses a banned word, which the model could copy', () => {
  const all = `${inUse.FUNDAMENTALS} ${inUse.SENTIMENT} ${inUse.MANAGER}`.toLowerCase();
  expect(BANNED.filter(w => new RegExp(`(?<![a-z])${w}(?![a-z])`).test(all))).toEqual([]);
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
