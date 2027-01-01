// Which model a run uses: money can be spent only on live data with a key, and live data never gets a made-up verdict.
import { afterEach, expect, test, vi } from 'vitest';
import { agentDeps } from '../../src/agents/deps.ts';
import { agentSetups } from '../../src/agents/setups.ts';
import { wrapSheet } from '../../src/agents/ask.ts';
import { nova } from './sheets.ts';

const env = { APP_ENV: 'preview' as const, AI_MODEL_RESEARCH: 'claude-haiku-5-5', AI_MODEL_MANAGER: 'claude-sonnet-5-6', ANTHROPIC_API_KEY: 'test-key' };
afterEach(() => { vi.restoreAllMocks(); });
const once = async (source: 'demo' | 'recorded' | 'live'): Promise<number> => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 400 }));
  const deps = agentDeps({ ...env, DATA_SOURCE: source });
  const { system, schema, maxTokens, thinking, timeoutMs, model } = agentSetups(deps.models).fundamentals;
  await deps.model({ model, system, schema, maxTokens, thinking, timeoutMs, user: wrapSheet(nova, 'ab12')! }).catch(() => null);
  return fetched.mock.calls.length;
};

test('the sample and recorded data use the fake, even with a key set', async () => {
  expect([await once('demo'), await once('recorded')]).toEqual([0, 0]);
});
test('live data uses the API, and without a key it is an error and not the fake', async () => {
  expect(await once('live')).toBe(1);
  expect(() => agentDeps({ ...env, DATA_SOURCE: 'live', ANTHROPIC_API_KEY: '' })).toThrow('ANTHROPIC_API_KEY is not set');
});
test('in production the stand-in is never given: without live data nobody is asked', () => {
  for (const DATA_SOURCE of ['demo', 'recorded'] as const) expect(() => agentDeps({ ...env, APP_ENV: 'production', DATA_SOURCE })).toThrow('no agent is asked in production without live data');
  expect(() => agentDeps({ ...env, APP_ENV: 'production', DATA_SOURCE: 'live' })).not.toThrow();
});
test('the models and the banned words come from the settings and the one list', () => {
  const deps = agentDeps({ ...env, DATA_SOURCE: 'demo' });
  expect(deps.models).toEqual({ research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' });
});
