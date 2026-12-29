// The passkey at Confirm order, making and removing one, and what every screen says about them (ADR-018, SEC-014, SEC-015).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { ConfirmSent, NewPasskey, type ConfirmResult, type OrderChallenge, type PasskeyChallenge, type Passkeys, type ProposalDetail } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { letGo } from '../src/passkey.ts';

const real = <T extends { sample: boolean }>(x: T): T => ({ ...x, sample: false });
const NOVA: ProposalDetail = real(demo.demoProposal('paper', 'prop_demo_nova')!);
const DONE: ConfirmResult = real(demo.demoConfirm('paper', 'prop_demo_nova')!);
const FIGURES = { qty: '9.895', limit_price: '414.00', stop_price: '379.60', max_cost_cents: 409_653 };
const ID = 'cGhvbmUta2V5'; // "phone-key"
const head = { as_of: '2026-12-29T09:00:00Z', mode: 'paper', sample: false } as const;
const one = { id: ID, name: 'Phone', created_at: '2026-12-29T08:00:00Z' };
const KEYS: Passkeys = { ...head, passkeys: [one], ever: true, notices: [], reset: null };
let asked = 0;
const challenge = (): OrderChallenge => ({ ...head, challenge: btoa(`order-${asked++}`).replaceAll('=', ''), rp_id: 'localhost', passkey_ids: [ID], expires_at: '2026-12-29T09:05:00Z' });

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const refuse = (code: string, message: string, status: number): Response => answer({ error: { code, message } }, status);
interface Sent { path: string; method: string; body: unknown }
let sent: Sent[] = [];
const open = (path: string, changes: (s: Sent) => Response, keys: Passkeys = KEYS, nova = NOVA): void => {
  sent = [];
  const reads: Record<string, object> = { '/api/passkeys': keys, '/api/proposals/prop_demo_nova': nova, '/api/agents': real(demo.demoAgents('paper')), '/api/orders/demo': real(demo.demoOrder('paper', 'demo')!) };
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (!init?.method) return answer(reads[url as string] ?? {}, reads[url as string] ? 200 : 404);
    const s = { path: url as string, method: init.method, body: JSON.parse(init.body as string) as unknown };
    sent.push(s);
    return changes(s);
  });
  window.history.replaceState(null, '', path);
  render(<App />);
};
const tap = async (name: string): Promise<void> => { const b = await screen.findByRole('button', { name }); await waitFor(() => expect(b).toHaveProperty('disabled', false)); fireEvent.click(b); };
const buf = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer;
const said = (b: BufferSource): string => new TextDecoder().decode(b);
const no = (name: string): Promise<never> => Promise.reject(new DOMException('no', name));

const get = vi.fn<(o: CredentialRequestOptions) => Promise<unknown>>();
const create = vi.fn<(o: CredentialCreationOptions) => Promise<unknown>>();
const touch = { rawId: buf('phone-key'), response: { clientDataJSON: buf('client'), authenticatorData: buf('auth'), signature: buf('signed') } };
const PROOF = { passkey_id: ID, client_data: 'Y2xpZW50', authenticator_data: 'YXV0aA', signature: 'c2lnbmVk' };
const made = { rawId: buf('new-key'), response: { clientDataJSON: buf('made'), getAuthenticatorData: () => buf('auth2') } };
beforeEach(() => {
  asked = 0;
  letGo('prop_demo_nova');
  get.mockReset().mockResolvedValue(touch);
  create.mockReset().mockResolvedValue(made);
  vi.stubGlobal('PublicKeyCredential', () => { /* only its presence is asked */ });
  vi.stubGlobal('navigator', Object.create(navigator, { credentials: { value: { get, create } }, onLine: { value: true } }));
});
const review = '/proposals/prop_demo_nova/review';
const order = (s: Sent): Response => (s.path.endsWith('/challenge') ? answer(challenge()) : answer(DONE));
const paths = (): string[] => sent.map(s => s.path.split('/').at(-1)!);

test('Confirm: a challenge for the figures on the screen, the passkey, then the order with its proof', async () => {
  open(review, order);
  await tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/proposals/prop_demo_nova/challenge', FIGURES], ['/api/proposals/prop_demo_nova/confirm', { ...FIGURES, proof: PROOF }]]);
  ConfirmSent.parse(sent[1]!.body);
  const { publicKey } = get.mock.calls[0]![0];
  expect(publicKey).toMatchObject({ rpId: 'localhost', userVerification: 'required' });
  expect(said(publicKey!.challenge)).toBe('order-0');
  expect(publicKey!.allowCredentials!.map(c => said(c.id))).toEqual(['phone-key']);
});

test('no touch, no order: it says so, and the next tap asks the phone at once with the same challenge', async () => {
  get.mockImplementationOnce(() => no('NotAllowedError'));
  open(review, order);
  await tap('Confirm paper order');
  await screen.findByText(/^Nothing was sent\. The passkey check was cancelled, took too long, or found no passkey on this device\. Tap again to go on\.$/);
  expect(paths()).toEqual(['challenge']);
  await tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(paths()).toEqual(['challenge', 'confirm']);
  expect(get.mock.calls.map(([o]) => said(o.publicKey!.challenge))).toEqual(['order-0', 'order-0']);
});

test('while the phone asks, the screen says what for and the button waits', async () => {
  let finish!: (t: typeof touch) => void;
  get.mockImplementationOnce(() => new Promise(r => { finish = r; }));
  open(review, order);
  await tap('Confirm paper order');
  await screen.findByText('Use your passkey. Nothing is sent until you do.');
  expect(screen.getByRole('button', { name: 'Confirm paper order' })).toHaveProperty('disabled', true);
  expect(paths()).toEqual(['challenge']);
  finish(touch);
  await screen.findByText('0 of 9.895');
});

test('leaving the screen while the phone asks ends the question, and nothing is sent', async () => {
  let ended = false;
  get.mockImplementationOnce(({ signal }) => new Promise((_, stop) => { signal!.addEventListener('abort', () => { ended = true; stop(new DOMException('', 'AbortError')); }); }));
  open(review, order);
  await tap('Confirm paper order');
  await screen.findByText(/^Use your passkey/);
  fireEvent.click(screen.getByRole('link', { name: 'Agents' }));
  await screen.findByText('Alpaca');
  await waitFor(() => expect(ended).toBe(true));
  expect(paths()).toEqual(['challenge']);
});

test('no answer to Confirm: the next tap sends the same proof again, without a new touch', async () => {
  let lost = true;
  open(review, s => { if (s.path.endsWith('/confirm') && lost) { lost = false; throw new TypeError('lost'); } return order(s); });
  await tap('Confirm paper order');
  await screen.findByText(/^No answer came back/);
  await tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(paths()).toEqual(['challenge', 'confirm', 'confirm']);
  expect(sent[2]!.body).toEqual(sent[1]!.body);
  expect(get).toHaveBeenCalledTimes(1);
});

test.each([
  ['a wrong proof is not "signed out"', () => refuse('proof_wrong', 'The passkey did not match. Nothing was sent.', 401), 'The passkey did not match. Nothing was sent.'],
  ['a proof that has run out', () => refuse('proof_needed', 'Confirm again with your passkey. Nothing was sent.', 409), 'Confirm again with your passkey. Nothing was sent.'],
  ['the broker never got it', () => answer({ ...DONE, outcome: 'not_sent', message: 'Alpaca did not get this order.' } satisfies ConfirmResult), 'Alpaca did not get this order.'],
])('%s: the next tap needs a new challenge and a new touch', async (_, first, words) => {
  let n = 0;
  open(review, s => (s.path.endsWith('/confirm') && n++ === 0 ? first() : order(s)));
  await tap('Confirm paper order');
  await screen.findByText(words);
  await tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(paths()).toEqual(['challenge', 'confirm', 'challenge', 'confirm']);
  expect(get.mock.calls.map(([o]) => said(o.publicKey!.challenge))).toEqual(['order-0', 'order-1']);
});

test('with no passkey: says so, leads to where one is made, and asks the phone nothing', async () => {
  open(review, () => refuse('no_passkey', 'Set up a passkey first. Nothing was sent.', 409));
  await tap('Confirm paper order');
  await screen.findByText('Set up a passkey first. Nothing was sent.');
  expect(screen.getByRole('link', { name: 'Set up a passkey' }).getAttribute('href')).toBe('/agents');
  expect(get).not.toHaveBeenCalled();
});

test('a browser without passkeys, and one at another address', async () => {
  get.mockImplementationOnce(() => no('SecurityError'));
  open(review, order);
  await tap('Confirm paper order');
  await screen.findByText(/^Nothing was sent\. Passkeys work only at/);
  delete (window as { PublicKeyCredential?: unknown }).PublicKeyCredential;
  await tap('Confirm paper order');
  await screen.findByText(/^Nothing was sent\. This browser has no passkeys/);
  expect(paths()).toEqual(['challenge']);
});

const adding = (prove: PasskeyChallenge['prove']): PasskeyChallenge => ({ ...head, challenge: 'bWFrZQ', rp_id: 'localhost', user_id: 'b3duZXI', existing_ids: prove ? [ID] : [], prove });
const manage = async (): Promise<void> => { fireEvent.click(await screen.findByRole('button', { name: /^(\d set up|Set up|None left)$/ })); };

test('the first passkey: made on this device, with the phone\'s own check, one kind of key, and nothing that names the maker', async () => {
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(adding(null)) : answer(KEYS)), { ...KEYS, passkeys: [], ever: false });
  await manage();
  await tap('Set up a passkey');
  await waitFor(() => expect(sent).toHaveLength(2));
  expect([sent[1]!.path, sent[1]!.body]).toEqual(['/api/passkeys', { name: 'Computer', id: 'bmV3LWtleQ', client_data: 'bWFkZQ', authenticator_data: 'YXV0aDI', proof: null }]);
  NewPasskey.parse(sent[1]!.body);
  expect(get).not.toHaveBeenCalled();
  expect(create.mock.calls[0]![0].publicKey).toMatchObject({ rp: { id: 'localhost', name: 'Pentad' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], attestation: 'none', authenticatorSelection: { userVerification: 'required', residentKey: 'required' } });
});

test('another passkey: first the old one, with its own challenge, then the new one; a step done is not asked for again', async () => {
  create.mockImplementationOnce(() => no('NotAllowedError'));
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(adding({ challenge: 'cHJvdmU', passkey_ids: [ID] })) : answer(KEYS)));
  await manage();
  fireEvent.change(screen.getByRole('textbox', { name: 'Name of this device' }), { target: { value: '  Kitchen tablet ' } });
  await tap('Add another passkey');
  await screen.findByText(/^Nothing was added\. .* Tap again to go on\.$/);
  await tap('Add another passkey');
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]!.body).toMatchObject({ name: 'Kitchen tablet', proof: PROOF });
  expect(get).toHaveBeenCalledTimes(1);
  expect([said(get.mock.calls[0]![0].publicKey!.challenge), said(create.mock.calls[0]![0].publicKey!.challenge)]).toEqual(['prove', 'make']);
  expect(create.mock.calls[0]![0].publicKey!.excludeCredentials!.map(c => said(c.id))).toEqual(['phone-key']);
});

test('removing needs no passkey, asks once more, and says what the last one costs', async () => {
  open('/agents', () => answer({ ...KEYS, passkeys: [] }));
  await manage();
  await tap('Remove Phone');
  const box = screen.getByRole('alertdialog');
  expect(within(box).getByText(/It is your last passkey: a new one then takes a reset of 24 hours\.$/)).toBeTruthy();
  expect(sent).toEqual([]);
  fireEvent.click(within(box).getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(sent.map(s => [s.method, s.path])).toEqual([['DELETE', `/api/passkeys/${ID}`]]));
  expect(get).not.toHaveBeenCalled();
});

test('none left: no way to make one without a reset, and a way while the reset is open', async () => {
  const hour = 3_600_000, at = (h: number): string => new Date(Date.now() + h * hour).toISOString();
  open('/agents', order, { ...KEYS, passkeys: [] });
  await manage();
  await screen.findByText(/^You have no passkey left\./);
  expect(screen.queryByRole('button', { name: /passkey$/ })).toBeNull();
  document.body.innerHTML = '';
  open('/agents', order, { ...KEYS, passkeys: [], reset: { asked_at: at(-25), opens_at: at(-1), closes_at: at(23) } });
  await manage();
  await screen.findByRole('button', { name: 'Set up a passkey' });
});

test('a reset is on every screen with a Cancel that needs no passkey, and so is what happened in the last 7 days', async () => {
  const at = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();
  const keys: Passkeys = { ...KEYS, notices: [{ id: 'n1', kind: 'added', text: 'A passkey was added: Phone.', at: '2026-12-20T09:00:00Z' }], reset: { asked_at: at(-1), opens_at: at(23), closes_at: at(47) } };
  for (const path of [review, '/agents', '/nowhere', '/menu']) {
    open(path, () => answer(KEYS), keys);
    await screen.findByText('A passkey reset is running.');
    expect(screen.getByText(/^A passkey was added: Phone\. 20 Dec/)).toBeTruthy();
    if (path !== '/menu') document.body.innerHTML = '';
  }
  await tap('Cancel reset');
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel reset' }));
  await waitFor(() => expect(sent.map(s => [s.method, s.path])).toEqual([['DELETE', '/api/passkeys/reset']]));
  expect(get).not.toHaveBeenCalled();
});

test('the sample: orders need no passkey, and none can be made or removed', async () => {
  const sample = demo.demoPasskeys('paper');
  open(review, order, sample, demo.demoProposal('paper', 'prop_demo_nova')!);
  await tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(sent.map(s => [s.path.split('/').at(-1), s.body])).toEqual([['confirm', { ...FIGURES, proof: null }]]);
  document.body.innerHTML = '';
  open('/agents', order, sample);
  await manage();
  await screen.findByText(/^These two are samples\./);
  expect(screen.queryByRole('button', { name: /^Remove|passkey$/ })).toBeNull();
});

test('an answer about passkeys that does not fit takes nothing else down', async () => {
  open(review, order, { ...head } as Passkeys);
  await screen.findByText('$80,345.67');
});
