import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { missingCommands, there } from '../commands_in.mjs';

const known = there(path.join(import.meta.dirname, '../..')), wrong = text => missingCommands(text, known);

test('a command that is there passes, in every form a page uses', () => {
  for (const good of ['`pnpm run gate:drill-restore`', '`pnpm outdated -r`', '`pnpm -s run gate:health`', '`make gate PHASE=8`', '`node scripts/verify_journal.mjs production`', '`gh workflow run rollback.yml -f target=production`', 'GitHub, Actions, **ci**, Run\nworkflow, branch `main`', "`cd services/worker`, then `npx wrangler workflows trigger\n   pentad-build-universe '{}' --id x`", '```bash\nmake dev &\nnode scripts/pack_check.mjs\n```', 'pnpm and Node make a pair', '**Never** do this. **provision** stops.']) assert.deepEqual(wrong(good), [], good);
});

test('one that is not there is named, once', () => {
  for (const [bad, says] of [
    ['Or: `pnpm ops switch on --reason "<why>"`. `pnpm ops reconcile`', 'pnpm ops'], ['`pnpm run gate:nothing`', 'pnpm gate:nothing'], ['`make tea`', 'make tea'], ['`cd x && make tea`', 'make tea'], ['`node scripts/gone.mjs`', 'node scripts/gone.mjs'],
    ['`gh workflow run gone.yml`', 'the workflow gone.yml'], ['Actions, **deploy**, Run workflow', 'the workflow deploy'], ['GitHub, Actions, **deploy**', 'the workflow deploy'], ['`npx wrangler workflows instances restart pentad-gone x`', "Cloudflare's Workflow pentad-gone"], ['```\npnpm ops x\n```', 'pnpm ops'],
  ]) assert.deepEqual(wrong(bad), [says], bad);
});
