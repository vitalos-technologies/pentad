/** A UTC time in the one form that is stored, so that comparing the text compares the times. Anything else is an error. */
export function instant(at: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(at)) throw new RangeError('not a UTC time');
  return new Date(at).toISOString();
}
