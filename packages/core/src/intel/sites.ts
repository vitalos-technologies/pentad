// Whose a site is and how it stands (docs/36-intelligence.md section 3, INT-022): ten stations of one owner are one voice.
export type Standing = 0 | 1 | 2 | 3;
export interface Sites { owners: Record<string, { standing: number; sites: string[]; other?: Record<string, number> }>; sites: Record<string, string[]> }
export interface Site { owner: string; standing: Standing }

const cache = new WeakMap<Sites, Map<string, Site>>();
const standing = (n: number): Standing => (n === 1 || n === 2 || n === 3 ? n : 0);
function known(sites: Sites): Map<string, Site> {
  const had = cache.get(sites);
  if (had !== undefined) return had;
  const all = new Map<string, Site>();
  for (const [n, list] of Object.entries(sites.sites)) for (const s of list) all.set(s, { owner: s, standing: standing(Number(n)) });
  for (const [owner, o] of Object.entries(sites.owners)) for (const s of o.sites) all.set(s, { owner, standing: standing(o.other?.[s] ?? o.standing) });
  cache.set(sites, all);
  return all;
}

/** "finance.yahoo.com" is found under "yahoo.com". A site nobody listed is its own owner and stands at 0. */
export function siteOf(site: string, sites: Sites): Site {
  const all = known(sites);
  const host = site.trim().toLowerCase().replace(/^www\./, '');
  for (let part = host; part.includes('.'); part = part.slice(part.indexOf('.') + 1)) {
    const hit = all.get(part);
    if (hit !== undefined) return hit;
  }
  return { owner: host, standing: 0 };
}
