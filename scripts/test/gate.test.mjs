import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
test('a gate check that does not ask Cloudflare is not given its keys', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  try {
    const show = 'echo "[$CLOUDFLARE_API_TOKEN$CLOUDFLARE_ACCOUNT_ID$GATE_LIMIT]"';
    fs.writeFileSync(path.join(dir, 'phase-0.yaml'), JSON.stringify({ phase: 0, name: 'x', thresholds: { limit: 5 }, checks: [{ name: 'a', run: show }, { name: 'b', run: `${show} # pnpm run gate:health` }] }));
    const { stdout, status } = spawnSync(process.execPath, [path.join(root, 'gates/gate.mjs'), '0'], { encoding: 'utf8', env: { ...process.env, GATES_DIR: dir, CLOUDFLARE_API_TOKEN: 'fake', CLOUDFLARE_ACCOUNT_ID: 'fake' } });
    assert.equal(status, 0);
    assert.deepEqual(stdout.match(/^\[.*\]$/gm), ['[5]', '[5]']);
  } finally { fs.rmSync(dir, { recursive: true }); }
});
test('the gate files still name the two checks that need the keys exactly so', () => {
  const runs = JSON.parse(fs.readFileSync(path.join(root, 'gates/phase-0.yaml'), 'utf8').replace(/^#.*$/gm, '')).checks.map(c => c.run);
  for (const r of ['pnpm run gate:health', 'pnpm run gate:access']) assert.ok(runs.includes(r));
});
