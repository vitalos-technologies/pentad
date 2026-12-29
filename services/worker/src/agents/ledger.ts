// Where the day's model spend is kept (AGT-006). Setting money aside is one step for everybody: two callers can never
// both take the last of it.

export interface Ledger {
  /** `taken`: this id was used before, by a call that may have been made. `over`: the day would pass `limitMicro`. */
  setAside(id: string, model: string, micro: number, limitMicro: number): Promise<'added' | 'taken' | 'over'>;
  /** Once for each id. An id that is never settled counts at what was set aside. */
  settle(id: string, micro: number): Promise<void>;
  spentMicro(): Promise<number>;
}

const SPENT = 'SELECT COALESCE(SUM(COALESCE(settled_micro, reserved_micro)), 0) FROM ai_spend WHERE london_date = ?1';

export const d1Ledger = (db: D1Database, londonDate: string): Ledger => ({
  async setAside(id, model, micro, limitMicro) {
    // The sum and the insert are one statement, and D1 runs one writing statement at a time.
    const { meta } = await db.prepare(
      `INSERT INTO ai_spend (id, london_date, model, reserved_micro, created_at) SELECT ?2, ?1, ?3, ?4, ?6
       WHERE NOT EXISTS (SELECT 1 FROM ai_spend WHERE id = ?2) AND (${SPENT}) + ?4 <= ?5`,
    ).bind(londonDate, id, model, micro, limitMicro, new Date().toISOString()).run();
    if (meta.changes > 0) return 'added';
    return (await db.prepare('SELECT 1 FROM ai_spend WHERE id = ?').bind(id).first()) ? 'taken' : 'over';
  },
  async settle(id, micro) {
    const { meta } = await db.prepare('UPDATE ai_spend SET settled_micro = ?, settled_at = ? WHERE id = ? AND settled_micro IS NULL').bind(micro, new Date().toISOString(), id).run();
    if (meta.changes === 0) throw new Error('this call was not set aside, or is settled already');
  },
  spentMicro: async () => (await db.prepare(`SELECT (${SPENT}) AS micro`).bind(londonDate).first<{ micro: number }>())!.micro,
});

/** For one process with no database: the red-team run, and tests. */
export function memoryLedger(already = 0): Ledger {
  const rows = new Map<string, { micro: number; settled: boolean }>();
  const spent = (): number => [...rows.values()].reduce((sum, r) => sum + r.micro, already);
  return {
    setAside(id, _model, micro, limitMicro) {
      if (rows.has(id)) return Promise.resolve('taken');
      if (spent() + micro > limitMicro) return Promise.resolve('over');
      rows.set(id, { micro, settled: false });
      return Promise.resolve('added');
    },
    settle(id, micro) {
      if (rows.get(id)?.settled !== false) return Promise.reject(new Error('this call was not set aside, or is settled already'));
      rows.set(id, { micro, settled: true });
      return Promise.resolve();
    },
    spentMicro: () => Promise.resolve(spent()),
  };
}
