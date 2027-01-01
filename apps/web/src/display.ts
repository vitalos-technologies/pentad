import { useState } from 'react';
import { put } from './storage.ts';

/** Each is kept on this device as `pentad:<name>`, and stands on the page as `data-<name>` for the styles. */
const CHOICES = ['larger-rows', 'less-motion'] as const;
type Choice = (typeof CHOICES)[number];
const kept = (c: Choice): boolean => { try { return localStorage.getItem(`pentad:${c}`) === '1'; } catch { return false; } };
const draw = (c: Choice, on: boolean): void => { document.documentElement.toggleAttribute(`data-${c}`, on); };

/** At the start of the app, before anything is drawn: rows never grow under the eye. */
export const applyDisplay = (): void => CHOICES.forEach(c => draw(c, kept(c)));
/** One of them, and what turns it (APP-246). A phone that refuses storage has it until the app is closed. */
export function useDisplay(c: Choice): [boolean, () => void] {
  const [on, set] = useState(() => kept(c));
  return [on, () => { set(!on); draw(c, !on); try { put(`pentad:${c}`, on ? '0' : '1'); } catch { /* see above */ } }];
}
