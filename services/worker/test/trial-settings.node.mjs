// OPS-021: a script can load the one list of what counts in the paper trial with plain Node, and it names each of its parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../../../scripts/cloudflare/lib.mjs';
import { RULES, settingsOf } from '../src/run/trial-settings.ts';

test('settingsOf runs in plain Node, on the models of wrangler.jsonc', async () => {
  const { vars } = readConfig().env.production, now = await settingsOf(vars);
  assert.deepEqual(Object.keys(now).sort(), ['config', 'manager_model', 'prompt', 'research_model', 'rules']);
  assert.match(now.config, /^[0-9a-f]{64}$/);
  assert.deepEqual([now.rules, now.research_model, now.manager_model], [RULES.version, vars.AI_MODEL_RESEARCH, vars.AI_MODEL_MANAGER]);
  assert.ok(now.prompt);
  assert.notDeepEqual(await settingsOf({ ...vars, AI_MODEL_MANAGER: 'another' }), now);
});
