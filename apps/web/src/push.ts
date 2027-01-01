import { useCallback, useEffect, useState } from 'react';
import type { PushDevice, PushKey } from '@pentad/shared/schemas';
import { read } from './api.ts';
import { put } from './storage.ts';

const able = (): boolean => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array): boolean => { const x = a ? new Uint8Array(a) : null; return x?.length === b.length && x.every((v, k) => v === b[k]); };
const bytes = (key: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

// The address at which Pentad said it can reach this phone. That the browser agreed says nothing about the Worker.
const STORED = 'pentad:push-stored';
const stored = (): string | null => { try { return localStorage.getItem(STORED); } catch { return null; } };

/** Whether anything can come to this phone at all: without its permission nothing does. With it nobody here knows for sure: it may have been removed from another device, and a sign-out clears what is stored above. */
export const mayCome = (): boolean => 'Notification' in window && Notification.permission === 'granted';

/** How the list of devices names this one: the start of the SHA-256 of its address. A sign-out clears what is stored, and then the browser's own subscription has it. Null with neither. */
export async function ownMark(): Promise<string | null> {
  const address = stored() ?? (able() ? (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.endpoint : null);
  if (!address) return null;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address))), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** Asks for permission, and gives what the Worker needs to reach this phone. A text is why it could not. */
async function join(key: string): Promise<PushDevice | string> {
  if (!able()) return window.matchMedia('(display-mode: standalone)').matches ? 'This browser cannot show notifications.' : 'This browser cannot show notifications. On an iPhone, add Pentad to the Home Screen first and open it from there.';
  // Asked first, while the tap still counts: a browser may refuse to ask later on.
  if ((await Notification.requestPermission()) !== 'granted') return "Notifications are off for Pentad on this phone. Turn them on in the phone's settings, then try again.";
  try {
    if (!(await navigator.serviceWorker.getRegistration())) return 'Pentad has not finished installing on this phone. Close it, open it and try again.';
    const { pushManager } = await navigator.serviceWorker.ready;
    const wanted = bytes(key), old = await pushManager.getSubscription();
    // Agreed to with another key, it can never be reached again.
    if (old && !same(old.options.applicationServerKey, wanted)) await old.unsubscribe();
    const { endpoint, keys } = (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted })).toJSON();
    if (endpoint && keys?.p256dh && keys.auth) return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
  } catch { /* told below */ }
  return 'This phone could not turn notifications on. Try again.';
}

interface Phone {
  /** False until it is known whether anything can be sent. */
  ready: boolean;
  /** Whether this phone itself can be reached. Null while that is not known, and on the sample. */
  here: boolean | null;
  /** The browser did agree, and only Pentad's own note of it is gone, as after a sign-out. Then it may well be reached. */
  unsure: boolean;
  /** Only ever from a tap (ALR-002). On the sample nothing is sent, so nothing is asked. */
  join: () => Promise<PushDevice | null | string>;
  /** What the Worker made of it: only its yes counts. */
  settle: (device: PushDevice, kept: boolean) => void;
}

export function usePhone(sample: boolean): Phone {
  const [key, setKey] = useState<string | null | undefined>(undefined);
  /** Each failed read is followed by another at the next tap. */
  const [tries, again] = useState(0), [failed, setFailed] = useState(false);
  const [here, setHere] = useState<boolean | null>(null), [unsure, setUnsure] = useState(false);
  useEffect(() => {
    if (sample) return;
    const still = { current: true };
    void (async () => {
      const got = await read<PushKey>('/api/push/key');
      // An answer the phone kept from before says nothing about now. Missing: a Worker without the route yet.
      const known = (got.state === 'ready' && got.saved === null) || got.state === 'missing';
      const now = got.state === 'ready' ? got.data.key : null;
      const old = now && able() ? await navigator.serviceWorker.getRegistration().then(r => r?.pushManager.getSubscription()).catch(() => null) : null;
      if (!still.current) return;
      setKey(now);
      setFailed(!known);
      if (!now) return;
      const agreed = able() && Notification.permission === 'granted' && old !== null && old !== undefined && same(old.options.applicationServerKey, bytes(now));
      setHere(agreed && old.endpoint === stored());
      setUnsure(agreed && stored() === null);
    })();
    return () => { still.current = false; };
  }, [sample, tries]);
  const start = useCallback(async (): Promise<PushDevice | null | string> => {
    if (sample) return null;
    if (failed) { again(n => n + 1); return 'Notifications could not be checked. Try again.'; }
    return key ? join(key) : 'Pentad cannot send notifications yet.';
  }, [sample, key, failed]);
  const settle = useCallback((device: PushDevice, kept: boolean): void => {
    if (kept) try { put(STORED, device.endpoint); } catch { /* then it asks to be turned on here again, which does no harm */ }
    setHere(kept || stored() === device.endpoint);
  }, []);
  return { ready: sample || key !== undefined, here, unsure, join: start, settle };
}
