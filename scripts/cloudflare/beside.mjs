// What else in the Cloudflare account could answer in our place or reach what is ours. For the hourly look (live.mjs) and for check-deploy-token.
// It only reads, with "Workers", Metadata Read-only, on the Entire Account, which the deploy token has (KICKOFF.md). Every answer holds the names
// of other projects, so nothing of it leaves this file but yes, no and "could not be told".
import { OWN, TARGETS, matches, namesFor, readConfig } from './lib.mjs';

/** Null for a Worker that was taken away while this looked: it holds nothing any more. */
const gone = e => { if (e.status === 404) return null; throw e; };

/** Everything a Worker holds: in its newest version, and in those that are live, which can be older ones. */
async function bindingsOf(cf, worker) {
  const newest = await cf.request('GET', `workers/scripts/${worker}/settings`).catch(gone);
  if (!newest) return [];
  if (!Array.isArray(newest.bindings)) throw new Error('no list of bindings');
  const { deployments = [] } = (await cf.request('GET', `workers/scripts/${worker}/deployments`).catch(gone)) ?? {};
  const live = await Promise.all((deployments[0]?.versions ?? []).map(v => cf.request('GET', `workers/scripts/${worker}/versions/${v.version_id}`)));
  return [...newest.bindings, ...live.flatMap(v => v.resources?.bindings ?? [])];
}

/** Whether no Worker but our two holds our databases, buckets or Workflows. */
export async function nobodyElseHolds(cf, config = readConfig()) {
  const names = TARGETS.map(t => namesFor(t, config)), ours = names.map(n => n.worker);
  const databases = (await cf.list('d1/database')).filter(d => names.some(n => n.database === d.name)).map(d => d.uuid), workers = (await cf.list('workers/scripts')).map(w => w.id);
  // A list without our own in it is not the whole list.
  if (databases.length !== names.length || !databases.every(Boolean) || !ours.every(w => workers.includes(w))) throw new Error('not the whole list');
  const isOurs = b => databases.includes(b.database_id ?? b.id) || names.some(n => n.bucket === b.bucket_name || n.workflows.includes(b.workflow_name));
  for (const worker of workers.filter(w => !ours.includes(w))) if ((await bindingsOf(cf, worker)).some(isOurs)) return false;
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
    // A route goes before a domain of the same address. One without a Worker leads past ours as well.
    if ((await cf.request('GET', `zones/${zone}/workers/routes`)).some(r => matches(r.pattern, host) && r.script !== worker)) return false;
  }
  return true;
}

/** True, false, or why it could not be told: `refused` or `unread`. What was found counts more than what could not be read. */
export async function nothingBeside(cf, config = readConfig()) {
  const all = await Promise.all([nobodyElseHolds, addressesAreOurs].map(asks => asks(cf, config).catch(e => ([401, 403].includes(e.status) ? 'refused' : 'unread'))));
  return [false, 'refused', 'unread'].find(x => all.includes(x)) ?? true;
}
