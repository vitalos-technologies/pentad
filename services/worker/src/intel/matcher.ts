// What says whom a row of news is about, what kind of event it tells of and which copies are one story. The rules are in packages/core/src/intel, without
// any I/O; this is the one place where the engine takes them from, with their lists of names and sites.
import entities from '../../../../config/entities.json';
import sites from '../../../../config/intel-news-sites.json';
import { eventOf, type Told } from '@pentad/core/intel/events';
import { matchRow, type Entities, type Match, type StoryRow } from '@pentad/core/intel/match';
import { siteOf, type Site, type Sites } from '@pentad/core/intel/sites';
import { signature, titleKey } from '@pentad/core/intel/stories';

export interface Matcher {
  match: (row: StoryRow) => Match[];
  eventOf: (title: string, themes: readonly string[]) => Told;
  titleKey: (title: string) => string;
  signature: (title: string) => string;
  siteOf: (site: string) => Site;
}

export const matcher: Matcher = { match: row => matchRow(row, entities as unknown as Entities), eventOf, titleKey, signature, siteOf: site => siteOf(site, sites as unknown as Sites) };
