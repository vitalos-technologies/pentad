// What else in the Cloudflare account could answer in our place or reach what is ours. For the hourly look (live.mjs) and for check-deploy-token.
// It only reads, with "Workers", Metadata Read-only, on the Entire Account, which the deploy token has (KICKOFF.md). Every answer holds the names
// of other projects, so nothing of it leaves this file but yes, no and "could not be told".
import { OWN, TARGETS, hostOf, matches, namesFor, readConfig } from './lib.mjs';

/** What each version of a Worker holds, live or not: one that is neither still runs under an address of its own. Null for a version without a list. */
async function versionsOf(cf, worker) {
  // A Worker that was taken away while this looked holds nothing any more.
  const rows = await cf.list(`workers/workers/${worker}/versions`).catch(e => { if (e.status === 404) return []; throw e; });
  return rows.map(({ bindings = null }) => bindings);
}

/** Whether no Worker but our two holds our databases, buckets or Workflows, or speaks to one of ours directly. */
export async function nobodyElseHolds(cf, config = readConfig()) {
  const names = TARGETS.map(t => namesFor(t, config)), ours = names.map(n => n.worker), databases = await cf.list('d1/database'), workers = (await cf.list('workers/workers')).map(w => w.name);
  if (!workers.every(Boolean)) throw new Error('a Worker without a name');
  const isDatabase = n => { const id = databases.find(d => d.name === n.database)?.uuid; return b => Boolean(id) && b.type === 'd1' && (b.database_id ?? b.id) === id; };
  const isBucket = n => b => b.type === 'r2_bucket' && b.bucket_name === n.bucket, isWorkflow = n => b => b.type === 'workflow' && n.workflows.includes(b.workflow_name);
  const kinds = names.map(n => [isDatabase(n), isBucket(n), isWorkflow(n)]);
  // First our own two, by the same way: what is not found where it surely is would not be found anywhere else either.
  for (const [k, n] of names.entries()) {
    const own = workers.includes(n.worker) ? (await versionsOf(cf, n.worker)).flat() : [];
    if (!kinds[k].every(is => own.some(b => b && is(b)))) throw new Error('our own could not be read');
  }
  const others = [];
  for (const worker of workers.filter(w => !ours.includes(w))) others.push(...await versionsOf(cf, worker));
  if (others.some(list => list?.some(b => kinds.flat().some(is => is(b)) || (b.type === 'service' && ours.includes(b.service))))) return false;
  // Cloudflare may leave the list out of a version that holds nothing. Left out of every one, it is not shown to us.
  if (others.length && !others.some(Boolean)) throw new Error('no version of another Worker has a list of bindings');
  return true;
}

/** Whether our own address leads to our Worker and nowhere else, and no other address leads to one of our two. */
export async function addressesAreOurs(cf, config = readConfig()) {
  const ours = TARGETS.map(t => namesFor(t, config).worker), domains = await cf.list('workers/domains');
  const isRight = d => OWN[d.service] === d.hostname && d.previews_enabled !== true;
  if (domains.some(d => (ours.includes(d.service) || Object.values(OWN).some(host => matches(d.hostname, host))) && !isRight(d))) return false;
  for (const [worker, host] of Object.entries(OWN)) {
    const zone = domains.find(d => d.hostname === host)?.zone_id;
    if (!zone) return false;
    // A route goes before a domain of the same address. One without a Worker leads past ours as well, and one from another address to ours has no business there.
    const isWell = r => (r.script === worker ? hostOf(r.pattern) === host : !matches(r.pattern, host) && !ours.includes(r.script));
    if (!(await cf.request('GET', `zones/${zone}/workers/routes`)).every(isWell)) return false;
  }
  return true;
}

/** True, false, or why it could not be told: `refused` or `unread`. What was found counts more than what could not be read. */
export async function nothingBeside(cf, config = readConfig()) {
  const all = await Promise.all([nobodyElseHolds, addressesAreOurs].map(asks => asks(cf, config).catch(e => ([401, 403].includes(e.status) ? 'refused' : 'unread'))));
  return [false, 'refused', 'unread'].find(x => all.includes(x)) ?? true;
}
