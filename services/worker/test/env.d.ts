import type { D1Migration } from '@cloudflare/vitest-plugin';

declare global {
  interface ImportMeta {
    glob<T>(pattern: string, options: { query: '?raw'; import: 'default'; eager: true }): Record<string, T>;
  }
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      EMPTY: D1Database;
      BATCHED: D1Database;
      BROKEN: D1Database;
      SEEDED: D1Database;
      RESTORED: D1Database;
      TEST_SEED: string;
      RAW: R2Bucket;
      DAILY_RUN: Workflow<{ londonDate: string }>;
      BUILD_UNIVERSE: Workflow<{ londonDate: string }>;
      REPLAY: Workflow;
      EXPORT_DATABASE: Workflow<{ londonDate: string }>;
      INTEL_RUN: Workflow<{ londonDate: string; past?: number }>;
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
