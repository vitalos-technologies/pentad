// The preview Worker as Wrangler would deploy it, run on this machine: its real config, router and static files.
// It has no Access settings, so nothing at all may be served (FND-004). The Vitest suite calls the Worker directly and
// would not notice if static files stopped going through it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestHarness } from 'wrangler';
import { readConfig } from '../../../scripts/cloudflare/lib.mjs';

const here = path.join(import.meta.dirname, '..');
const made = path.join(here, '.wrangler', 'deployed-test');
let server;

before(async () => {
  fs.mkdirSync(path.join(made, 'files/assets'), { recursive: true });
  for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'assets/app-1.js']) fs.writeFileSync(path.join(made, 'files', f), 'BUILT FILE');
  const config = readConfig();
  config.main = path.join(here, 'src/index.ts');
  config.assets.directory = path.join(made, 'files');
  fs.writeFileSync(path.join(made, 'wrangler.json'), JSON.stringify(config));
  server = createTestHarness({ workers: [{ configPath: path.join(made, 'wrangler.json'), env: 'preview' }] });
  await server.listen();
});
after(() => server?.close());

for (const p of ['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/assets/app-1.js', '/agents', '/api/today', '/api/health']) {
  test(`${p} is refused without a sign-in`, async () => {
    const res = await server.fetch(p, { headers: { 'cf-access-jwt-assertion': 'forged' } });
    assert.equal(res.status, 401);
    assert.doesNotMatch(await res.text(), /BUILT FILE/);
  });
}
