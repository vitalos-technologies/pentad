import { formatDecimal, ONE } from '@pentad/core/decimal';
import { grouped } from '@pentad/core/format';

/** One figure at the side of a chart: where it stands, and its words. */
export type Figure = readonly [value: number, words: string];

/**
 * Even figures for the side of a chart, from low to high: two to five, such as 70,000, 75,000 and 80,000, all with as many places after the point.
 * They lie between the lowest and the highest price that is drawn. They have no dollar sign, as the tags of the advanced chart have none.
 */
export function evenFigures(low: number, high: number): Figure[] {
  const unit = Number(ONE), raw = ((high - low) * unit) / 4;
  // A level line has no scale, and neither has one that moves by less than a price can.
  if (!(raw >= 10)) return [];
  const power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(n => Math.round(n * power)).find(s => s >= raw * (1 - 1e-9))!;
  const at: bigint[] = [];
  for (let k = Math.ceil((low * unit) / step - 1e-6); k * step <= high * unit + step * 1e-6; k++) at.push(BigInt(k) * BigInt(step));
  const parts = at.map(v => formatDecimal(v).split('.')), longest = Math.max(...parts.map(p => p[1]?.length ?? 0)), places = longest && Math.max(2, longest);
  return at.map((v, k) => [Number(v) / unit, grouped(parts[k]![0]!) + (places ? `.${(parts[k]![1] ?? '').padEnd(places, '0')}` : '')]);
}
