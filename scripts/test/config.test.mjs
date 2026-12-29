import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readConfig } from '../cloudflare/lib.mjs';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
test('the models are the same everywhere, and each has a price, or the spend could not be counted', () => {
  const config = readConfig(), prices = read('config/ai-prices.json'), example = read('.env.example');
  for (const name of ['AI_MODEL_RESEARCH', 'AI_MODEL_MANAGER']) {
    const model = config.vars[name];
    assert.ok(model);
    for (const env of Object.values(config.env)) assert.equal(env.vars[name], model);
    assert.ok(prices.includes(`"${model}"`), `${model} has no price`);
    assert.match(example, new RegExp(`^${name}=${model}\\b`, 'm'));
  }
});
