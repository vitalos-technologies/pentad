// The fact sheet: the only thing a research agent ever reads (docs/31-agents.md section 3).

export interface FactItem {
  id: string;
  kind: 'metric' | 'analyst' | 'event' | 'filing';
  /** What it is, for the code that writes about it (write.ts). */
  fact: string;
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

/** What the company told the SEC of something grave (ADR-024). It is stored with the sheet and never sent to the model: only code reads it. */
export type ToldSec = { state: 'read'; events: { item: string; date: string; /** The first day on which it stands no more. */ until: string }[] } | { state: 'not known' } | { state: 'files other forms' };

export interface FactSheet {
  symbol: string;
  name: string;
  asset_class: 'us_equity' | 'crypto';
  as_of: string;
  items: SheetItem[];
  /** On the Fundamentals sheet of a share. */
  told_sec?: ToldSec;
}
/** What the model is asked about: the sheet without what only code reads. */
export const forModel = ({ symbol, name, asset_class, as_of, items }: FactSheet): FactSheet => ({ symbol, name, asset_class, as_of, items });
