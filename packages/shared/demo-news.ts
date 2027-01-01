// Screen 07 from sample data (APP-305): the mockup's four stories as they would come with the evening run, and outlets that don't exist with stories that never
// happened, in a country that is on no map. Put together by the same rules as real ones.
import { editionOf, listOf, type Development } from '@pentad/core/news/edition';
import demo from './fixtures/demo.json' with { type: 'json' };
import { assetOf, bps, envelope, named, type Mode } from './demo-common.ts';
import { demoReading, GDELT } from './demo-intelligence.ts';
import type { News, NewsItem, NewsOutlet, NewsTab } from './schemas/index.ts';

const NOW = Date.parse(demo.meta.as_of), held = new Set(demo.portfolio.holdings.map(h => h.symbol)), pinned = new Set([...demo.watchlist.items.map(i => i.symbol), ...demo.proposals.filter(p => p.status === 'awaiting_approval').map(p => p.symbol)]);
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
const nameOf = (symbol: string, colour: string | null = null): NewsItem['names'][number] => ({ ...named(symbol), held: held.has(symbol), mine: held.has(symbol) || pinned.has(symbol), colour: colour as 'blue' | null, change_bps: bps(assetOf(symbol).change_pct) });

const outlet = (id: string, name: string, initials: string, cover: NewsOutlet['cover']): NewsOutlet => ({ id, name, initials, cover, site: null, at: ago(4), state: 'ok' });
export const demoOutlets = [
  outlet('tidewater', 'Tidewater Post', 'TP', 'navy'), outlet('lantern', 'Lantern Business', 'LB', 'wine'), outlet('quayside', 'Quayside Times', 'QT', 'pine'),
  outlet('northfold', 'Northfold News', 'NN', 'slate'), outlet('cointide', 'Cointide', 'CT', 'plum'),
];

/** How many minutes ago, the headline, and whom it is about. */
const TOLD: Record<string, readonly (readonly [minutes: number, headline: string, about?: string])[]> = {
  tidewater: [
    [38, 'Ferry builders win their largest order in a decade'], [205, 'Norland shares close higher in the last full week of the year'], [780, 'Norland central bank holds rates and hints at a spring cut'],
    [680, 'Luma Networks opens second plant in the north', 'LUMA'], [1290, 'Coffee growers plan for another dry spring'], [1700, 'The small ports that want their night trains back'],
  ],
  lantern: [
    [52, 'Three hospital groups sign up to one digital record'], [160, 'Why warehouse rents are falling for the first time in six years'], [760, 'Norland central bank holds rates, hints at spring cut'],
    [610, 'Two family grocers agree to merge, with 140 shops between them'], [1100, 'Packaging makers pass on lower costs'], [1500, 'A quiet year for big takeovers ends with a small one'],
  ],
  quayside: [
    [71, 'Dockworkers and terminals reach a two-year pay deal'], [290, 'Investors return to green bonds after a slow autumn'], [800, 'Central bank of Norland holds rates and hints at spring cut'], [930, 'Shipyards look for 4,000 welders before summer'], [1400, 'Toy sellers count on a late rush'],
  ],
  northfold: [
    [150, 'Volt Labs to test its new battery in city buses', 'VOLT'], [640, 'Luma Networks opens a second plant in the north', 'LUMA'], [450, 'Rail freight prices settle after a hard December'], [1010, 'Glass recyclers ask for clearer rules on imports'],
  ],
  cointide: [
    [500, 'Orbit network moves its next upgrade to February', 'ORBT'], [400, 'Exchanges agree on one format for proof of reserves'], [980, 'Stablecoin volumes reach a new high in Norland'],
  ],
};
const { feature, latest } = demo.news;
const evening = (k: number, n: { symbol: string; age: string; headline: string; image: string }, more: Pick<NewsItem, 'used_by'> & { colour: string }): NewsItem => ({
  id: `news_demo_${k}`, kind: 'company', source: null, outlet: null, also: [], names: [nameOf(n.symbol, more.colour)], published_at: ago(Number.parseInt(n.age, 10) * 60), headline: n.headline, standfirst: null,
  url: null, page: null, image: `/sample/${n.image}`, used_by: more.used_by, reading: null, saved: false,
});
const stories: NewsItem[] = [
  evening(0, { ...feature, headline: feature.headline.replace('guidance as', 'guidance\nas') }, { colour: 'purple', used_by: 'fundamentals' }), // broken where the mockup breaks it
  ...latest.map((n, k) => evening(k + 1, n, { colour: n.color, used_by: null })),
  ...demoOutlets.flatMap(({ id, name }) => TOLD[id]!.map(([minutes, headline, about], k): NewsItem => ({
    id: `${id}_demo_${k}`, kind: 'outlet', source: name, outlet: id, also: [], names: about ? [nameOf(about)] : [], published_at: ago(minutes), headline, standfirst: null,
    url: `https://example.com/${id}/${k}`, page: null, image: null, used_by: null, reading: null, saved: null,
  }))),
];

export const demoSections: readonly string[] = ['all', 'names', 'crypto', 'saved', ...demoOutlets.map(o => o.id)];
/** What the engine makes of a stock, once for each, beside a story about it alone. */
const withReadings = (all: readonly Development<NewsItem>[], said = new Set<string>()): Development<NewsItem>[] => all.map(s => { const [one, other] = s.names; if (!one || other || said.has(one.symbol)) return s; said.add(one.symbol); return { ...s, reading: demoReading(one.symbol) }; });
/** Nothing is saved in the sample. No such section: All. */
export function demoNews(mode: Mode, wanted: NewsTab = 'all'): News {
  const tab = demoSections.includes(wanted) ? wanted : 'all';
  const now = demo.meta.as_of, coins = new Set(['cointide', ...Object.keys(demo.assets).filter(s => assetOf(s).sub.endsWith('Crypto'))]);
  const said = new Set<string>(), edition = tab === 'all' ? editionOf(stories, demoOutlets.map(o => o.id), now) : null, told = tab === 'all' || tab === 'saved' ? [] : listOf(stories, tab, coins, now);
  if (edition) Object.assign(edition, { lead: edition.lead && withReadings([edition.lead], said)[0], yours: withReadings(edition.yours, said), top: withReadings(edition.top, said) });
  const list = demoOutlets.some(o => o.id === tab) ? told : withReadings(told);
  return { ...envelope(mode), tab, waits: false, alpaca: { at: ago(4), state: 'ok' }, sections: ['names', 'crypto'], outlets: demoOutlets, edition, list, credit: [...(edition ? [edition.lead, ...edition.yours, ...edition.top] : []), ...list].some(s => s?.reading) ? GDELT : null };
}
