import { logError } from './log.ts';

/** Waits for all of them, so that one that fails or hangs keeps no other from its work. Every failure comes out: the first as the error, the others in the log. */
export async function together(...work: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(work)).flatMap(r => (r.status === 'rejected' ? [r.reason as unknown] : []));
  for (const error of failed.slice(1)) logError('together', error);
  if (failed.length) throw failed[0];
}
