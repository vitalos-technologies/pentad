// OPS-021: a script can load the one list of what counts in the paper trial with plain Node, and it names each of its parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readConfig } from '../../../scripts/cloudflare/lib.mjs';
import { PROMPT_VERSION } from '../src/agents/setups.ts';
import { RULES, configHash, namesHash, rulesHash, settingsOf, sourcesOf } from '../src/run/trial-settings.ts';

test('settingsOf runs in plain Node, on the models of wrangler.jsonc', async () => {
  const { vars } = readConfig().env.production, now = await settingsOf(vars);
  assert.deepEqual(Object.keys(now).sort(), ['config', 'manager_model', 'names', 'prompt', 'research_model', 'rules', 'sources']);
  assert.match(now.config, /^[0-9a-f]{64}$/);
  assert.deepEqual([now.rules, now.research_model, now.manager_model], [RULES.version, vars.AI_MODEL_RESEARCH, vars.AI_MODEL_MANAGER]);
  assert.equal(now.prompt, PROMPT_VERSION); // the one the agents are asked with
  assert.notDeepEqual(await settingsOf({ ...vars, AI_MODEL_MANAGER: 'another' }), now);
});

test('a remark in config/trading.json is no change, and every value in it is one', async () => {
  const trading = JSON.parse(fs.readFileSync(new URL('../../../config/trading.json', import.meta.url), 'utf8')), now = await configHash(trading);
  assert.equal((await settingsOf({ AI_MODEL_RESEARCH: 'a', AI_MODEL_MANAGER: 'b' })).config, now);
  assert.equal(await configHash({ ...trading, _about: 'another', risk: { _note: 'x', ...trading.risk } }), now);
  let values = 0;
  const each = async (at, change) => {
    for (const [key, value] of Object.entries(at)) {
      if (key.startsWith('_')) continue;
      if (value !== null && typeof value === 'object') await each(value, own => change(Array.isArray(at) ? at.with(Number(key), own) : { ...at, [key]: own }));
      else { values++; assert.notEqual(await configHash(change(Array.isArray(at) ? at.with(Number(key), 'x') : { ...at, [key]: 'x' })), now, key); }
    }
  };
  await each(trading, own => own);
  assert.ok(values > 40);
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
  const before = { config: 'c', rules: 1, prompt: 'p', research_model: 'a', manager_model: 'b', sources: now, names: 'n' };
  assert.notEqual(await rulesHash(before), await rulesHash({ ...before, sources: 'alpaca' }));
  assert.notEqual(await rulesHash(before), await rulesHash({ ...before, names: 'm' }));
});

test("the Intelligence Engine's sources are no part of the trial's baseline (ADR-037)", async () => {
  const read = name => JSON.parse(fs.readFileSync(new URL(`../../../config/${name}.json`, import.meta.url), 'utf8')), providers = read('providers'), engine = read('intelligence').providers, now = sourcesOf(providers);
  assert.deepEqual(Object.keys(engine).filter(p => p in providers), []);
  // Why they have a file of their own: in the daily run's file each of them would be a change of the rules.
  for (const name of Object.keys(engine)) assert.notEqual(sourcesOf({ ...providers, [name]: engine[name] }), now, name);
});

test('each ticker stands with one name alone: a second one, added later, would take its place in the brake and leave the fingerprint as it was', () => {
  const { names } = JSON.parse(fs.readFileSync(new URL('../../../config/entities.json', import.meta.url), 'utf8')), all = names.flatMap(n => [...new Set([n.symbol, ...n.tickers])]);
  assert.deepEqual(all.filter((t, k) => all.indexOf(t) !== k), []);
});

test('a changed everyday name that the news brake knows is a change; one that came later, and what the brake never reads, is none', async () => {
  const { names } = JSON.parse(fs.readFileSync(new URL('../../../config/entities.json', import.meta.url), 'utf8')), now = await namesHash(names), one = names.find(n => n.strict && n.never.length), rest = names.filter(n => n !== one);
  assert.equal((await settingsOf({ AI_MODEL_RESEARCH: 'a', AI_MODEL_MANAGER: 'b' })).names, now);
  for (const other of [{ names: [...one.names, 'Other'] }, { unclear: ['Other'] }, { legal: [] }, { name: 'Other' }, { tickers: ['OTHER'] }, { never: ['other'] }, { strict: !one.strict }, { added: '2027-01-05' }]) assert.notEqual(await namesHash([{ ...one, ...other }, ...rest]), now, JSON.stringify(other));
  assert.notEqual(await namesHash(rest), now);
  const late = { ...one, symbol: 'LATE', tickers: ['LATE'] };
  assert.notEqual(await namesHash([...names, late]), now); // without its day it counts, so a slip begins the row again and never hides
  for (const same of [[...names, { ...late, added: '2027-01-05' }], [...rest, one], [{ ...one, products: ['Other'], people: [], competitors: [] }, ...rest]]) assert.equal(await namesHash(same), now);
});
