// What says whom a row of news is about, what kind of event it tells of and which copies are one story. The rules are in packages/core/src/intel, without
// any I/O; this is the one place where the engine takes them from. While there are none, no GDELT file is read: it could not be read again later for nothing.
import type { EventType } from '@pentad/shared/schemas';
import type { GkgRow } from '../providers/gdelt.ts';

export interface Matcher {
  match: (row: Pick<GkgRow, 'title' | 'url' | 'site' | 'organisations' | 'themes'>) => { symbol: string; confidence: number; state: 'counts' | 'aside'; why: string }[];
  eventOf: (title: string, themes: string[]) => { type: EventType | null; direction: -1 | 0 | 1 };
  titleKey: (title: string) => string;
  signature: (title: string) => string;
  siteOf: (site: string) => { owner: string; standing: 0 | 1 | 2 | 3 };
}

export const matcher: Matcher | null = null;
