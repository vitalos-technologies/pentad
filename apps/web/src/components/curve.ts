export type Point = readonly [x: number, y: number];
const go = (how: 'M' | 'L' | 'C', ...points: readonly Point[]): string => how + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

/** Straight from point to point. */
export const straight = (points: readonly Point[]): string => points.map((p, k) => go(k ? 'L' : 'M', p)).join(' ');

/**
 * A smooth line through every point, from left to right (monotone cubic, after Fritsch and Carlson). Between two points it is never higher or
 * lower than both of them, so it shows no price that was not there (APP-303).
 */
export function curve(points: readonly Point[]): string {
  const last = points.length - 1;
  if (last < 2) return straight(points);
  const slope = (k: number): number => { const [x, y] = points[k]!, [x1, y1] = points[k + 1]!; return x1 > x ? (y1 - y) / (x1 - x) : 0; };
  const inner = (k: number): number => {
    const a = slope(k - 1), b = slope(k), before = points[k]![0] - points[k - 1]![0], after = points[k + 1]![0] - points[k]![0];
    // Level at every top and every bottom.
    return a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(a), Math.abs(b), Math.abs(a * after + b * before) / (before + after) / 2) * 2;
  };
  const tilt = points.map((_, k) => (k === 0 || k === last ? 0 : inner(k)));
  tilt[0] = (3 * slope(0) - tilt[1]!) / 2; tilt[last] = (3 * slope(last - 1) - tilt[last - 1]!) / 2;
  return points.map(([x, y], k) => {
    if (k === 0) return go('M', [x, y]);
    const [x0, y0] = points[k - 1]!, third = (x - x0) / 3;
    return go('C', [x0 + third, y0 + third * tilt[k - 1]!], [x - third, y - third * tilt[k]!], [x, y]);
  }).join(' ');
}

/** A price over a time. */
export interface Line {
  /** Each with its place in that time, from 0 to 1. */ points: readonly Point[];
  /** The price that the move beside it counts from: a fine dashed line. */ before?: number | null;
  /** The newest price, where it is later than the last point. What lies between is not known. */ now?: Point | null;
}
