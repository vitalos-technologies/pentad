// OPS-021: a script can load the one list of what counts in the paper trial with plain Node, and it names each of its parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readConfig } from '../../../scripts/cloudflare/lib.mjs';
import { RULES, rulesHash, settingsOf, sourcesOf } from '../src/run/trial-settings.ts';

test('settingsOf runs in plain Node, on the models of wrangler.jsonc', async () => {
  const { vars } = readConfig().env.production, now = await settingsOf(vars);
  assert.deepEqual(Object.keys(now).sort(), ['config', 'manager_model', 'prompt', 'research_model', 'rules', 'sources']);
  assert.match(now.config, /^[0-9a-f]{64}$/);
  assert.deepEqual([now.rules, now.research_model, now.manager_model], [RULES.version, vars.AI_MODEL_RESEARCH, vars.AI_MODEL_MANAGER]);
  assert.ok(now.prompt);
  assert.notDeepEqual(await settingsOf({ ...vars, AI_MODEL_MANAGER: 'another' }), now);
});

test('a source switched on or off is a change, and its call limits, a note and FRED are none', async () => {
  const providers = JSON.parse(fs.readFileSync(new URL('../../../config/providers.json', import.meta.url), 'utf8')), now = sourcesOf(providers);
  assert.equal(now, 'alpaca, sec');
  assert.equal((await settingsOf({ AI_MODEL_RESEARCH: 'a', AI_MODEL_MANAGER: 'b' })).sources, now);
  assert.equal(sourcesOf({ ...providers, switched_off: ['coingecko'] }), 'alpaca, finnhub, sec');
  assert.equal(sourcesOf({ ...providers, switched_off: [] }), 'alpaca, coingecko, finnhub, sec');
  assert.equal(sourcesOf({ ...providers, switched_off: [...providers.switched_off, 'sec'] }), 'alpaca');
  for (const same of [{ alpaca: { ...providers.alpaca, per_day: 1 } }, { _about: 'x' }, { switched_off: [...providers.switched_off, 'fred'] }]) assert.equal(sourcesOf({ ...providers, ...same }), now);
  // A run's own hash holds it too: that is how the evening knows which run was the first with it.
  const before = { config: 'c', rules: 1, prompt: 'p', research_model: 'a', manager_model: 'b', sources: now };
  assert.notEqual(await rulesHash(before), await rulesHash({ ...before, sources: 'alpaca' }));
});
