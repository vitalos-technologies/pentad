// Storing what a provider sent, gzipped (DAT-002, ARC-006). Up to 8 MB is read, stored and handed back for parsing.
// Anything larger goes to R2 in parts as it arrives and is never held whole or parsed, because a Worker has 128 MB for
// everything. Sizes are of the body as sent to us, before gzip.
export const MAX_PARSED_BYTES = 8 * 1024 * 1024;
/** R2 wants every part but the last to be the same size, and at least 5 MiB. */
const PART_BYTES = 8 * 1024 * 1024;

export type Payload = { parsed: true; bytes: number; text: string } | { parsed: false; bytes: number };

export const gzip = (body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> => body.pipeThrough(new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);

export async function storePayload(bucket: R2Bucket, key: string, body: ReadableStream<Uint8Array>, max = MAX_PARSED_BYTES): Promise<Payload> {
  const reader = body.getReader();
  const held: Uint8Array[] = [];
  let total = 0;
  while (total <= max) {
    const { done, value } = await reader.read();
    if (done) {
      const whole = new Uint8Array(total);
      let at = 0;
      for (const chunk of held) { whole.set(chunk, at); at += chunk.length; }
      await bucket.put(key, await new Response(gzip(new Blob([whole]).stream() as ReadableStream<Uint8Array>)).arrayBuffer());
      return { parsed: true, bytes: total, text: new TextDecoder().decode(whole) };
    }
    held.push(value);
    total += value.length;
  }

  const everything = new ReadableStream<Uint8Array>({
    async pull(c) {
      const first = held.shift();
      if (first) { c.enqueue(first); return; }
      const { done, value } = await reader.read();
      if (done) { c.close(); return; }
      total += value.length;
      c.enqueue(value);
    },
    cancel: reason => reader.cancel(reason),
  });
  await storeInParts(bucket, key, gzip(everything));
  return { parsed: false, bytes: total };
}

export async function storeInParts(bucket: R2Bucket, key: string, body: ReadableStream<Uint8Array>): Promise<void> {
  const reader = body.getReader();
  const upload = await bucket.createMultipartUpload(key);
  try {
    const parts: R2UploadedPart[] = [];
    const part = new Uint8Array(PART_BYTES);
    let filled = 0;
    const send = async (): Promise<void> => {
      parts.push(await upload.uploadPart(parts.length + 1, part.slice(0, filled)));
      filled = 0;
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (let at = 0; at < value.length;) {
        const take = Math.min(value.length - at, PART_BYTES - filled);
        part.set(value.subarray(at, at + take), filled);
        filled += take;
        at += take;
        if (filled === PART_BYTES) await send();
      }
    }
    if (filled) await send();
    await upload.complete(parts);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    await upload.abort();
    throw error;
  }
}
