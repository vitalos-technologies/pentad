// What says whom a row of news is about, what kind of event it tells of and which copies are one story. The rules are in packages/core/src/intel, without
// any I/O; this is the one place where the engine takes them from, with their lists of names and sites.
import entities from '../../../../config/entities.json' with { type: 'json' };
import sites from '../../../../config/intel-news-sites.json' with { type: 'json' };
import { eventOf, type Told } from '@pentad/core/intel/events';
import { matchRow, type Match, type StoryRow } from '@pentad/core/intel/match';
import { checkNames } from '@pentad/core/intel/names';
import { siteOf, type Site } from '@pentad/core/intel/sites';
import { signature, titleKey } from '@pentad/core/intel/stories';
import { shownNames } from '../storage/names.ts';

export interface Matcher {
  match: (row: StoryRow, misfits?: ReadonlySet<string>) => Match[];
  eventOf: (title: string, themes: readonly string[]) => Told;
  titleKey: (title: string) => string;
  signature: (title: string) => string;
  siteOf: (site: string) => Site;
}

export const matcher: Matcher = { match: (row, misfits) => matchRow(row, entities, misfits), eventOf, titleKey, signature, siteOf: site => siteOf(site, sites) };

const byName = new Map(entities.names.map(n => [n.symbol, n]));
/** Whether a headline names the stock that a wire has tagged it with. One that config/entities.json doesn't know keeps its tag. */
export function bearsOut(symbol: string, headline: string): boolean {
  const of = byName.get(symbol);
  return !of || matchRow({ title: headline, url: '', site: '', organisations: of.legal, themes: [] }, entities).some(m => m.symbol === symbol);
}

/** The symbols of today's list whose company there isn't the one described in config/entities.json: a ticker can pass to another firm. Nothing is collected about them until that is put right. */
export const misfitsOf = async (db: D1Database): Promise<Set<string>> => new Set(checkNames([...(await shownNames(db)).values()].filter(n => n.current), entities).map(m => m.symbol));
