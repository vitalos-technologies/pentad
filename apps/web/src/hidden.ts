import { useState } from 'react';
import { money } from '@pentad/core/format';

const KEY = 'pentad:hide-amounts';
export const HIDDEN = '••••';

/** Whether money is hidden on this device (design/states.md, APP-015). A phone that refuses storage simply forgets. */
export function useHidden(): [boolean, () => void] {
  const [hidden, set] = useState(() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } });
  return [hidden, () => { set(!hidden); try { localStorage.setItem(KEY, hidden ? '0' : '1'); } catch { /* see above */ } }];
}

/** Formats what the Owner has, or hides it when the eye on Today is shut. Market prices are not his money and always show. */
export function useAmount(): (cents: number, format?: (cents: bigint) => string) => string {
  const [hidden] = useHidden();
  return (cents, format = money) => (hidden ? HIDDEN : format(BigInt(cents)));
}
