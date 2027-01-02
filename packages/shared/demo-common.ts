// What every sample answer is built with.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { NewsOutlet, Today } from './schemas/index.ts';

export const cents = (dollars: number): number => Math.round(dollars * 100);
export const bps = (pct: number): number => Math.round(pct * 100);
export type Mode = Today['mode'];
export type Mark = Today['watchlist'][number]['signals']['F'];

export const envelope = (mode: Mode): { as_of: string; mode: Mode; sample: true } => ({ as_of: demo.meta.as_of, mode, sample: true });
export const assetOf = (symbol: string): (typeof demo.assets)['NOVA'] => demo.assets[symbol as keyof typeof demo.assets];
export const named = (symbol: string): { symbol: string; sub: string; logo: { bg: string; fg: string; glyph: string } } => ({ symbol, sub: assetOf(symbol).sub, logo: assetOf(symbol).logo });
export const callOf = (call: string): 'buy' | 'hold' | 'sell' => call.toLowerCase() as 'buy' | 'hold' | 'sell';

/** Outlets that don't exist. */
const outlet = (id: string, name: string, initials: string, cover: NewsOutlet['cover']): Omit<NewsOutlet, 'stories'> => ({ id, name, initials, cover, site: null, at: new Date(Date.parse(demo.meta.as_of) - 4 * 60_000).toISOString(), state: 'ok' });
export const demoOutlets = [
  outlet('tidewater', 'Tidewater Post', 'TP', 'navy'), outlet('lantern', 'Lantern Business', 'LB', 'wine'), outlet('quayside', 'Quayside Times', 'QT', 'pine'),
  outlet('northfold', 'Northfold News', 'NN', 'slate'), outlet('cointide', 'Cointide', 'CT', 'plum'),
];
/** So many weekdays up to that one, oldest first. */
export function weekdays(many: number, last: string): string[] {
  const days: string[] = [];
  for (let at = Date.parse(last); days.length < many; at -= 86_400_000) if (![0, 6].includes(new Date(at).getUTCDay())) days.unshift(new Date(at).toISOString().slice(0, 10));
  return days;
}
