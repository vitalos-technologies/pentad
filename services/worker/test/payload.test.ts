// ARC-006: up to 8 MB is read and may be parsed; one byte more goes to R2 in parts and is never handed back.
// DAT-002: both are gzipped, and unzip to exactly what came.
import { env } from 'cloudflare:workers';
import { expect, test, vi } from 'vitest';
import { MAX_PARSED_BYTES, storePayload } from '../src/storage/payload.ts';

/** Printable, different at every position, and hard to squeeze: gzip must still leave more than one part. */
const byteAt = (k: number): number => {
  let x = Math.imul(k ^ (k >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return 33 + (((x ^ (x >>> 15)) >>> 0) % 89);
};
/** Made once: byte by byte it takes most of the time these tests have. */
const ALL = new Uint8Array(2 * MAX_PARSED_BYTES + 1);
for (let k = 0; k < ALL.length; k++) ALL[k] = byteAt(k);
const hash = async (b: Uint8Array): Promise<string> => new Uint8Array(await crypto.subtle.digest('SHA-256', b)).join();
/** `size` bytes, each telling its position, in chunks that never line up with a part. */
const stream = (size: number, chunk = 700_001): ReadableStream<Uint8Array> => {
  let at = 0;
  return new ReadableStream({
    pull(c) {
      if (at >= size) { c.close(); return; }
      const n = Math.min(chunk, size - at);
      c.enqueue(ALL.slice(at, at + n));
      at += n;
    },
  });
};
const stored = async (key: string, size: number): Promise<void> => {
  const bytes = new Uint8Array(await new Response((await env.RAW.get(key))!.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  expect(bytes.length).toBe(size);
  expect(await hash(bytes)).toBe(await hash(ALL.subarray(0, size)));
};

test.each([0, 1, MAX_PARSED_BYTES - 1, MAX_PARSED_BYTES])('%i bytes: stored whole and handed back', async size => {
  const got = await storePayload(env.RAW, `small-${size}`, stream(size));
  expect([got.parsed, got.bytes, got.parsed && got.text.length]).toEqual([true, size, size]);
  await stored(`small-${size}`, size);
});

// 30 seconds: packing and unpacking 16 MB is all work for the processor, and a machine that runs four suites at once took over 5.
test.each([MAX_PARSED_BYTES + 1, 2 * MAX_PARSED_BYTES, 2 * MAX_PARSED_BYTES + 1])('%i bytes: stored whole, never handed back', async size => {
  expect(await storePayload(env.RAW, `large-${size}`, stream(size))).toEqual({ parsed: false, bytes: size });
  await stored(`large-${size}`, size);
  if (size >= 2 * MAX_PARSED_BYTES) expect((await env.RAW.head(`large-${size}`))!.size).toBeGreaterThan(MAX_PARSED_BYTES); // really in more than one part
}, 30_000);

test('a stream that breaks half way leaves nothing behind', async () => {
  let sent = 0;
  const broken = new ReadableStream<Uint8Array>({ pull(c) { if ((sent += 1_000_000) > 12_000_000) c.error(new Error('cut off')); else c.enqueue(new Uint8Array(1_000_000)); } });
  const start = env.RAW.createMultipartUpload.bind(env.RAW);
  const abort = vi.fn();
  const bucket = { put: vi.fn(), createMultipartUpload: async (key: string) => { const u = await start(key); return { uploadPart: u.uploadPart.bind(u), complete: u.complete.bind(u), abort: () => { abort(); return u.abort(); } }; } } as unknown as R2Bucket;
  await expect(storePayload(bucket, 'broken', broken)).rejects.toThrow('cut off');
  expect(abort).toHaveBeenCalledOnce(); // or its parts would stay, unseen and paid for
  expect(await env.RAW.head('broken')).toBeNull();
});
