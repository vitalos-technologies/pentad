// What a screen shows of a provider's answer between two evenings (DAT-061, DAT-062): one file in R2 for each question, under a fixed name, which the next answer
// takes the place of (DAT-063). It is no record: the evening run fetches and keeps its own. No agent, rule, reading or order reads here, it holds no more than the screen
// shows, and it goes a day after the screen was last answered anew.
const FOLDERS = ['lines/', 'news/'], DAY = 86_400_000;
/** So long one may be asking. By then its answer is there, or it came to nothing and the next one asks. */
const ASKING_MS = 30_000, LOOK_MS = 250, PATIENCE_MS = 5000;
const signOf = (key: string): string => `${key}.asking`;

/** Null when there is none, and for one that can't be read: the next answer takes its place. */
export async function screenFile<T>(bucket: R2Bucket, key: string): Promise<T | null> {
  try { return await (await bucket.get(key))?.json<T>() ?? null; } catch { return null; }
}

/** True for the first who wants to ask. A bucket that doesn't answer keeps nobody from asking. */
async function isFirst(bucket: R2Bucket, key: string, now: number): Promise<boolean> {
  try {
    const sign = await bucket.head(signOf(key)), since = sign ? now - Number(sign.customMetadata?.at) : Infinity;
    if (since >= 0 && since < ASKING_MS) return false;
    // Each sign has words of its own: whoever looked at the same moment finds another one than the one they saw.
    return await bucket.put(signOf(key), crypto.randomUUID(), { onlyIf: sign ? { etagMatches: sign.etag } : { etagDoesNotMatch: '*' }, customMetadata: { at: String(now) } }) !== null;
  } catch { return true; }
}

/**
 * One question at a time, however many open the screen at once: the first asks and writes its answer down. Whoever comes meanwhile is told what was known before
 * (`last`), and when nothing was, waits a little for the first one's answer.
 */
export async function askOnce<T>(bucket: R2Bucket, key: string, now: number, last: T | null, isAnswer: (file: T) => boolean, ask: () => Promise<T>): Promise<T | null> {
  if (await isFirst(bucket, key, now)) {
    const file = await ask();
    await bucket.put(key, JSON.stringify(file), { httpMetadata: { contentType: 'application/json' } }).catch(() => undefined);
    return file;
  }
  if (last !== null && isAnswer(last)) return last;
  for (let waited = 0; waited < PATIENCE_MS; waited += LOOK_MS) {
    await scheduler.wait(LOOK_MS);
    const file = await screenFile<T>(bucket, key);
    if (file !== null && isAnswer(file)) return file;
  }
  return last;
}

/** What no screen has asked anew for a day goes. */
export async function clearScreenFiles(bucket: R2Bucket, now: number): Promise<void> {
  for (const prefix of FOLDERS) {
    let cursor: string | undefined;
    do {
      const found = await bucket.list({ prefix, ...(cursor !== undefined && { cursor }) }), old = found.objects.filter(o => now - o.uploaded.getTime() > DAY).map(o => o.key);
      if (old.length) await bucket.delete(old);
      cursor = found.truncated ? found.cursor : undefined;
    } while (cursor !== undefined);
  }
}
