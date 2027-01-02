// The passkey at Confirm order, making and removing one, and what every screen says about them (ADR-018, SEC-014, SEC-015).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { AcceptAsked, AcceptSent, ConfirmSent, Differences, NewPasskey, SwitchChange, type Agents, type ConfirmResult, type NewCode, type OrderChallenge, type OrderStatus, type PasskeyChallenge, type Passkeys, type ProposalDetail, type Switched } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';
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
const open = (path: string, changes: (s: Sent) => Response, keys: Passkeys = KEYS, nova = NOVA, agents: Agents = real(demo.demoAgents('paper')), status: OrderStatus = real(demo.demoOrder('paper', 'demo')!), more: () => Record<string, object> = () => ({})): void => {
  sent = [];
  const reads: Record<string, object> = { '/api/passkeys': keys, '/api/proposals/prop_demo_nova': nova, '/api/agents': agents, '/api/orders/demo': status };
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (!init?.method) { const found = { ...reads, ...more() }[url as string]; return answer(found ?? {}, found ? 200 : 404); }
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
  for (const path of ['/api/proposals/prop_demo_nova', '/api/switch', '/api/differences']) letGo(path);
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
  await screen.findByText('Use your passkey. Nothing is sent yet.');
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

test('of several notices the newest of each kind is in sight, so that none pushes another away, and the older ones are one tap away', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-21T09:00:00Z') }); // a day of last year is told with its year
  const at = (h: number): string => `2026-12-20T0${h}:00:00Z`, own = { id: 'n1', kind: 'added', text: 'A passkey was added: Phone.', at: at(6) } as const;
  const code = { id: 'n3', kind: 'code', text: 'A new recovery code is in force.', at: at(9) } as const, gone = { id: 'n2', kind: 'removed', text: 'A passkey was removed: Laptop.', at: at(8) } as const;
  const lines = (): string[] => [...document.querySelectorAll('.key-news .short > p')].map(e => e.textContent);
  // The Owner's own passkey of the first day stands in front of nothing that came after it, and nothing that came after it hides it.
  open('/agents', () => answer(KEYS), { ...KEYS, notices: [code, gone, own] });
  await screen.findByText(/^A new recovery code is in force\. 20 Dec/);
  expect(lines()).toEqual(['A new recovery code is in force. 20 Dec, 09:00 UK.', 'A passkey was removed: Laptop. 20 Dec, 08:00 UK.', 'A passkey was added: Phone. 20 Dec, 06:00 UK.']);
  document.body.innerHTML = '';
  open('/agents', () => answer(KEYS), { ...KEYS, notices: [gone, { ...own, id: 'n4', text: 'A passkey was added: Tablet.', at: at(7) }, own] });
  await screen.findByText(/^A passkey was removed: Laptop\. 20 Dec/);
  expect(lines()).toEqual(['A passkey was removed: Laptop. 20 Dec, 08:00 UK.', 'A passkey was added: Tablet. 20 Dec, 07:00 UK. And 1 more.']);
  openMore();
  screen.getByText('A passkey was added: Phone. 20 Dec, 06:00 UK.');
});

test('while a reset waits it can be cancelled; once it is open the screen says until when a new passkey can be made', async () => {
  open('/menu', () => answer(KEYS), { ...KEYS, reset: { asked_at: hours(-25), opens_at: hours(-1), closes_at: hours(23) } });
  await screen.findByText(/^A new passkey can be made until .+ UK\. Not you\? Cancel the reset\.$/);
  screen.getByRole('button', { name: 'Cancel reset' });
});

test('what happened to the passkeys in the last 7 days stands on Agents without a tap, and cannot be put away', async () => {
  const keys: Passkeys = { ...KEYS, notices: [{ id: 'n1', kind: 'added', text: 'A passkey was added: Phone.', at: '2026-12-20T09:00:00Z' }] };
  open('/agents', () => answer(KEYS), keys);
  const said = await screen.findByText(/^A passkey was added: Phone\. 20 Dec/);
  expect(within(said.closest('.key-news')!).queryByRole('button')).toBeNull();
});

const type = (label: string, value: string): void => { fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } }); };
const hours = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();

test('a new passkey brings a recovery code: shown once, kept nowhere, and typed back before it counts', async () => {
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(adding(null)) : answer(s.path === '/api/passkeys' ? added() : KEYS)), { ...KEYS, passkeys: [], ever: false, code: false });
  await manage();
  await tap('Set up a passkey');
  await screen.findByText(CODE);
  screen.getByText('Save it. It is shown only now.');
  expect(Object.keys(localStorage).map(k => localStorage.getItem(k)).join()).not.toContain(CODE);
  type('Type or paste the code back', ' abcd efgh jkmn pqrs tvwx yz01 23 ');
  await tap('I have saved it');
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
  type('Type or paste the code back', CODE);
  await tap('I have saved it');
  await screen.findByText('Pentad could not confirm the new code. Keep any old code and tap again.');
  expect(screen.queryByText(/recovery code works/)).toBeNull();
  const reads = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (down && !init?.method ? refuse('x', 'x', 500) : reads(url, init)));
  down = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await screen.findByText('Could not load. Try again.');
  expect(screen.getByText(CODE)).toBeTruthy();
  sure = true; down = false;
  type('Type or paste the code back', CODE);
  await tap('I have saved it');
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

test('the code can be copied and downloaded, only by a tap; the file says no more than the code, and the clipboard is written over once it works', async () => {
  const written: string[] = [], files: Blob[] = [], names: string[] = [];
  let lets = true;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { if (!lets) return Promise.reject(new Error('no')); written.push(t); return Promise.resolve(); } } });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { files.push(b); return 'blob:x'; }, revokeObjectURL: () => undefined }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  open('/agents', s => (s.path.endsWith('/challenge') ? answer(challenge()) : answer(s.path.endsWith('/confirm') ? KEYS : added())), { ...KEYS, code: false });
  await manage();
  await tap('New recovery code');
  await screen.findByText(CODE);
  expect([written, files]).toEqual([[], []]);
  await tap('Download');
  await screen.findByText('Saved as recovery-code.txt. Move it out of reach of your email account.');
  expect([names, await files[0]!.text(), files[0]!.type]).toEqual([['recovery-code.txt'], `Recovery code\n\n${CODE}\n`, 'text/plain']);
  lets = false;
  await tap('Copy');
  await screen.findByText('This device did not let Pentad copy it.');
  lets = true;
  await tap('Copy');
  await screen.findByText(/^Copied\. Paste it into a password manager, not into email or notes\./);
  expect(written).toEqual([CODE]);
  const before = sent.length;
  expect(sent.some(s => JSON.stringify(s).includes(CODE))).toBe(false); // it went nowhere
  type('Type or paste the code back', CODE);
  await tap('I have saved it');
  await screen.findByText('Your new recovery code works. Any code you had before does not.');
  expect([written, sent.length]).toEqual([[CODE, ''], before + 1]);
  expect(Object.keys(localStorage).map(k => localStorage.getItem(k)).join()).not.toContain(CODE);
  click.mockRestore();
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
  await screen.findByText('No passkey from before counts any more. Stop works.');
  openMore();
  screen.getByText(/^Pentad came back from a backup, so no recovery code from before counts either\. .* The way back is in the runbook/);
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
    await screen.findByText('A passkey reset is running. Not you? Cancel it.');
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

const apart = { ...stopped, switch: { ...stopped.switch, cause: 'reconciliation' } } satisfies Agents;
const LESS = { kind: 'cash', alpaca_cents: 999_999, pentad_cents: 1_000_000 } as const, SHARE = { kind: 'holding', symbol: 'NOVA', alpaca_qty: '11', pentad_qty: '10' } as const;
const TWO: Differences = { ...head, compared_at: '2026-12-29T08:59:30Z', differences: [LESS, SHARE], orders: [], settled: false, can_accept: true };
const NONE: Differences = { ...TWO, differences: [], can_accept: false };
const differ = (changes: (s: Sent) => Response, now: () => Differences | null, agents: Agents = apart): void => {
  open('/agents', changes, KEYS, NOVA, agents, undefined, () => { const d = now(); return d ? { '/api/differences': Differences.parse(d) } : {}; });
};
const ACCEPT = "Accept Alpaca's figures";

test('a difference stopped trading: each is said exactly, the passkey accepts just those, and trading stays stopped', async () => {
  let now = TWO, touched: (v: unknown) => void = () => { /* set below */ };
  get.mockImplementationOnce(() => new Promise(yes => { touched = yes; }));
  differ(s => { if (s.path.endsWith('/challenge')) return answer(challenge()); now = NONE; return answer(NONE); }, () => now);
  await screen.findByText('Cash: Alpaca has $0.01 less.');
  for (const words of ['NOVA: Alpaca has 1 share more.', 'NOVA gets no new stop-loss by itself.']) expect(screen.getByText(words)).toBeTruthy();
  openMore();
  for (const words of [/ If you know why, Pentad can take Alpaca's figures from now on\. What you accept is written down/, /^Shares whose number changed get no new stop-loss, .* until you or Pentad set one\.$/, 'Last compared today, 08:59 UK.']) expect(screen.getByText(words)).toBeTruthy();
  await tap(ACCEPT);
  await screen.findByText('Use your passkey. Nothing is accepted until you do.');
  expect(sent.map(s => s.path)).toEqual(['/api/differences/challenge']);
  touched(touch);
  await screen.findByText('Accepted. You can resume trading now.');
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/differences/challenge', { differences: [LESS, SHARE], orders: [] }], ['/api/differences/accept', { differences: [LESS, SHARE], orders: [], proof: PROOF }]]);
  AcceptAsked.parse(sent[0]!.body); AcceptSent.parse(sent[1]!.body);
  expect(screen.getByRole('button', { name: 'Resume trading' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: ACCEPT })).toBeNull();
});

test('a difference: parts of a share and coins to the last digit, below zero too, and cash alone says nothing of stops', async () => {
  differ(order, () => ({ ...TWO, differences: [{ ...LESS, alpaca_cents: 1_123_450 }, { ...SHARE, alpaca_qty: '9.5', pentad_qty: '10' }, { ...SHARE, symbol: 'BTC/USD', alpaca_qty: '0', pentad_qty: '0.000000001' }, { ...SHARE, symbol: 'KITE', alpaca_qty: '0', pentad_qty: '-2' }] }));
  await screen.findByText('Cash: Alpaca has $1,234.50 more.');
  for (const words of ['NOVA: Alpaca has 0.5 shares less.', 'BTC: Alpaca has 0.000000001 units less.', 'KITE: Alpaca has 2 shares more.']) expect(screen.getByText(words)).toBeTruthy();
  document.body.innerHTML = '';
  differ(order, () => ({ ...TWO, differences: [LESS] }));
  await screen.findByText('Cash: Alpaca has $0.01 less.');
  screen.getByText('Trading stays stopped until you resume it.');
  openMore();
  expect(screen.queryByText(/gets? no new stop/)).toBeNull();
});

test('figures that moved, before the touch or after it: nothing was accepted, and the new ones are there to look at', async () => {
  for (const at of ['challenge', 'accept']) {
    let now = TWO;
    differ(s => { if (!s.path.endsWith(at)) return answer(challenge()); now = { ...TWO, differences: [{ ...LESS, alpaca_cents: 999_900 }] }; return refuse('figures_moved', 'Moved.', 409); }, () => now);
    await tap(ACCEPT);
    await screen.findByText('The figures have changed. Look at them again. Nothing was accepted.');
    await screen.findByText('Cash: Alpaca has $1.00 less.');
    expect(screen.queryByText(/^NOVA: Alpaca/)).toBeNull();
    await tap(ACCEPT); // another tap is about the new ones
    await waitFor(() => expect(sent.at(-1)!.body).toMatchObject({ differences: [{ alpaca_cents: 999_900 }] }));
    await screen.findByText('The figures have changed. Look at them again. Nothing was accepted.'); // answered, so that the next round is not the second tap of this one
    letGo('/api/differences'); cleanup();
  }
});

test('no touch and no passkey accept nothing; no answer sends the same proof again', async () => {
  get.mockImplementationOnce(() => no('NotAllowedError'));
  let lost = true;
  differ(s => { if (s.path.endsWith('/challenge')) return answer(challenge()); if (lost) { lost = false; throw new TypeError('lost'); } return answer(NONE); }, () => (lost || sent.length < 3 ? TWO : NONE));
  await tap(ACCEPT);
  await screen.findByText(/^Nothing was accepted\. The passkey check was cancelled/);
  await tap(ACCEPT);
  await screen.findByText(/^No answer came back/);
  await tap(ACCEPT);
  await screen.findByText('Accepted. You can resume trading now.');
  expect(sent.map(s => s.path.split('/').at(-1))).toEqual(['challenge', 'accept', 'accept']);
  expect(sent[2]!.body).toEqual(sent[1]!.body);
  document.body.innerHTML = '';
  differ(() => refuse('no_passkey', 'Set up a passkey first. Nothing was accepted.', 409), () => TWO);
  await tap(ACCEPT);
  await screen.findByText('Set up a passkey first. Nothing was accepted.');
});

test('an old or failed comparison offers nothing to accept, one that cannot be read says so, and another stop shows none of it', async () => {
  let now: Differences | null = { ...TWO, can_accept: false };
  differ(order, () => now);
  await screen.findByText('Nothing can be accepted yet.');
  screen.getByText('NOVA gets no new stop-loss by itself.'); // in sight while the figures are not fresh too
  openMore();
  screen.getByText('These figures are not fresh, or not settled yet, so nothing can be accepted now. Pentad waits until that is clear.');
  expect(screen.queryByRole('button', { name: ACCEPT })).toBeNull();
  now = TWO;
  await tap('Look again');
  await screen.findByRole('button', { name: ACCEPT });
  document.body.innerHTML = '';
  differ(order, () => null);
  await screen.findByText('The difference could not be read');
  openMore();
  screen.getByText(/ Trading stays stopped until you resume it\.$/);
  document.body.innerHTML = '';
  differ(order, () => ({ ...NONE, settled: true }));
  await screen.findByText('Everything matches again');
  openMore();
  screen.getByText('Last compared today, 08:59 UK.');
  document.body.innerHTML = '';
  differ(order, () => NONE); // two empty lists alone do not say that
  await screen.findByText('Being compared with Alpaca');
  openMore();
  screen.getByText('Last compared today, 08:59 UK. Pentad compares again within a minute.');
  expect(screen.queryByText(/Everything matches|Accepted/)).toBeNull();
  for (const other of [stopped, demo.demoAgents('paper'), { ...apart, sample: true }]) {
    document.body.innerHTML = '';
    differ(order, () => TWO, other);
    await screen.findByText('Risk limits');
    expect(screen.queryByText(/does not match/)).toBeNull();
  }
});

test('accepted figures do not come back with a read before the next comparison, and a new difference does', async () => {
  let now = TWO;
  differ(s => (s.path.endsWith('/challenge') ? answer(challenge()) : answer(NONE)), () => now);
  await tap(ACCEPT);
  await screen.findByText('Accepted. You can resume trading now.');
  fireEvent(document, new Event('visibilitychange')); // the app is opened again
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) => url === '/api/differences' && !init?.method).length).toBeGreaterThan(2));
  expect(screen.queryByText(/^NOVA: Alpaca/)).toBeNull();
  now = { ...TWO, compared_at: '2026-12-29T09:00:30Z', differences: [LESS] };
  fireEvent(document, new Event('visibilitychange'));
  await screen.findByText('Cash: Alpaca has $0.01 less.');
});

const GONE = { id: 'o-1', symbol: 'NOVA', open_at: 'pentad' } as const, BACK = { id: 'o-2', symbol: 'BTC/USD', open_at: 'alpaca' } as const;
const only = (orders: Differences['orders'], can_accept = true): Differences => ({ ...TWO, differences: [], orders, can_accept });
const GONE_LINE = 'NOVA: Alpaca does not list an order that Pentad has open.', BACK_LINE = "BTC: Alpaca has an order open that has ended in Pentad's records.";

test('an order that Alpaca does not have is named, and taken off with the passkey for just that order', async () => {
  let now = only([GONE]);
  differ(s => { if (s.path.endsWith('/challenge')) return answer(challenge()); now = NONE; return answer(NONE); }, () => now);
  await screen.findByText(GONE_LINE);
  openMore();
  expect(screen.getByText(/^Alpaca says it has no such order\. Pentad can take it off its records\. .* Trading stays stopped until you resume it\./)).toBeTruthy();
  expect(screen.queryByText(/figures/)).toBeNull(); // there are none
  expect(screen.getByText(/If it turns up at Alpaca after all, Pentad tells you, and cancels it unless it is a stop-loss\.$/)).toBeTruthy();
  await tap("Take it off Pentad's records");
  await screen.findByText('Accepted. You can resume trading now.');
  expect(sent.map(s => s.body)).toEqual([{ differences: [], orders: [GONE] }, { differences: [], orders: [GONE], proof: PROOF }]);
  AcceptAsked.parse(sent[0]!.body); AcceptSent.parse(sent[1]!.body);
  document.body.innerHTML = '';
  differ(order, () => only([GONE, { ...GONE, id: 'o-3', symbol: 'KITE' }]));
  await screen.findByRole('button', { name: "Take them off Pentad's records" });
});

test('figures and an order together: one touch for both, and it says that the order goes with them', async () => {
  differ(s => (s.path.endsWith('/challenge') ? answer(challenge()) : answer(NONE)), () => ({ ...TWO, orders: [GONE] }));
  await screen.findByText(GONE_LINE);
  openMore();
  expect(screen.getByText(/Pentad takes it off its records with the figures\./)).toBeTruthy();
  await tap(ACCEPT);
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]!.body).toEqual({ differences: [LESS, SHARE], orders: [GONE], proof: PROOF });
});

test('an order that may still fill, and one that is open at Alpaca, are named and never offered, offline too', async () => {
  const buttons = (): string[] => [...screen.getByRole('region', { name: 'What does not match' }).querySelectorAll('button:not(.why-i)')].map(b => b.textContent);
  differ(order, () => only([GONE], false));
  await screen.findByText('Nothing can be accepted yet.');
  openMore();
  screen.getByText('The order may still fill, or have filled. Pentad keeps asking.');
  expect(screen.queryByText(/Alpaca says it has no such order/)).toBeNull();
  expect(buttons()).toEqual(['Look again']);
  document.body.innerHTML = '';
  differ(order, () => ({ ...TWO, orders: [BACK], can_accept: false }));
  await screen.findByText(BACK_LINE);
  // It may be the only stop-loss of a holding, and only the Owner can end it: that is in sight.
  for (const words of ['Two stop-losses for BTC at Alpaca? Cancel the older one there.', 'NOVA gets no new stop-loss by itself.', 'Nothing can be accepted yet.']) screen.getByText(words);
  openMore();
  // Never "cancel it" for one that may be the only stop-loss of a holding.
  await screen.findByText("Alpaca has an order that Pentad's records say is over. Pentad cancels a buy or a sale there by itself. It leaves an old stop-loss alone: if Alpaca shows two for the same stock or coin, cancel the older one there. Nothing can be accepted until then.");
  expect(buttons()).toEqual(['Look again']);
  document.body.innerHTML = '';
  const reads = vi.mocked(fetch).getMockImplementation()!; // what was read is saved: now the connection goes
  vi.mocked(fetch).mockImplementation(async (url, init) => { if (init?.method) return reads(url, init); throw new TypeError('offline'); });
  render(<App />);
  await screen.findByText(BACK_LINE);
  expect(buttons()).toEqual(['Look again']);
});

test('an order that changed before the touch: nothing was accepted, and what is there now can be looked at', async () => {
  let now = only([GONE]);
  differ(() => { now = only([{ ...GONE, symbol: 'KITE', id: 'o-9' }]); return refuse('figures_moved', 'Moved.', 409); }, () => now);
  await tap("Take it off Pentad's records");
  await screen.findByText('This has changed. Look at it again. Nothing was accepted.');
  await screen.findByText('KITE: Alpaca does not list an order that Pentad has open.');
  expect(screen.queryByText(/^Accepted/)).toBeNull();
});

test('an answer that is no accept is never called one', async () => {
  for (const odd of [TWO, { ...NONE, orders: [GONE] }, { ...NONE, compared_at: null }]) {
    letGo('/api/differences');
    differ(s => (s.path.endsWith('/challenge') ? answer(challenge()) : answer(odd)), () => TWO);
    await tap(ACCEPT);
    await screen.findByText('Pentad could not confirm that. Look at it again.');
    expect(screen.queryByText(/^Accepted/)).toBeNull();
    document.body.innerHTML = '';
  }
});

test('an answer saved before the app knew of orders leaves the screen and its Stop whole', async () => {
  const { orders, settled, ...old } = TWO;
  expect([orders, settled]).toEqual([[], false]); // what it did not have
  open('/agents', order, KEYS, NOVA, apart, undefined, () => ({ '/api/differences': old }));
  await screen.findByText('NOVA: Alpaca has 1 share more.');
  await screen.findByText('Risk limits');
  document.body.innerHTML = '';
  open('/agents', order, KEYS, NOVA, apart, undefined, () => ({ '/api/differences': { ...old, differences: [] } }));
  await screen.findByText('Being compared with Alpaca');
});
