// The built app behind the real Worker, on this machine with the demo data, for checks that need a browser.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** `source` is DATA_SOURCE: with `recorded` every screen is served from the database, which is empty here, and no provider is ever called. */
export async function serveApp({ source = 'demo' } = {}) {
  execFileSync('pnpm', ['--filter', '@pentad/web', 'run', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  const { createTestHarness, unstable_splitSqlQuery: statements } = createRequire(path.join(root, 'services/worker/package.json'))('wrangler');
  let configPath = path.join(root, 'services/worker/wrangler.jsonc');
  if (source !== 'demo') {
    // Beside the real one, because the paths in it are relative. The first DATA_SOURCE is the local one.
    const text = fs.readFileSync(configPath, 'utf8').replace('"DATA_SOURCE": "demo"', `"DATA_SOURCE": "${source}"`);
    configPath = path.join(root, `services/worker/.wrangler-${source}.jsonc`);
    fs.writeFileSync(configPath, text);
    process.once('exit', () => fs.rmSync(configPath, { force: true }));
  }
  const server = createTestHarness({ workers: [{ configPath }] });
  const { url } = await server.listen();
  // The tables too: without them every change the app sends fails, and a check that never presses a button would not notice.
  const { DB } = await server.getWorker().getEnv();
  const dir = path.join(root, 'packages/db/migrations');
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    for (const sql of statements(fs.readFileSync(path.join(dir, file), 'utf8'))) await DB.prepare(sql).run();
  }
  return { base: url.origin, db: DB, close: () => server.close() };
}
