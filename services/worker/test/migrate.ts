import type { D1Migration } from '@cloudflare/vitest-plugin';

const TABLE = 'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)';

/**
 * Every migration on an empty database, in one trip instead of one for each: this runs before every test file. The
 * statements, their order and the list of applied migrations are what D1's own command makes (migrate.test.ts compares).
 */
export async function migrate(db: D1Database, migrations: D1Migration[]): Promise<void> {
  const steps = migrations.flatMap(m => [...m.queries.map((sql, k) => ({ sql, at: `${m.name}, statement ${k + 1}` })), { sql: `INSERT INTO d1_migrations (name) VALUES ('${m.name}')`, at: `${m.name}, its own name` }]);
  try {
    await db.batch([TABLE, ...steps.map(s => s.sql)].map(sql => db.prepare(sql)));
  } catch (whole) {
    // Nothing of a failed batch stays, and its error does not say which statement it was. One at a time does.
    await db.prepare(TABLE).run();
    for (const { sql, at } of steps) {
      try { await db.prepare(sql).run(); } catch (e) { throw new Error(`${at}: ${e instanceof Error ? e.message : String(e)}\n${sql.trim().slice(0, 300)}`, { cause: e }); }
    }
    throw whole;
  }
}
