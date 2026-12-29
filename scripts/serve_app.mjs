// The built app behind the real Worker, on this machine with the demo data, for checks that need a browser.
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function serveApp() {
  execFileSync('pnpm', ['--filter', '@pentad/web', 'run', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  const { createTestHarness } = createRequire(path.join(root, 'services/worker/package.json'))('wrangler');
  const server = createTestHarness({ workers: [{ configPath: path.join(root, 'services/worker/wrangler.jsonc') }] });
  const { url } = await server.listen();
  return { base: url.origin, close: () => server.close() };
}
