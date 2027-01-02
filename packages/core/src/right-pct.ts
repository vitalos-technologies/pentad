/** How often something was right, in whole percent, half up. Null while there is nothing final. The one calculation for Scorecard, Performance breakdown and the weekly report. */
export const rightPct = (right: number, final: number): number | null => (final === 0 ? null : Math.floor((right * 200 + final) / (final * 2)));
