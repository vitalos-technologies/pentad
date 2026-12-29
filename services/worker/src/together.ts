/** Waits for all of them, so that one that fails or hangs keeps no other from its work. Every failure comes out: the first as the error, the others in the log. */
export async function together(...work: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(work)).flatMap(r => (r.status === 'rejected' ? [r.reason as unknown] : []));
  for (const error of failed.slice(1)) console.error(JSON.stringify({ at: 'together', error: error instanceof Error ? error.name : 'unknown' }));
  if (failed.length) throw failed[0];
}
