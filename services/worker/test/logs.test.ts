// What the Worker writes to its log (ADR-013, docs/40-data-spec.md section 3): what failed, never what was read. No price, no
// headline, no provider's text and no message of an error, which can hold any of them. log.ts makes the line and is tested in
// log.test.ts; here every place that hands something to it is read, in the source.
import { expect, test } from 'vitest';
import wrangler from '../wrangler.jsonc?raw';
import own from '../package.json?raw';

const all = Object.entries(import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }));
/** Every call, up to its closing bracket: the function, then what is handed over. */
const callsIn = (text: string): [name: string, args: string][] => [...text.matchAll(/\blog(Error|Fault|Warning)\((?=['`"\w])/g)].map(m => {
  let depth = 1, k = m.index + m[0].length;
  const from = k;
  for (; depth && k < text.length; k++) depth += '({['.includes(text[k]!) ? 1 : ')}]'.includes(text[k]!) ? -1 : 0;
  return [m[1]!, text.slice(from, k - 1)];
});
const WORDS = /^'[^'`$]+'$/;
/** The value each field may have: a name or an id of ours, a number, our own SQL, or words of our own. */
const MAY: Record<string, RegExp> = {
  run: /^(?:runId|id)$/, step: /^(?:name|slot|'[^'`$]+')$/, part: /^(?:name|source)$/, signal: /^name$/, path: /^c\.req\.path$/, cron: /^event\.cron$/, order: /^order\.id$/, symbol: /^position\.symbol$/, ms: /^Math\.round\(ms\)$/,
  sql: /^sql\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\.slice\(0, 60\)$/, note: WORDS, code: /^codeOf\(body\)$/, answer: /^status$/,
};
/** What is wrong with a call, or null. logError gets the error itself, of which log.ts writes the name alone. */
function wrong([name, args]: readonly [string, string]): string | null {
  const [, at, rest = ''] = /^('[^']*'|[^,]+)(?:, ([\s\S]*))?$/.exec(args) ?? [];
  if (!at || !/^'[\w ]+'$/.test(at)) return 'where it is from is not a fixed word';
  let about = rest;
  if (name !== 'Warning') {
    const [, second, more = ''] = /^('[^']*'|\w+|[^{]+?)(?:, (\{[\s\S]*))?$/.exec(rest) ?? [];
    if (!second || !(name === 'Error' ? /^error$/ : WORDS).test(second)) return `${second ?? rest} is not ${name === 'Error' ? 'the error' : 'words of our own'}`;
    about = more;
  }
  if (!about) return name === 'Warning' ? 'it says nothing' : null;
  const inside = /^\{ (.*) \}$/.exec(about)?.[1];
  if (inside === undefined) return 'its fields are not written out';
  for (const field of inside.split(/, (?=\w+: |\.\.\.|\w+$)/)) {
    const [key, ...value] = field.split(': ');
    if (!MAY[key!]?.test(value.join(': '))) return `${field} may not be in a line`;
  }
  return null;
}

test('every line of the log is made of fixed words, a name or an id of ours, or the name of an error', () => {
  const calls = all.filter(([file]) => !file.endsWith('/log.ts')).flatMap(([file, text]) => callsIn(text).map(c => [file, c] as const));
  expect(calls.length).toBeGreaterThan(18);
  for (const [file, call] of calls) expect(wrong(call), `${file}: ${call.join('(')}`).toBeNull();
});

test('nothing writes to the log but log.ts, under any name', () => {
  expect(all.filter(([, text]) => /\bconsole\b/.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))).map(([file]) => file)).toEqual(['../src/log.ts']);
  expect(all.filter(([, text]) => /\blog(?:Error|Fault|Warning) as\b|import \* as \w+ from '[./]*log\.ts'/.test(text))).toEqual([]);
});

test('the check finds a line that would hold what was read', () => {
  const says = (text: string): (string | null)[] => callsIn(text).map(wrong);
  for (const good of ["logError('news', error);", "logError('run', error, { run: runId, step: 'broke off' });", "logFault('fills', 'a fill without a price', { order: order.id });", "logWarning('slow_query', { ms: Math.round(ms) });"]) expect(says(good), good).toEqual([null]);
  for (const bad of [
    "logError('news', error.message);", "logError('news', new Error(item.headline));", "logError('news', error, { note: item.headline });", "logError('news', error, { headline: item.headline });", "logError('news', error, row);", "logError('x', error, { ...row });", "logError('x', error, { run: runId, ...row });",
    "logError('x', error, { note });", 'logError(item.headline, error);', 'logError(`x ${price}`, error);', "logFault('x', `no ${price}`);", "logFault('x', item.headline);", "logFault('x', 'words', { symbol: item.symbol });", "logWarning('x', { note: `no ${price}` });", "logWarning('x', { sql: `${sql} ${values}` });", "logWarning('x', row);",
  ]) expect(says(bad), bad).toEqual([expect.any(String)]);
});

const PACKAGES = ['@anthropic-ai/sdk', '@pentad/core', '@pentad/shared', 'hono', 'jose', 'zod'];
test('OPS-004: the lines go to Workers\' own logs, and to nobody else', () => {
  const config = JSON.parse(wrangler.replace(/^\s*\/\/.*$/gm, '')) as { observability: unknown; env: Record<string, object> };
  expect(config.observability).toEqual({ enabled: true }); // no `destinations`: that is where Cloudflare would send them on
  for (const c of [config, ...Object.values(config.env)]) for (const key of ['logpush', 'tail_consumers', 'streaming_tail_consumers', 'analytics_engine_datasets']) expect(c).not.toHaveProperty(key);
  for (const c of Object.values(config.env)) expect(c).not.toHaveProperty('observability'); // it would take the place of the one above
  // A new package is a decision (SEC-009), and an error service would be one of these.
  expect(Object.keys((JSON.parse(own) as { dependencies: object }).dependencies).sort()).toEqual(PACKAGES);
});
