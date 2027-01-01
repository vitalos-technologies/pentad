// One file out of a zip with one entry, while it comes in (ARC-006). Nothing is held but the piece that is being read.
import { BadRow } from './check.ts';

/** Nothing this large is ever sent; more is a mistake or a trick, and is given up on. */
const MOST_ZIPPED = 24 * 1024 * 1024, MOST_OPEN = 80 * 1024 * 1024;
const HEAD = 30;

/** A zip's first header says how long the file in it is. The list at the end of the zip is not needed, and the stream is cut before it: what opens the file takes nothing after it. */
export function unzipped(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let left = -1, open = 0, expected = 0, broke: { error: unknown } | null = null;
  /** An answer that breaks off says nothing about the file: that error goes through as it is, so that the file is asked for again. */
  const next = async (): Promise<ReadableStreamReadResult<Uint8Array>> => { try { return await reader.read(); } catch (error) { broke = { error }; throw error; } };
  /** Reads on until the header is there, and gives back what came after it. */
  const begin = async (): Promise<Uint8Array> => {
    let held = new Uint8Array(0);
    for (;;) {
      if (held.length >= HEAD) {
        const v = new DataView(held.buffer, held.byteOffset), whole = HEAD + v.getUint16(26, true) + v.getUint16(28, true);
        if (v.getUint32(0, true) !== 0x04034b50 || v.getUint16(8, true) !== 8 || (v.getUint16(6, true) & 0b1001) !== 0) throw new BadRow('not a zip with a packed file of known length');
        left = v.getUint32(18, true); expected = v.getUint32(22, true);
        if (left > MOST_ZIPPED || expected > MOST_OPEN) throw new BadRow('too large');
        if (held.length >= whole) return held.subarray(whole);
      }
      const { done, value } = await next();
      if (done) throw new BadRow('no zip');
      const more = new Uint8Array(held.length + value.length);
      more.set(held); more.set(value, held.length);
      held = more;
    }
  };
  const packed = new ReadableStream<Uint8Array>({
    async pull(c) {
      let piece: Uint8Array;
      if (left < 0) piece = await begin();
      else {
        const { done, value } = await next();
        if (done) throw new BadRow('cut off');
        piece = value;
      }
      if (piece.length) c.enqueue(piece.length > left ? piece.subarray(0, left) : piece);
      left -= Math.min(left, piece.length);
      if (left === 0) { c.close(); await reader.cancel().catch(() => undefined); }
    },
    cancel: reason => reader.cancel(reason),
  });
  const opened = packed.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      let got: ReadableStreamReadResult<Uint8Array>;
      try { got = await opened.read(); } catch (error) { throw broke ? broke.error : error instanceof BadRow ? error : new BadRow('cannot be opened'); }
      if (got.done) { if (open !== expected) throw new BadRow('not as long as it says'); c.close(); return; }
      open += got.value.length;
      if (open > MOST_OPEN) { await opened.cancel().catch(() => undefined); throw new BadRow('too large'); }
      c.enqueue(got.value);
    },
    cancel: reason => opened.cancel(reason),
  });
}

/** The lines of a stream as bytes, each only good until the next one is asked for. A line that never ends is no line. */
export async function eachLine(body: ReadableStream<Uint8Array>, line: (bytes: Uint8Array) => void, longest = 4 * 1024 * 1024): Promise<void> {
  const reader = body.getReader();
  let held: Uint8Array[] = [], length = 0;
  const joined = (last: Uint8Array): Uint8Array => {
    if (!held.length) return last;
    const all = new Uint8Array(length + last.length);
    let at = 0;
    for (const piece of [...held, last]) { all.set(piece, at); at += piece.length; }
    held = []; length = 0;
    return all;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      let from = 0;
      for (let end = value.indexOf(10); end >= 0; end = value.indexOf(10, from)) {
        line(joined(value.subarray(from, end)));
        from = end + 1;
      }
      if (from < value.length) { held.push(value.slice(from)); length += value.length - from; }
      if (length > longest) throw new BadRow('a line without an end');
    }
    if (length) line(joined(new Uint8Array(0)));
  } finally { await reader.cancel().catch(() => undefined); }
}
