import type { Desk } from './state.ts';

/** No environment has a broker and prices to trade with yet, so no trading route acts. */
export const deskFor = (): Desk | null => null;
