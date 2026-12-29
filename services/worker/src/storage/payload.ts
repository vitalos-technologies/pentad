// Storing what a provider sent (ARC-006). Up to 8 MB is read, stored and handed back for parsing. Anything larger goes
// to R2 in parts as it arrives and is never held whole or parsed, because a Worker has 128 MB for everything.
export const MAX_PARSED_BYTES = 8 * 1024 * 1024;

export type Payload = { parsed: true; bytes: number; text: string } | { parsed: false; bytes: number };

export async function storePayload(bucket: R2Bucket, key: string, body: ReadableStream<Uint8Array>, max = MAX_PARSED_BYTES): Promise<Payload> {
  const reader = body.getReader();
  const part = new Uint8Array(max);
  let filled = 0, total = 0;
  let left: Uint8Array = new Uint8Array(0);
  /** Fills `part` from the stream. True when it is full, false when the stream ended first. */
  const fill = async (): Promise<boolean> => {
    filled = 0;
    for (;;) {
      const take = Math.min(left.length, max - filled);
      part.set(left.subarray(0, take), filled);
      filled += take;
      left = left.subarray(take);
      if (filled === max) return true;
      const { done, value } = await reader.read();
      if (done) return false;
      total += value.length;
      left = value;
    }
  };
  /** Whether the stream still holds anything after a full part. */
  const more = async (): Promise<boolean> => {
    while (!left.length) {
      const { done, value } = await reader.read();
      if (done) return false;
      total += value.length;
      left = value;
    }
    return true;
  };

  if (!(await fill()) || !(await more())) {
    const whole = part.slice(0, filled);
    await bucket.put(key, whole);
    return { parsed: true, bytes: filled, text: new TextDecoder().decode(whole) };
  }

  const upload = await bucket.createMultipartUpload(key);
  try {
    const parts = [];
    let another = true;
    while (another) {
      parts.push(await upload.uploadPart(parts.length + 1, part.slice(0, filled)));
      another = await more();
      if (another) await fill();
    }
    await upload.complete(parts);
  } catch (error) {
    await upload.abort();
    throw error;
  }
  return { parsed: false, bytes: total };
}
