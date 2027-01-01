// US market times (DAT-015). The calendar gives New York clock times; everything stored is UTC.
const NEW_YORK = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** New York's date and clock at a moment, as "YYYY-MM-DDTHH:MM:SS". */
export function newYorkClock(ms: number): string {
  const p = Object.fromEntries(NEW_YORK.formatToParts(ms).map(({ type, value }) => [type, value]));
  return `${p.year ?? ''}-${p.month ?? ''}-${p.day ?? ''}T${p.hour ?? ''}:${p.minute ?? ''}:${p.second ?? ''}`;
}

/** The UTC time of a New York clock time in market hours, when the clocks never change. */
export function fromNewYork(date: string, clock: string): string {
  const asUtc = Date.parse(`${date}T${clock}:00Z`);
  const offset = Date.parse(`${newYorkClock(asUtc)}Z`) - asUtc;
  return new Date(asUtc - offset).toISOString();
}

const LONDON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
/** The UTC time of a London clock time by day, when the clocks never change. */
export function fromLondon(date: string, clock: string): string {
  const asUtc = Date.parse(`${date}T${clock}:00Z`), [h, m] = LONDON.format(asUtc).split(':').map(Number) as [number, number], ahead = h * 60 + m - (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)));
  // From 23:00 in summer London reads the next day already.
  return new Date(asUtc - (ahead < 0 ? ahead + 1440 : ahead) * 60_000).toISOString();
}
