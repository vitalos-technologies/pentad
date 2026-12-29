// The fact sheet: the only thing a research agent ever reads (docs/31-agents.md section 3).

/** The source of a count of headlines. What it says is only as good as the news, so an answer must say it comes from there. */
export const FROM_HEADLINES = 'from headlines';

export interface FactItem {
  id: string;
  /** 'check' is one research check's validated result, on the manager's sheet only. Its own words say what it measures. */
  kind: 'metric' | 'analyst' | 'event' | 'filing' | 'check';
  label: string;
  /** Written by code exactly as the Owner would read it (AGT-011). */
  value: string;
  period?: string;
  source: string;
  /** When the fact was published or filed. */
  date: string;
}

/** Provider text, stripped and capped by code before it gets here (AGT-010). */
export interface NewsItem {
  id: string;
  kind: 'news' | 'post';
  headline: string;
  summary: string;
  published: string;
  source: string;
}

export type SheetItem = FactItem | NewsItem;

export interface FactSheet {
  symbol: string;
  name: string;
  asset_class: 'us_equity' | 'crypto';
  as_of: string;
  items: SheetItem[];
}
