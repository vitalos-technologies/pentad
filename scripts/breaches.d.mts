export interface StoredProposal {
  symbol: string; side: 'buy' | 'sell'; qty: string; limit_price: string | null; stop_price: string | null; reference_price: string; status: string;
  eligible: number | null; checks: string | null; limits: string; portfolio: string;
}
export const UNREADABLE: string;
export function tooMany(proposals: readonly Pick<StoredProposal, 'side' | 'status'>[], config: { risk: { MAX_NEW_TRADES_PER_DAY: number } }): string[];
export function breaches(p: StoredProposal, config: { risk: { MAX_POSITION_PCT: number; STOP_LOSS_PCT: number; MAX_NEW_TRADES_PER_DAY: number; DAILY_LOSS_LIMIT_PCT: number } }): string[];
