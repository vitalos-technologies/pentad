import assert from 'node:assert/strict';
import test from 'node:test';
import { limitSaid } from '../cloudflare/gate_limit.mjs';
import { readConfig } from '../cloudflare/lib.mjs';

const config = (all, own) => { const c = readConfig(); delete c.limits; for (const e of Object.values(c.env)) delete e.limits; if (all) c.limits = { subrequests: all }; if (own) c.env.production.limits = { subrequests: own }; return c; };
const asked = [], cf = settings => ({ request: async (_, p) => { asked.push(p); if (settings instanceof Error) throw settings; return settings; } });

test('the same number is said, another one is red, and none at all is told and not proved', async () => {
  assert.match(await limitSaid(cf({ limits: { subrequests: 50 } }), 'production', config(50)), /is as in wrangler\.jsonc$/);
  assert.match(await limitSaid(cf({ limits: { subrequests: 70 } }), 'production', config(50, 70)), /is as in wrangler\.jsonc$/); // its own goes before the one for all
  assert.deepEqual(new Set(asked), new Set(['workers/scripts/pentad/settings']));
  for (const [has, c] of [[10, config(50)], [50, config(50, 70)]]) await assert.rejects(limitSaid(cf({ limits: { subrequests: has } }), 'production', c), e => /is not the one in wrangler\.jsonc$/.test(e.message) && !/\d/.test(e.message));
  for (const settings of [{}, { limits: { cpu_ms: 5 } }]) assert.match(await limitSaid(cf(settings), 'production', config(50)), /not proved$/);
  await assert.rejects(limitSaid(cf(new Error('Cloudflare refused')), 'production', config(50)), /refused/);
});

test('with no limit of our own nothing is asked', async () => {
  asked.length = 0;
  assert.match(await limitSaid(cf({}), 'preview', config()), /sets no limit/);
  assert.deepEqual(asked, []);
});
