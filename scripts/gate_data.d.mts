type Query = (sql: string) => Promise<unknown[]>;
export const CHECKS: { 'dry-runs': (query: Query, limits: Record<string, unknown>, now?: number) => Promise<{ problems: string[]; said: string }> };
