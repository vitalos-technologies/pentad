// The one way to Workers' own logs (OPS-003, OPS-004, SEC-013). Every line is one JSON object with `at`, the part that speaks, and
// only the fields named here. An error gives its name and never its message: a message can quote data, an address or a key. The lint
// rule `no-console` holds that nothing else in the Worker writes a line.

/** `run` and `step`: which run, and where in it. The rest says what it was about, by id or by name. */
export interface About { run?: string; step?: string; order?: string; symbol?: string; part?: string; signal?: string; path?: string; cron?: string; note?: string; ms?: number; sql?: string; /** What a broker answered: the HTTP status, and its own number for what is wrong. */ answer?: number; code?: number | undefined }
const FIELDS = ['run', 'step', 'order', 'symbol', 'part', 'signal', 'path', 'cron', 'note', 'ms', 'sql', 'answer', 'code'] as const satisfies readonly (keyof About)[];

const LONGEST = 160, LEFT_OUT = '(left out)';
/** Too long in one piece to be an id of ours, or an address: a key, a token or somebody's data that has no place here. */
const SUSPICIOUS = /[A-Za-z0-9+/_=]{33,}|[^\s@/]+@[^\s@/]+\.[^\s@/]+|\bBearer\b/i;
const clean = (v: unknown): string | number => {
  if (typeof v === 'number') return v;
  const text = String(v); // whatever a row held after all: a second error here would hide the first
  return SUSPICIOUS.test(text) ? LEFT_OUT : text.slice(0, LONGEST);
};

function line(at: string, about: About, error?: string): string {
  // Read by name, one by one: whatever else an object carries never gets into the line.
  const said = FIELDS.flatMap(f => { const v = about[f]; return v === undefined ? [] : [[f, clean(v)] as const]; });
  return JSON.stringify({ at, ...Object.fromEntries(said), ...(error !== undefined && { error: clean(error) }) });
}

export const nameOf = (error: unknown): string => (error instanceof Error ? error.name : 'unknown');
export const logError = (at: string, error: unknown, about: About = {}): void => { console.error(line(at, about, nameOf(error))); };
/** Something that went wrong without an error, in words of our own. */
export const logFault = (at: string, what: string, about: About = {}): void => { console.error(line(at, { ...about, note: what })); };
export const logWarning = (at: string, about: About): void => { console.warn(line(at, about)); };
