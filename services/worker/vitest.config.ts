import fs from 'node:fs';
import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { seedSql } from '../../packages/db/seed.mjs';

/** The same rule as in wrangler.jsonc, for tests. */
const yamlAsText = { name: 'yaml-as-text', enforce: 'pre' as const, load: (id: string) => (id.endsWith('.yaml') ? `export default ${JSON.stringify(fs.readFileSync(id, 'utf8'))};` : null) };

export default defineConfig(async () => ({
  plugins: [
    yamlAsText,
    cloudflareTest({
      main: './src/index.ts',
      remoteBindings: false,
      miniflare: {
        // Written out here and not read from wrangler.jsonc, so a local .dev.vars can never leak into a test.
        compatibilityDate: '2026-12-01',
        // The next three are for migrate.test.ts alone, the last two for export.test.ts.
        d1Databases: ['DB', 'EMPTY', 'BATCHED', 'BROKEN', 'SEEDED', 'RESTORED'],
        r2Buckets: ['RAW'],
        workflows: { DAILY_RUN: { name: 'daily-run', className: 'DailyRun' }, BUILD_UNIVERSE: { name: 'build-universe', className: 'BuildUniverse' }, REPLAY: { name: 'replay', className: 'Replay' }, EXPORT_DATABASE: { name: 'export-database', className: 'ExportDatabase' }, INTEL_RUN: { name: 'intel-run', className: 'IntelRun' } },
        // `live` with no key at all: a Workflow run for real here gets as far as asking for one.
        bindings: { DATA_SOURCE: 'live', TEST_SEED: seedSql('local'), TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, '../../packages/db/migrations')) },
        // TST-001: a test that reaches for the network fails.
        outboundService: () => new Response('no test may call the network', { status: 599 }),
      },
    }),
  ],
  // A shared runner can stand still for five seconds, the usual limit. A test that hangs still fails.
  test: { testTimeout: 20_000, include: ['test/**/*.test.ts', 'test/rehearsal/*.rehearsal.ts'], setupFiles: ['test/setup.ts'], sequence: { shuffle: true } },
}));
