// A story's picture, fetched for the app (DAT-023, SEC-008), so that the phone asks nobody but Pentad and no page of ours loads
// anything from elsewhere. Only what is an image by its own first bytes goes on, under a type of ours; no header of the other side does.
export interface Picture { bytes: Uint8Array<ArrayBuffer>; type: string }

/** Where the news we may show keeps its pictures: Benzinga's, whose stories Alpaca passes on (docs.alpaca.markets, Historical news data). */
const HOSTS = ['cdn.benzinga.com'];
const MAX_BYTES = 2 * 1024 * 1024, TIMEOUT_MS = 8000;

export function isPictureAddress(address: string | null): address is string {
  if (address === null || !URL.canParse(address)) return false;
  const { protocol, hostname, port, username, password } = new URL(address);
  return protocol === 'https:' && !port && !username && !password && HOSTS.includes(hostname);
}

/** By the first bytes. SVG is none of them: it can hold a script. */
export function typeOf(b: Uint8Array): string | null {
  const starts = (at: number, ...bytes: number[]): boolean => bytes.every((v, k) => b[at + k] === v);
  if (starts(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return starts(0, 0x47, 0x49, 0x46, 0x38) ? 'image/gif' : null;
}

/** Null for anything but a whole image of a sensible size. Never throws. */
export async function fetchPicture(address: string, transport: typeof fetch = (...a) => fetch(...a)): Promise<Picture | null> {
  if (!isPictureAddress(address)) return null;
  try {
    // A redirect could lead anywhere, so none is followed. Cloudflare keeps a good answer for a day, so the other side is asked once, and no other: a fault that passes must not hide a picture.
    const res = await transport(address, { headers: { accept: 'image/webp,image/png,image/jpeg,image/gif' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86_400, '300-599': 0 } } });
    if (res.status !== 200 || !res.body) { await res.body?.cancel(); return null; }
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as ReadableStream<Uint8Array>) {
      size += part.length;
      if (size > MAX_BYTES) return null; // leaving the loop ends the download
      parts.push(part);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { bytes.set(part, at); at += part.length; }
    const type = typeOf(bytes);
    return type === null ? null : { bytes, type };
  } catch { return null; }
}
