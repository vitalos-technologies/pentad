// The passkey at Confirm order, making and removing one, and what every screen says about them (ADR-018, SEC-014, SEC-015).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { ConfirmSent, NewPasskey, SwitchChange, type Agents, type ConfirmResult, type NewCode, type OrderChallenge, type OrderStatus, type PasskeyChallenge, type Passkeys, type ProposalDetail, type Switched } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { letGo } from '../src/passkey.ts';
import { showCode } from '../src/recovery.ts';

const real = <T extends { sample: boolean }>(x: T): T => ({ ...x, sample: false });
const NOVA: ProposalDetail = real(demo.demoProposal('paper', 'prop_demo_nova')!);
const DONE: ConfirmResult = real(demo.demoConfirm('paper', 'prop_demo_nova')!);
const FIGURES = { qty: '9.895', limit_price: '414.00', stop_price: '379.60', max_cost_cents: 409_653 };
const ID = 'cGhvbmUta2V5'; // "phone-key"
const head = { as_of: '2026-12-29T09:00:00Z', mode: 'paper', sample: false } as const;
const one = { id: ID, name: 'Phone', created_at: '2026-12-29T08:00:00Z' };
const KEYS: Passkeys = { ...head, passkeys: [one], ever: true, notices: [], code: true, reset: null, standing: 'ok' };
const CODE = 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23';
const added = (new_code = CODE): NewCode => ({ ...KEYS, new_code });
let asked = 0;
const challenge = (): OrderChallenge => ({ ...head, challenge: btoa(`order-${asked++}`).replaceAll('=', ''), rp_id: 'localhost', passkey_ids: [ID], expires_at: '2026-12-29T09:05:00Z' });

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const refuse = (code: string, message: string, status: number): Response => answer({ error: { code, message } }, status);
interface Sent { path: string; method: string; body: unknown }
let sent: Sent[] = [];
const open = (path: string, changes: (s: Sent) => Response, keys: Passkeys = KEYS, nova = NOVA, agents: Agents = real(demo.demoAgents('paper')), status: OrderStatus = real(demo.demoOrder('paper', 'demo')!)): void => {
  sent = [];
  const reads: Record<string, object> = { '/api/passkeys': keys, '/api/proposals/prop_demo_nova': nova, '/api/agents': agents, '/api/orders/demo': status };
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
  showCode(null);
  for (const path of ['/api/proposals/prop_demo_nova', '/api/switch']) letGo(path);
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
  const again = screen.getByRole('button', { name: 'Confirm paper order' });
  again.click(); again.click(); // a double tap, before the screen is drawn again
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
  const again = screen.getByRole('button', { name: 'Confirm paper order' });
  again.click(); again.click(); // a double tap, before the screen is drawn again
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

test('an answer to Confirm that names no order: it never says that nothing was sent', async () => {
  for (const odd of [{ ...DONE, message: 'Sent.', order_id: null }, { ...DONE, message: 'Alpaca has not answered.', order_id: null, outcome: 'checking' }, {}]) {
    letGo('/api/proposals/prop_demo_nova');
    open(review, s => (s.path.endsWith('/confirm') ? answer(odd) : order(s)));
    await tap('Confirm paper order');
    await screen.findByText('Check Order history: it may have been sent.');
    expect(screen.queryByText(/Nothing was sent/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
    document.body.innerHTML = '';
  }
});

test('a challenge for another address is refused before the phone is asked', async () => {
  open(review, () => answer({ ...challenge(), rp_id: 'workers.dev' }));
  await tap('Confirm paper order');
  await screen.findByText(/^Nothing was sent\. Passkeys work only at/);
  expect(get).not.toHaveBeenCalled();
});

test('the list cannot be read: every screen says so', async () => {
  for (const path of [review, '/menu']) {
    open(path, order, { ...head } as Passkeys);
    await screen.findByText('Passkeys could not be checked.');
    document.body.innerHTML = '';
  }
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

const stopped = { ...real(demo.demoAgents('paper')), switch: { on: true, event: 'stop_7', cause: 'owner', at: '2026-12-28T21:50:00Z' } } satisfies Agents;
const flip = (s: Sent): Response => (s.path.endsWith('/challenge') ? answer(challenge()) : answer({ ...head, done: true, switch: { on: false, event: null, cause: null, at: null } } satisfies Switched));
const resume = async (): Promise<void> => { await tap('Resume trading'); fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Resume' })); };

test('Resume trading: a proof for ending the stop on the screen, and until then trading stays stopped', async () => {
  get.mockImplementationOnce(() => no('NotAllowedError'));
  open('/agents', flip, KEYS, NOVA, stopped);
  await resume();
  await screen.findByText(/^Trading is still stopped\. The passkey check was cancelled/);
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/switch/challenge', { ends: 'stop_7' }]]);
  await resume();
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).toMatchObject({ path: '/api/switch', body: { state: 'off', ends: 'stop_7', proof: PROOF } });
  SwitchChange.parse(sent[1]!.body);
});

test('Resume with no answer: another tap takes a new challenge and a new touch', async () => {
  let lost = true;
  open('/agents', s => { if (s.path === '/api/switch' && lost) { lost = false; throw new TypeError('lost'); } return flip(s); }, KEYS, NOVA, stopped);
  await resume();
  await screen.findByText("We couldn't confirm it. Tap again.");
  await resume();
  await waitFor(() => expect(sent.map(s => s.path)).toEqual(['/api/switch/challenge', '/api/switch', '/api/switch/challenge', '/api/switch']));
  expect(get.mock.calls.map(([o]) => said(o.publicKey!.challenge))).toEqual(['order-0', 'order-1']);
});

test('an answer to Resume or Stop that does not say how the switch stands is no answer', async () => {
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(challenge()) : answer({})), KEYS, NOVA, stopped);
  await resume();
  await screen.findByText("We couldn't confirm it. Tap again.");
  expect(screen.getByRole('heading', { name: 'Trading is stopped' })).toBeTruthy();
});

test('Stop never asks for a passkey', async () => {
  open('/agents', () => answer({ ...head, done: true, switch: stopped.switch } satisfies Switched));
  await tap('Stop all trading');
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Stop trading' }));
  await screen.findByRole('heading', { name: 'Trading is stopped' });
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/switch', { state: 'on' }]]);
  expect(get).not.toHaveBeenCalled();
});

const adding = (prove: PasskeyChallenge['prove']): PasskeyChallenge => ({ ...head, challenge: 'bWFrZQ', rp_id: 'localhost', user_id: 'b3duZXI', existing_ids: prove ? [ID] : [], prove });
const manage = async (): Promise<void> => { fireEvent.click(await screen.findByRole('button', { name: /^(\d set up|Set up|None left|None counts|Cannot check)$/ })); };

test('the first passkey: made on this device, with the phone\'s own check, one kind of key, and nothing that names the maker', async () => {
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(adding(null)) : answer(added())), { ...KEYS, passkeys: [], ever: false });
  await manage();
  await tap('Set up a passkey');
  await waitFor(() => expect(sent).toHaveLength(2));
  expect([sent[1]!.path, sent[1]!.body]).toEqual(['/api/passkeys', { name: 'Computer', id: 'bmV3LWtleQ', client_data: 'bWFkZQ', authenticator_data: 'YXV0aDI', proof: null, code: null }]);
  NewPasskey.parse(sent[1]!.body);
  expect(get).not.toHaveBeenCalled();
  expect(create.mock.calls[0]![0].publicKey).toMatchObject({ rp: { id: 'localhost', name: 'Pentad' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], attestation: 'none', authenticatorSelection: { userVerification: 'required', residentKey: 'required' } });
});

test('another passkey: first the old one, with its own challenge, then the new one; a step done is not asked for again', async () => {
  create.mockImplementationOnce(() => no('NotAllowedError'));
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(adding({ challenge: 'cHJvdmU', passkey_ids: [ID] })) : answer(added())));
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
  expect(within(box).getByText(/It is your last passkey: without one, no order is confirmed and trading is not resumed\.$/)).toBeTruthy();
  expect(sent).toEqual([]);
  fireEvent.click(within(box).getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(sent.map(s => [s.method, s.path])).toEqual([['DELETE', `/api/passkeys/${ID}`]]));
  expect(get).not.toHaveBeenCalled();
});

test('none left: signing in is no way to make one', async () => {
  open('/agents', order, { ...KEYS, passkeys: [] });
  await manage();
  await screen.findByText(/^You have no passkey left\./);
  expect(screen.queryByRole('button', { name: /passkey$/ })).toBeNull();
});

test('what happened to the passkeys in the last 7 days is on every screen, and cannot be put away', async () => {
  const keys: Passkeys = { ...KEYS, notices: [{ id: 'n1', kind: 'added', text: 'A passkey was added: Phone.', at: '2026-12-20T09:00:00Z' }] };
  for (const path of [review, '/agents', '/nowhere', '/menu']) {
    open(path, () => answer(KEYS), keys);
    const said = await screen.findByText(/^A passkey was added: Phone\. 20 Dec/);
    expect(within(said.closest('section')!).queryByRole('button')).toBeNull();
    document.body.innerHTML = '';
  }
});

const type = (label: string, value: string): void => { fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } }); };
const hours = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();

test('a new passkey brings a recovery code: shown once, kept nowhere, and typed back before it counts', async () => {
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(adding(null)) : answer(s.path === '/api/passkeys' ? added() : KEYS)), { ...KEYS, passkeys: [], ever: false, code: false });
  await manage();
  await tap('Set up a passkey');
  await screen.findByText(CODE);
  expect(Object.keys(localStorage).map(k => localStorage.getItem(k)).join()).not.toContain(CODE);
  type('Type the code back', ' abcd efgh jkmn pqrs tvwx yz01 23 ');
  await tap('I have it on paper');
  await screen.findByText('Your new recovery code works. Any code you had before does not.');
  expect(screen.queryByText(CODE)).toBeNull();
  expect(sent.at(-1)).toMatchObject({ path: '/api/passkeys/code/confirm', body: { code: 'abcd efgh jkmn pqrs tvwx yz01 23' } });
});

test('the code on the screen: covered while the app is away, there though a read fails, "works" only when the answer says so, gone when the screen is left', async () => {
  let sure = false, down = false;
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(challenge()) : s.path.endsWith('/confirm') ? answer({ ...KEYS, code: sure }) : answer(added())), { ...KEYS, code: false });
  await manage();
  await tap('New recovery code');
  const code = await screen.findByText(CODE);
  window.dispatchEvent(new Event('blur'));
  expect(code.style.visibility).toBe('hidden');
  window.dispatchEvent(new Event('focus'));
  expect(code.style.visibility).toBe('');
  type('Type the code back', CODE);
  await tap('I have it on paper');
  await screen.findByText('Pentad could not confirm the new code. Keep any old paper and tap again.');
  expect(screen.queryByText(/recovery code works/)).toBeNull();
  const reads = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (down && !init?.method ? refuse('x', 'x', 500) : reads(url, init)));
  down = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await screen.findByText('Could not load. Try again.');
  expect(screen.getByText(CODE)).toBeTruthy();
  sure = true; down = false;
  type('Type the code back', CODE);
  await tap('I have it on paper');
  await screen.findByText('Your new recovery code works. Any code you had before does not.');
  document.body.innerHTML = '';
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(challenge()) : answer(added())));
  await manage();
  await tap('New recovery code');
  await screen.findByText(CODE);
  fireEvent.click(screen.getAllByRole('link', { name: 'Proposals' })[0]!);
  fireEvent.click(await screen.findByRole('link', { name: 'Agents' }));
  await screen.findByText('Alpaca');
  expect(screen.queryByText(CODE)).toBeNull();
});

test('a new code without a new passkey takes a proof', async () => {
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(challenge()) : answer(added())));
  await manage();
  await tap('New recovery code');
  await screen.findByText(CODE);
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/passkeys/code/challenge', {}], ['/api/passkeys/code', { proof: PROOF }]]);
});

test('the answer with the code in it is lost: the next tap repeats the change, and says that the code did not arrive', async () => {
  let n = 0;
  open('/agents', s => { if (s.path.endsWith('/challenge')) return answer(adding(null)); if (n++ === 0) throw new TypeError('lost'); return refuse('in_progress', 'This change was already sent.', 409); }, { ...KEYS, passkeys: [], ever: false });
  await manage();
  await tap('Set up a passkey');
  await screen.findByText(/^No answer came back/);
  await tap('Set up a passkey');
  await screen.findByText('The recovery code did not arrive. If the new passkey is in the list, make a new code.');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(sent[2]!.body).toEqual(sent[1]!.body);
  expect(create).toHaveBeenCalledTimes(1);
});

test('which passkeys count cannot be read: nothing is sent, in the words of the Worker', async () => {
  open(review, () => refuse('passkeys_unavailable', 'Your passkey cannot be checked now. Nothing was sent.', 503));
  await tap('Confirm paper order');
  await screen.findByText('Your passkey cannot be checked now. Nothing was sent.');
  expect(paths()).toEqual(['challenge']);
});

test('after a restored backup: no passkey counts, why, the way back, and the code from it starts the reset here', async () => {
  open('/agents', () => answer(KEYS), { ...KEYS, standing: 'restored', passkeys: [], code: false });
  await manage();
  await screen.findByText(/^Pentad came back from a backup, so no passkey and no recovery code from before counts/);
  expect(screen.queryByText('You have no recovery code.')).toBeNull(); // it says how to make one, and here that is no way
  expect(screen.queryByRole('button', { name: /passkey$/ })).toBeNull();
  await tap('Lost every device?');
  type('Recovery code', CODE);
  await tap('Start the reset');
  await waitFor(() => expect(sent.map(s => [s.path, s.body])).toEqual([['/api/passkeys/reset', { code: CODE }]]));
});

test('when it cannot be read which passkeys count, nothing is offered and Stop stays', async () => {
  open('/agents', order, { ...KEYS, standing: 'unknown' });
  await manage();
  await screen.findByText(/^Pentad cannot check your passkeys now/);
  expect(screen.queryByRole('button', { name: /passkey$|recovery code$|^Remove|Lost/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Stop all trading' })).toHaveProperty('disabled', false);
});

test('no code typed back yet: every screen says that there is none', async () => {
  open(review, order, { ...KEYS, code: false });
  await screen.findByText('You have no recovery code.');
});

test('a reset starts with the code; while it is open the code makes one passkey, though the lost one is still in the list', async () => {
  open('/agents', () => refuse('wrong_code', 'That is not your recovery code.', 422));
  await manage();
  await tap('Lost every device?');
  type('Recovery code', 'WRONG');
  await tap('Start the reset');
  await screen.findByText('That is not your recovery code.');
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/passkeys/reset', { code: 'WRONG' }]]);
  document.body.innerHTML = '';
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(adding(null)) : answer(added())), { ...KEYS, reset: { asked_at: hours(-25), opens_at: hours(-1), closes_at: hours(23) } });
  await manage();
  type('Recovery code, if you have no other passkey', CODE);
  await tap('Add another passkey');
  await waitFor(() => expect(sent).toHaveLength(2));
  expect([sent[0]!.body, sent[1]!.body]).toEqual([{ with: 'code' }, expect.objectContaining({ proof: null, code: CODE })]);
  expect(get).not.toHaveBeenCalled();
});

test('a reset is on every screen, with a Cancel that needs no passkey and no code', async () => {
  const keys: Passkeys = { ...KEYS, reset: { asked_at: hours(-1), opens_at: hours(23), closes_at: hours(47) } };
  for (const path of [review, '/agents', '/nowhere', '/menu']) {
    open(path, () => answer(KEYS), keys);
    await screen.findByText('A passkey reset is running.');
    if (path !== '/menu') document.body.innerHTML = '';
  }
  await tap('Cancel reset');
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel reset' }));
  await waitFor(() => expect(sent.map(s => [s.method, s.path])).toEqual([['DELETE', '/api/passkeys/reset']]));
  expect(get).not.toHaveBeenCalled();
});

test('an order the broker never got: Review order offers it again when the Owner comes back, and Order status leads there', async () => {
  const confirmed: ProposalDetail = { ...NOVA, unsent: true, proposal: { ...NOVA.proposal, status: 'confirmed' } };
  open(review, order, KEYS, confirmed);
  await screen.findByText('Alpaca did not get this order.');
  await tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(paths()).toEqual(['challenge', 'confirm']);
  document.body.innerHTML = '';
  open('/orders/demo', order, KEYS, confirmed);
  await screen.findByText('0 of 9.895');
  expect(screen.queryByRole('link', { name: 'Send it again' })).toBeNull();
  document.body.innerHTML = '';
  open('/orders/demo', order, KEYS, confirmed, undefined, { ...real(demo.demoOrder('paper', 'demo')!), unsent_proposal: 'prop_demo_nova' });
  expect((await screen.findByRole('link', { name: 'Send it again' })).getAttribute('href')).toBe(review);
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
