// One object in an R2 bucket, written only when it is not there. Cloudflare's own API does not promise that; R2's S3
// interface does (`If-None-Match: *`, answered with 412 when the object exists). No dependencies: AWS signature 4 by hand.
import { createHash, createHmac } from 'node:crypto';
import { Stop, UA, hide } from './lib.mjs';

const sha256 = text => createHash('sha256').update(text).digest('hex');
const hmac = (key, text) => createHmac('sha256', key).update(text).digest();

/** The headers of a signed request. `now` is a Date. */
export function signed({ method, host, path, body = '', headers = {}, id, secret, now, region = 'auto' }) {
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = time.slice(0, 8), scope = `${day}/${region}/s3/aws4_request`;
  const all = { ...headers, host, 'x-amz-content-sha256': sha256(body), 'x-amz-date': time };
  const names = Object.keys(all).sort(), list = names.join(';');
  const request = [method, path, '', ...names.map(n => `${n}:${all[n]}`), '', list, all['x-amz-content-sha256']].join('\n');
  const key = [region, 's3', 'aws4_request'].reduce(hmac, hmac(`AWS4${secret}`, day));
  const signature = hmac(key, ['AWS4-HMAC-SHA256', time, scope, sha256(request)].join('\n')).toString('hex');
  // `host` is signed, and sent by fetch itself.
  delete all.host;
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${list}, Signature=${signature}` };
}

/**
 * `there(bucket, key)` is true, false or null (could not tell); `createOnce(bucket, key, text)` is true when it wrote and
 * false when the object was there. The keys are made from the Cloudflare token, as Cloudflare documents it.
 */
export async function objects({ cf, account, token, fetcher = fetch, now = () => new Date() }) {
  const { id } = (await cf.request('GET', 'tokens/verify')) ?? {};
  if (!id) throw new Error('Cloudflare gave no id: no answer to use');
  const secret = sha256(token), host = `${account}.r2.cloudflarestorage.com`;
  hide(id, secret);
  const ask = async (method, bucket, key, body, headers = {}) => {
    const path = `/${bucket}/${key}`;
    // Neither the address nor the answer is ever printed: the account's id is in the one, and anything in the other.
    return fetcher(`https://${host}${path}`, { method, headers: { ...signed({ method, host, path, body, headers, id, secret, now: now() }), 'user-agent': UA }, ...(body === undefined ? {} : { body }) })
      .catch(() => { throw new Error(`R2 could not be reached for ${method} ${bucket}/${key}: no answer`); });
  };
  return {
    async there(bucket, key) {
      const { status } = await ask('HEAD', bucket, key);
      return status === 200 ? true : status === 404 ? false : null;
    },
    async createOnce(bucket, key, text) {
      const { status } = await ask('PUT', bucket, key, text, { 'content-type': 'application/json', 'if-none-match': '*' });
      if (status === 200) return true;
      if (status === 412) return false;
      throw new Stop(`R2 did not say whether it wrote ${bucket}/${key} (HTTP ${status}). Nothing is overwritten by trying again: run this again`);
    },
  };
}
