// The daily export (DAT-060, DBS-007): one file a London day in R2, the first of a month kept as that month's. Kept as docs/40
// section 8 says: 35 daily ones and 12 monthly ones, by number and not by age, so an export that stopped working never costs the last good one.
import { exportLines } from '../storage/export.ts';
import { onD1 } from '../storage/manifest.ts';
import { gzip, storeInParts } from '../storage/payload.ts';

const KEEP = { daily: 35, monthly: 12 } as const;
const PATTERN = { daily: /^exports\/daily\/\d{4}-\d{2}-\d{2}\.ndjson\.gz$/, monthly: /^exports\/monthly\/\d{4}-\d{2}\.ndjson\.gz$/ } as const;

export interface Exported { key: string; /** Tables with a row that cannot be put back. */ unfit: string[]; rows: number; bytes: number; /** What D1 says the database takes. */ databaseBytes: number }

export async function writeExport({ db, bucket }: { db: D1Database; bucket: R2Bucket }, londonDate: string, now: string): Promise<Exported> {
  const lines = exportLines(onD1(db), now), text = new TextEncoder();
  let last = '', unfit: string[] = [];
  // The next page is read only when the one before it has gone to R2, so the database is never in memory whole.
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      const next = await lines.next();
      if (next.done) { unfit = next.value; c.close(); return; }
      last = next.value;
      c.enqueue(text.encode(`${last}\n`));
    },
    async cancel() { await lines.return([]); },
  });
  const key = `exports/daily/${londonDate}.ndjson.gz`, month = `exports/monthly/${londonDate.slice(0, 7)}.ndjson.gz`;
  await storeInParts(bucket, key, gzip(body));
  const stored = await bucket.get(key);
  if (!stored) throw new Error('the export is not there after it was written');
  // One that cannot be restored takes no other's place.
  if (!unfit.length && await bucket.head(month) === null) await bucket.put(month, stored.body);
  const { counts } = JSON.parse(last) as { counts: Record<string, number> };
  if (!unfit.length) for (const kind of ['daily', 'monthly'] as const) await prune(bucket, kind);
  return { key, unfit, rows: Object.values(counts).reduce((a, b) => a + b, 0), bytes: stored.size, databaseBytes: (await db.prepare('SELECT 1').run()).meta.size_after };
}

/** Takes away the oldest beyond the number that is kept. Only files with exactly an export's name are ever looked at. */
async function prune(bucket: R2Bucket, kind: keyof typeof KEEP): Promise<void> {
  const keys: string[] = [];
  for (let cursor: string | undefined; ;) {
    const page = await bucket.list({ prefix: `exports/${kind}/`, ...(cursor && { cursor }) });
    keys.push(...page.objects.map(o => o.key).filter(k => PATTERN[kind].test(k)));
    if (!page.truncated) break;
    cursor = page.cursor;
  }
  const old = keys.sort().reverse().slice(KEEP[kind]);
  if (old.length) await bucket.delete(old);
}
