type Query = (sql: string) => Promise<unknown[]>;
export const CHECKS: { 'dry-runs': (query: Query, limits: Record<string, unknown>, now?: number, here?: { rules: string; prompt: string }) => Promise<{ problems: string[]; said: string }> };
