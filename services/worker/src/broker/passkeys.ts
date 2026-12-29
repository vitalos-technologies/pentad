// The Owner's passkeys (docs/adr/018-passkey-at-confirm.md): which count, the questions they sign, and what a proof is good for.
// The check of a signature is packages/core's. The database holds "used once, in time, by a passkey that counts" by itself as well.
import { z } from 'zod';
import { checkProof, fromBase64url, readNewPasskey, toBase64url } from '@pentad/core/passkey';
import { readCode, writeCode } from '@pentad/core/recovery-code';
import type { NewPasskey, Passkeys, Proof } from '@pentad/shared/schemas';
import { insertIf, newId, type Row } from './ledger.ts';
import { notice, type Notice } from './notify.ts';

/** Paper or live, and the exact address the request came to: a passkey belongs to it and to no other (section 4). */
export interface Here { mode: 'paper' | 'live'; origin: string; host: string }
type Place = Here & { accountId: string };
/** What a question is for: one order on its terms, the end of one stop, another passkey, the making of one, or taking over the broker's figures. */
export type About = { purpose: 'confirm'; subject: string; termsHash: string } | { purpose: 'resume'; subject: string } | { purpose: 'accept'; termsHash: string } | { purpose: 'add' | 'make' };
export type ProofRefusal = 'proof_needed' | 'proof_wrong' | 'no_passkey' | 'passkeys_unavailable';

const OBJECT = 'passkeys/state.json', QUESTION_MS = 5 * 60_000, NOTICE_MS = 7 * 86_400_000;
const Stored = z.strictObject({ passkey_has_existed: z.enum(['no', 'yes']), generation: z.int().positive() });
interface Standing { existed: boolean; generation: number; etag: string }

/** What stands beside the database (section 2), read afresh each time. Null when it is missing or cannot be read: then nothing counts, and it never means "none yet". */
async function standing(raw: R2Bucket): Promise<Standing | null> {
  try {
    const object = await raw.get(OBJECT), said = object && Stored.parse(await object.json());
    return object && said && { existed: said.passkey_has_existed === 'yes', generation: said.generation, etag: object.etag };
  } catch { return null; }
}

interface Counted { id: string; name: string; public_key: string; created_at: string; sign_count: number }
const counting = async (db: D1Database, at: Place, generation: number): Promise<Counted[]> => (await db.prepare(`
  SELECT id, name, public_key, created_at, COALESCE((SELECT MAX(sign_count) FROM passkey_uses u WHERE u.passkey_id = k.id), 0) AS sign_count FROM passkeys k
  WHERE account_id = ? AND host = ? AND generation = ? AND NOT EXISTS (SELECT 1 FROM passkey_removals r WHERE r.passkey_id = k.id) ORDER BY rowid`).bind(at.accountId, at.host, generation).all<Counted>()).results;

/** Migration 0007 names four purposes; what came later has a table of its own (0012), without a subject. */
const later = (about: About): boolean => about.purpose === 'accept';
const bound = (about: About): { subject_id: string | null; terms_hash: string | null } => ({ subject_id: 'subject' in about ? about.subject : null, terms_hash: 'termsHash' in about ? about.termsHash : null });

async function question(db: D1Database, at: Place, about: About, generation: number, now: string): Promise<{ challenge: string; expires_at: string }> {
  const challenge = toBase64url(crypto.getRandomValues(new Uint8Array(32))), expires_at = new Date(Date.parse(now) + QUESTION_MS).toISOString();
  const { subject_id, terms_hash } = bound(about);
  await insertIf(db, later(about) ? 'passkey_questions' : 'passkey_challenges', { id: challenge, account_id: at.accountId, purpose: about.purpose, ...(later(about) ? {} : { subject_id }), terms_hash, mode: at.mode, host: at.host, generation, expires_at, created_at: now }, '1 = 1').run();
  return { challenge, expires_at };
}

export interface Question { challenge: string; passkey_ids: string[]; rp_id: string; expires_at: string }
/** A question for a passkey that counts to sign, about this one thing, for 5 minutes. */
export async function askOwner(db: D1Database, raw: R2Bucket, here: Here, accountId: string, about: About, now: string): Promise<Question | { refused: ProofRefusal }> {
  const at = { ...here, accountId };
  const stands = await standing(raw);
  if (!stands) return { refused: 'passkeys_unavailable' };
  const keys = await counting(db, at, stands.generation);
  return keys.length ? { ...(await question(db, at, about, stands.generation, now)), passkey_ids: keys.map(k => k.id), rp_id: at.host } : { refused: 'no_passkey' };
}

/** A question of ours, by what the phone says it signed. Whether it did is still to be checked. */
async function asked(db: D1Database, at: Place, about: About, generation: number, clientData: string): Promise<{ id: string; until: string; used: boolean } | null> {
  let id: unknown;
  try { id = (JSON.parse(new TextDecoder().decode(fromBase64url(clientData) ?? new Uint8Array())) as { challenge?: unknown } | null)?.challenge; } catch { return null; }
  if (typeof id !== 'string') return null;
  const { subject_id, terms_hash } = bound(about);
  const row = await db.prepare(`SELECT expires_at, EXISTS (SELECT 1 FROM passkey_uses WHERE challenge_id = c.id) AS used FROM (SELECT * ${later(about) ? ', NULL AS subject_id FROM passkey_questions' : 'FROM passkey_challenges'}) c
    WHERE id = ? AND account_id = ? AND purpose = ? AND subject_id IS ? AND terms_hash IS ? AND mode = ? AND host = ? AND generation = ?`)
    .bind(id, at.accountId, about.purpose, subject_id, terms_hash, at.mode, at.host, generation).first<{ expires_at: string; used: number }>();
  return row && { id, until: row.expires_at, used: row.used === 1 };
}

/** A right proof, not used yet. `use` is the row that uses it up: it goes into the same write as what the proof is for, no later than `until`. */
export interface Proven { until: string; use: (now: string) => Row & { challenge_id: string } }
export type Prover = (accountId: string, about: About, now: string) => Promise<Proven | { refused: ProofRefusal }>;

/** Section 1, point 3. What the proof has to be about is said by the code that is about to act on it, never by the proof. */
export const prover = (db: D1Database, raw: R2Bucket, here: Here, proof: Proof | null): Prover => async (accountId, about, now) => {
  const at = { ...here, accountId };
  if (!proof) return { refused: 'proof_needed' };
  const stands = await standing(raw);
  if (!stands) return { refused: 'passkeys_unavailable' };
  const ours = await asked(db, at, about, stands.generation, proof.client_data), key = (await counting(db, at, stands.generation)).find(k => k.id === proof.passkey_id);
  if (!ours || !key) return { refused: 'proof_wrong' };
  // One that was used already is told apart from a wrong one, so its counter, which was counted then, is not held against it.
  const checked = await checkProof({ challenge: ours.id, origin: at.origin, host: at.host }, { clientData: proof.client_data, authenticatorData: proof.authenticator_data, signature: proof.signature }, { publicKey: key.public_key, signCount: ours.used ? 0 : key.sign_count });
  if (!checked.ok) return { refused: 'proof_wrong' };
  if (ours.used || now > ours.until) return { refused: 'proof_needed' };
  return { until: ours.until, use: time => ({ id: newId(time), challenge_id: ours.id, passkey_id: key.id, sign_count: checked.signCount, created_at: time }) };
};

const has = async (db: D1Database, accountId: string): Promise<boolean> => (await db.prepare('SELECT 1 AS x FROM passkeys WHERE account_id = ? LIMIT 1').bind(accountId).first()) !== null;

/** What making a passkey needs. Only an account that never had one makes it without a proof (section 2). */
export async function askNew(db: D1Database, raw: R2Bucket, here: Here, accountId: string, now: string): Promise<{ challenge: string; rp_id: string; existing_ids: string[]; prove: { challenge: string; passkey_ids: string[] } | null } | { refused: ProofRefusal }> {
  const stands = await standing(raw);
  if (!stands) return { refused: 'passkeys_unavailable' };
  const at = { ...here, accountId }, first = !stands.existed && !(await has(db, accountId)), ids = (await counting(db, at, stands.generation)).map(k => k.id);
  if (!first && !ids.length) return { refused: 'no_passkey' };
  const prove = first ? null : { challenge: (await question(db, at, { purpose: 'add' }, stands.generation, now)).challenge, passkey_ids: ids };
  return { challenge: (await question(db, at, { purpose: 'make' }, stands.generation, now)).challenge, rp_id: at.host, existing_ids: ids, prove };
}

const codeHash = async (plain: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain))), b => b.toString(16).padStart(2, '0')).join('');
const told = (what: string, title: string, body: string): Notice => ({ kind: 'safety', category: 'trades', title, body, symbol: null, link: '/agents', key: `passkey:${what}` });

export type AddRefusal = ProofRefusal | 'passkey_exists' | 'busy' | 'half_done';
/** Stores a new passkey and gives the new recovery code, which nothing else ever holds. */
export async function addPasskey(db: D1Database, raw: R2Bucket, here: Here, accountId: string, made: Pick<NewPasskey, 'name' | 'id' | 'client_data' | 'authenticator_data' | 'proof'>, now: string): Promise<{ code: string } | { refused: AddRefusal }> {
  const at = { ...here, accountId };
  const stands = await standing(raw);
  if (!stands) return { refused: 'passkeys_unavailable' };
  const ours = await asked(db, at, { purpose: 'make' }, stands.generation, made.client_data);
  if (!ours) return { refused: 'proof_wrong' };
  if (ours.used || now > ours.until) return { refused: 'proof_needed' };
  const key = await readNewPasskey({ challenge: ours.id, origin: at.origin, host: at.host }, { id: made.id, clientData: made.client_data, authenticatorData: made.authenticator_data });
  if (!key.ok) return { refused: 'proof_wrong' };
  const known = (): Promise<unknown> => db.prepare('SELECT 1 AS x FROM passkeys WHERE id = ?').bind(made.id).first();
  if (await known()) return { refused: 'passkey_exists' };

  const first = !stands.existed && !(await has(db, at.accountId));
  const proved = first ? null : await prover(db, raw, here, made.proof)(accountId, { purpose: 'add' }, now);
  if (proved && 'refused' in proved) return proved;
  const use = proved?.use(now) ?? null, code = writeCode(crypto.getRandomValues(new Uint8Array(16))), hash = await codeHash(readCode(code)!);
  const row = (table: string, r: Row): D1PreparedStatement => insertIf(db, table, r, '1 = 1');
  const rows = [
    ...(use ? [row('passkey_uses', use)] : []),
    row('passkeys', { id: made.id, account_id: at.accountId, host: at.host, public_key: key.publicKey, name: made.name, via: use?.challenge_id ?? null, generation: stands.generation, created_at: now }),
    row('passkey_uses', { id: newId(now), challenge_id: ours.id, passkey_id: made.id, sign_count: key.signCount, created_at: now }), // the question it was made with is used up as well
    row('passkey_codes', { id: newId(now), account_id: at.accountId, code_hash: hash, generation: stands.generation, created_at: now }),
    notice(db, at.accountId, told(`added:${made.id}`, 'Passkey added', `A passkey was added: ${made.name}.`), now),
  ];
  // "There has been one" is written before the first one, on condition that nobody did so meanwhile. This is the only write the Worker makes there.
  if (first && !(await raw.put(OBJECT, `${JSON.stringify({ passkey_has_existed: 'yes', generation: stands.generation }, null, 2)}\n`, { onlyIf: { etagMatches: stands.etag }, httpMetadata: { contentType: 'application/json' } }))) return { refused: 'busy' };
  try { await db.batch(rows); } catch (error) {
    if (await db.prepare('SELECT 1 AS x FROM passkey_codes WHERE code_hash = ?').bind(hash).first()) return { code }; // the answer was lost, not the write
    console.error(JSON.stringify({ at: 'passkeys', error: error instanceof Error ? error.name : 'unknown' }));
    return { refused: first && !(await known()) ? 'half_done' : 'busy' }; // known by now: the same tap was sent twice, and the other answer has the code
  }
  return { code };
}

/** Needs no proof: with fewer passkeys less can happen (section 6). False when there is no such passkey. */
export async function removePasskey(db: D1Database, accountId: string, id: string, now: string): Promise<boolean> {
  const key = await db.prepare('SELECT name FROM passkeys WHERE id = ? AND account_id = ?').bind(id, accountId).first<{ name: string }>();
  if (!key) return false;
  await db.batch([
    insertIf(db, 'passkey_removals', { id: newId(now), passkey_id: id, created_at: now }, 'NOT EXISTS (SELECT 1 FROM passkey_removals WHERE passkey_id = ?)', id),
    notice(db, accountId, told(`removed:${id}`, 'Passkey removed', `A passkey was removed: ${key.name}.`), now),
  ]);
  return true;
}

/** The newest code, typed back: from now on it is the one that counts. Only the newest is compared, so an old paper never comes back into force. */
export async function typeBack(db: D1Database, raw: R2Bucket, accountId: string, typed: string, now: string): Promise<{ refused: 'passkeys_unavailable' | 'wrong_code' } | null> {
  const stands = await standing(raw);
  if (!stands) return { refused: 'passkeys_unavailable' };
  const newest = await db.prepare('SELECT id, code_hash FROM passkey_codes WHERE account_id = ? AND generation = ? ORDER BY rowid DESC LIMIT 1').bind(accountId, stands.generation).first<{ id: string; code_hash: string }>();
  const plain = readCode(typed);
  if (!newest || plain === null || (await codeHash(plain)) !== newest.code_hash) return { refused: 'wrong_code' };
  await db.batch([
    insertIf(db, 'passkey_codes_typed', { id: newId(now), code_id: newest.id, created_at: now }, 'NOT EXISTS (SELECT 1 FROM passkey_codes_typed WHERE code_id = ?)', newest.id),
    notice(db, accountId, told(`code:${newest.id}`, 'New recovery code', 'A new recovery code is in force. The one before no longer works.'), now),
  ]);
  return null;
}

/** What every screen reads. It answers also when nothing counts, and says so. */
export async function passkeyState(db: D1Database, raw: R2Bucket, here: Here, accountId: string | null, now: string): Promise<Pick<Passkeys, 'standing' | 'passkeys' | 'ever' | 'notices' | 'code' | 'reset'>> {
  const stands = await standing(raw);
  if (accountId === null) return { standing: stands ? 'ok' : 'unknown', passkeys: [], ever: stands?.existed ?? true, notices: [], code: false, reset: null };
  const keys = stands ? await counting(db, { ...here, accountId }, stands.generation) : [];
  const newest = await db.prepare('SELECT MAX(generation) AS g FROM passkeys WHERE account_id = ?').bind(accountId).first<number>('g');
  const code = stands && (await db.prepare('SELECT 1 AS x FROM passkey_codes_typed t JOIN passkey_codes c ON c.id = t.code_id WHERE c.account_id = ? AND c.generation = ? LIMIT 1').bind(accountId, stands.generation).first()) !== null;
  const { results: notices } = await db.prepare(`SELECT id, kind, text, at FROM (
      SELECT 'added:' || id AS id, 'added' AS kind, 'A passkey was added: ' || name || '.' AS text, created_at AS at FROM passkeys WHERE account_id = ?1
      UNION ALL SELECT 'removed:' || k.id, 'removed', 'A passkey was removed: ' || k.name || '.', r.created_at FROM passkey_removals r JOIN passkeys k ON k.id = r.passkey_id WHERE k.account_id = ?1
      UNION ALL SELECT 'code:' || c.id, 'code', 'A new recovery code is in force. The one before no longer works.', t.created_at FROM passkey_codes_typed t JOIN passkey_codes c ON c.id = t.code_id WHERE c.account_id = ?1
    ) WHERE at > ?2 ORDER BY at DESC, id`).bind(accountId, new Date(Date.parse(now) - NOTICE_MS).toISOString()).all<Passkeys['notices'][number]>();
  return {
    standing: !stands ? 'unknown' : newest !== null && newest !== stands.generation ? 'restored' : 'ok',
    passkeys: keys.map(k => ({ id: k.id, name: k.name, created_at: k.created_at })), ever: !stands || stands.existed || newest !== null, notices, code: code === true, reset: null,
  };
}
