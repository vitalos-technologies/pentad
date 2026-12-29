// What every sample answer is built with.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Today } from './schemas/index.ts';

export const cents = (dollars: number): number => Math.round(dollars * 100);
export const bps = (pct: number): number => Math.round(pct * 100);
export type Mode = Today['mode'];
export type Mark = Today['watchlist'][number]['signals']['F'];

export const envelope = (mode: Mode): { as_of: string; mode: Mode; sample: true } => ({ as_of: demo.meta.as_of, mode, sample: true });
export const assetOf = (symbol: string): (typeof demo.assets)['NOVA'] => demo.assets[symbol as keyof typeof demo.assets];
export const named = (symbol: string): { symbol: string; sub: string; logo: { bg: string; fg: string; glyph: string } } => ({ symbol, sub: assetOf(symbol).sub, logo: assetOf(symbol).logo });
export const callOf = (call: string): 'buy' | 'hold' | 'sell' => call.toLowerCase() as 'buy' | 'hold' | 'sell';
