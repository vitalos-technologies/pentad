// A stand-in for the Cloudflare account around ours: our two Workers, another project's, and what each of them holds. No test by itself.
import { client } from '../cloudflare/lib.mjs';

/** What Cloudflare answers about the whole account. `over` changes a part; `refuse` holds a status for a question. Undefined for any other question. */
export function answerOf(p, over = {}) {
  if (over.refuse?.[p]) return over.refuse[p];
  const names = ['pentad-preview', 'pentad-prod', 'theirs'];
  const [, worker, what, version] = /^workers\/scripts\/([^/]+)\/(\w+)(?:\/([\w-]+))?$/.exec(p) ?? [];
  if (p === 'workers/scripts') return (over.workers ?? ['pentad', 'pentad-preview', 'theirs']).map(id => ({ id }));
  if (p === 'd1/database') return over.databases ?? names.map(name => ({ uuid: `id-of-${name}`, name }));
  if (p === 'workers/domains') return over.domains ?? [{ id: 'd', hostname: 'pentad.vitalos.co.uk', service: 'pentad', zone_id: 'zone', previews_enabled: false }, { id: 'e', hostname: 'other.vitalos.co.uk', service: 'theirs', zone_id: 'zone' }];
  if (p === 'zones/zone/workers/routes') return over.routes ?? [{ id: 'r', pattern: 'www.vitalos.co.uk/*', script: 'theirs' }];
  if (what === 'settings') return over.settings?.[worker] ?? { bindings: [] };
  if (what === 'deployments') return over.deployments?.[worker] ?? { deployments: [] };
  return what === 'versions' ? over.versions?.[version] : undefined;
}

/** A client of that account, with the list of what it was asked. */
export function account(over) {
  const asked = [];
  const cf = client({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) }, async (url, { method }) => {
    const p = url.replace('https://api.cloudflare.com/client/v4/', '').replace(/^accounts\/a{32}\//, '').split('?')[0], answer = answerOf(p, over);
    asked.push([method, p]);
    return typeof answer === 'number' || answer === undefined ? new Response(JSON.stringify({ success: false, errors: [{ code: 1 }] }), { status: answer ?? 404 }) : Response.json({ success: true, result: answer });
  });
  return Object.assign(cf, { asked });
}
