// When the run starts (ARC-002, ARC-003). Cron Triggers are in UTC and London changes its clocks, so two crons fire and one counts.
const LONDON = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export function london(ms: number): { date: string; time: string } {
  const p = Object.fromEntries(LONDON.formatToParts(ms).map(({ type, value }) => [type, value]));
  return { date: `${p.year ?? ''}-${p.month ?? ''}-${p.day ?? ''}`, time: `${p.hour ?? ''}:${p.minute ?? ''}` };
}

/** The London date to run for when this cron is the one, or null. */
export function runDate(scheduledMs: number, startsAt: string): string | null {
  const { date, time } = london(scheduledMs);
  return time === startsAt ? date : null;
}
