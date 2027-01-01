import { NOW } from './api.ts';
import { sendWaiting } from './skip.ts';
import { clearPhone } from './storage.ts';

const NO_ANSWER_MS = 15_000;
const ask = (path: string): Promise<Response> => fetch(path, { redirect: 'manual', cache: 'no-store', headers: { accept: 'application/json', 'pentad-visible': '0' }, signal: AbortSignal.timeout(NO_ANSWER_MS) });

/**
 * Ends the sign-in at Cloudflare, whose cookie no page can delete by itself, and then asks the Worker. Only its refusal counts as signed out:
 * without a connection, or when Cloudflare did not do it, the sign-in still stands.
 */
export async function endSignIn(): Promise<boolean> {
  try { await ask('/cdn-cgi/access/logout'); } catch { /* the question below tells */ }
  try { const { type, status } = await ask(NOW); return type === 'opaqueredirect' || status === 401 || status === 403; } catch { return false; }
}
/** The phone first, also without a connection. A skip that still waited for its Undo goes out while there is a sign-in. */
export async function signOut(): Promise<boolean> {
  const skipped = sendWaiting();
  clearPhone();
  await skipped;
  return endSignIn();
}
