import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      main: './src/index.ts',
      remoteBindings: false,
      miniflare: {
        // Written out here and not read from wrangler.jsonc, so a local .dev.vars can never leak into a test.
        compatibilityDate: '2026-12-01',
        d1Databases: ['DB'],
        r2Buckets: ['RAW'],
        workflows: { DAILY_RUN: { name: 'daily-run', className: 'DailyRun' }, BUILD_UNIVERSE: { name: 'build-universe', className: 'BuildUniverse' } },
        // `live` with no key at all: a Workflow run for real here gets as far as asking for one.
        bindings: { DATA_SOURCE: 'live', TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, '../../packages/db/migrations')) },
        // TST-001: a test that reaches for the network fails.
        outboundService: () => new Response('no test may call the network', { status: 599 }),
      },
    }),
  ],
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'], sequence: { shuffle: true } },
}));
