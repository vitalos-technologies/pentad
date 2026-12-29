// What the Worker writes to its log (ADR-013, docs/40-data-spec.md section 3): what failed, never what was read. No price, no
// headline, no provider's text and no message of an error, which can hold any of them.
import { expect, test } from 'vitest';

const all = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
const lines = Object.entries(all).flatMap(([file, text]) => [...text.matchAll(/console\.\w+\((.*)/g)].map(m => [file, m[1]!] as const));
/** Everything after `key:` up to the next one, for each key of the one object that is written. */
const parts = (args: string): Record<string, string> | null => {
  const inside = /^JSON\.stringify\(\{ (.*?) \}\)\)/.exec(args)?.[1];
  return inside === undefined ? null : Object.fromEntries(inside.split(/, (?=\w+(?::|,|$))/).map(p => { const [key, ...value] = p.split(': '); return [key!, value.join(': ') || key!]; }));
};
/** The value each key may have. An error is its name or words of our own. */
const MAY: Record<string, RegExp> = {
  at: /^'[\w ]+'$/, part: /^name$/, signal: /^name$/, path: /^c\.req\.path$/, order: /^order\.id$/, symbol: /^position\.symbol$/, ms: /^Math\.round\(ms\)$/, sql: /^sql\./, note: /^'[^'`$]+'$/,
  error: /^(?:error\.name|error instanceof Error \? error\.name : 'unknown'|'[^'`$]+')$/,
};

test('every line of the log is made of fixed words, a name of ours or the name of an error', () => {
  expect(lines.length).toBeGreaterThan(8);
  for (const [file, args] of lines) {
    const found = parts(args);
    expect(found, `${file}: ${args}`).not.toBeNull();
    for (const [key, value] of Object.entries(found!)) expect(MAY[key]?.test(value), `${file}: ${key}: ${value}`).toBe(true);
  }
});

test('the check finds a line that would hold what was read', () => {
  const passes = (args: string): boolean => Object.entries(parts(args) ?? { none: '' }).every(([key, value]) => MAY[key]?.test(value) === true);
  expect(passes("JSON.stringify({ at: 'news', error: error.name }));")).toBe(true);
  for (const bad of ["JSON.stringify({ at: 'news', headline: item.headline }));", "JSON.stringify({ at: 'x', error: error.message }));", "JSON.stringify({ at: 'x', error: `no ${price}` }));", 'price);', 'JSON.stringify(row));', "JSON.stringify({ at: 'x', ...row }));"]) expect([bad, passes(bad)]).toEqual([bad, false]);
});
