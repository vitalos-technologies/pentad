import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

// The tests of one file share a database and clear it between them. Provider data and what was listed can't be deleted, so that
// guard alone is off here. scripts/schema_check.mjs tests it on the migrations as they are.
const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%_no_delete' AND (sql LIKE '%provider data is kept%' OR tbl_name IN ('listed_splits', 'listed_events'))").all<{ name: string }>();
for (const { name } of results) await env.DB.prepare(`DROP TRIGGER ${name}`).run();
