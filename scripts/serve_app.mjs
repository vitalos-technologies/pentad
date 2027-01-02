// The built app behind the real Worker, on this machine with the demo data, for checks that need a browser.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** `source` is DATA_SOURCE: with `recorded` every screen is served from the database, which is empty here, and no provider is ever called. `build: false` serves the app as it was last built. */
export async function serveApp({ source = 'demo', build = true } = {}) {
  if (build) execFileSync('pnpm', ['--filter', '@pentad/web', 'run', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  const { createTestHarness, unstable_splitSqlQuery: statements } = createRequire(path.join(root, 'services/worker/package.json'))('wrangler');
  let configPath = path.join(root, 'services/worker/wrangler.jsonc');
  if (source !== 'demo') {
    // Beside the real one, because the paths in it are relative, and one for each process, which takes its own away. The first DATA_SOURCE is the local one.
    const text = fs.readFileSync(configPath, 'utf8').replace('"DATA_SOURCE": "demo"', `"DATA_SOURCE": "${source}"`);
    configPath = path.join(root, `services/worker/.wrangler-${source}-${process.pid}.jsonc`);
    fs.writeFileSync(configPath, text);
    process.once('exit', () => fs.rmSync(configPath, { force: true }));
  }
  const server = createTestHarness({ workers: [{ configPath }] });
  const { url } = await server.listen();
  // The tables too: without them every change the app sends fails, and a check that never presses a button would not notice.
  const { DB, RAW } = await server.getWorker().getEnv();
  const dir = path.join(root, 'packages/db/migrations');
  // As a deploy leaves it: which migrations ran is on record, and no passkey has existed yet.
  await DB.prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)').run();
  await RAW.put('passkeys/state.json', JSON.stringify({ passkey_has_existed: 'no', generation: 1 })); // as scripts/cloudflare/provision.mjs makes it
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    // A file at a time and not a statement: there are some hundreds, and each call by itself made a start take twice as long.
    await DB.batch([...statements(fs.readFileSync(path.join(dir, file), 'utf8')).map(sql => DB.prepare(sql)), DB.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(file)]);
  }
  return { base: url.origin, db: DB, files: RAW, close: () => server.close() };
}
