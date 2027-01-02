// Screen 65: the limits the Owner can change (ADR-033, APP-289).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { demoLimits, demoPasskeys } from '@pentad/shared/demo';
import { Limits, LimitsAsked, LimitsSent, type OrderChallenge } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';
import { letGo } from '../src/passkey.ts';

const ID = 'cGhvbmUta2V5'; // "phone-key"
const PROOF = { passkey_id: ID, client_data: 'Y2xpZW50', authenticator_data: 'YXV0aA', signature: 'c2lnbmVk' };
const buf = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer;
const get = vi.fn<(o: CredentialRequestOptions) => Promise<unknown>>();
const OWN: Limits = { ...demoLimits('paper'), sample: false };
const withOne = (name: string, more: object): Limits => Limits.parse({ ...OWN, limits: OWN.limits.map(l => (l.name === name ? { ...l, ...more } : l)) });
const WAITS = { value: 1_200, counts_from: '2026-12-29T21:15:00.000Z', made_at: '2026-12-28T20:10:00.000Z' };
const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const challenge: OrderChallenge = { as_of: OWN.as_of, mode: 'paper', sample: false, challenge: 'bGltaXRz', rp_id: 'localhost', passkey_ids: [ID], expires_at: '2026-12-29T23:59:00Z' };

let sent: [path: string, body: unknown][] = [], reads = 0;
const open = (limits: Limits, change: () => Response = () => answer(limits)): void => {
  sent = []; reads = 0;
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (!init?.method) { if (url === '/api/limits') { reads++; return answer(limits); } return url === '/api/passkeys' ? answer({ ...demoPasskeys('paper'), sample: false }) : answer({}, 404); }
    sent.push([url as string, JSON.parse(init.body as string)]);
    return (url as string).endsWith('/challenge') ? answer(challenge) : change();
  });
  window.history.replaceState(null, '', '/settings/limits');
  render(<App />);
};
const slide = async (name: string, to: number): Promise<void> => { fireEvent.change(await screen.findByRole('slider', { name }), { target: { value: String(to) } }); };
const save = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
const question = async (): Promise<HTMLElement> => { fireEvent.click(save()); return screen.findByRole('alertdialog'); };

beforeEach(() => {
  letGo('/api/limits');
  get.mockReset().mockResolvedValue({ rawId: buf('phone-key'), response: { clientDataJSON: buf('client'), authenticatorData: buf('auth'), signature: buf('signed') } });
  vi.stubGlobal('PublicKeyCredential', () => { /* only its presence is asked */ });
  vi.stubGlobal('navigator', Object.create(navigator, { credentials: { value: { get } }, onLine: { value: true } }));
});

test('a raise: what changes, that it is not in force yet, the passkey, then the change with its proof', async () => {
  open(OWN, () => answer(withOne('max_position', { waits: WAITS })));
  await slide('Maximum position', 1_200);
  screen.getByText('Now: 10%');
  const asked = await question();
  within(asked).getByText('Maximum position: 10% to 12%. It is kept and not in force yet: it counts after the ten practice evenings. Until then the limits in force stay as they are.');
  expect(sent).toEqual([]);
  fireEvent.click(within(asked).getByRole('button', { name: 'Use my passkey' }));
  await waitFor(() => expect(sent).toHaveLength(2));
  const changes = [{ name: 'max_position', from: 1_000, to: 1_200 }];
  expect(sent).toEqual([['/api/limits/challenge', { changes }], ['/api/limits', { changes, proof: PROOF }]]);
  LimitsAsked.parse(sent[0]![1]); LimitsSent.parse(sent[1]![1]);
});

test('lowering asks for no passkey, and says that the higher limit is in force until then', async () => {
  open(OWN);
  await slide('Daily loss limit', 100);
  const asked = await question();
  within(asked).getByText(/^Daily loss limit: 2% to 1%\. .* Until then the limits in force stay as they are, also where you choose a lower one\.$/);
  fireEvent.click(within(asked).getByRole('button', { name: 'Change' }));
  await waitFor(() => expect(sent).toEqual([['/api/limits', { changes: [{ name: 'daily_loss', from: 200, to: 100 }], proof: null }]]));
  expect(get).not.toHaveBeenCalled();
});

test('each limit says what it does, with the value on its slider', async () => {
  open(OWN);
  await slide('Maximum position', 1_200);
  openMore();
  screen.getByText('The biggest part of your portfolio that one stock or coin may be after a buy, with what you already hold of it. At 12%, that is $1,200 of every $10,000. The agents propose 2% to 5% at a time.');
  screen.getByText(/At 2%, that is \$200 of every \$10,000\.$/);
  screen.getByText(/More than \$6 a day will count only once Pentad also stops at \$200 a month\.$/);
});

test('an AI budget above $6 says what else it waits for, under the button and before the passkey; $6 does not', async () => {
  const more = 'AI budget: also waits for the monthly stop.';
  open(OWN);
  await slide('AI budget', 6_000_000);
  expect(screen.queryByText(more)).toBeNull();
  await slide('AI budget', 8_000_000);
  screen.getByText(more);
  within(await question()).getByText(/it counts after the ten practice evenings\. An AI budget above \$6 also waits for the stop at \$200 a month\. Until then/);
});

test('no touch, no change', async () => {
  get.mockRejectedValue(new DOMException('no', 'NotAllowedError'));
  open(OWN);
  await slide('AI budget', 9_000_000);
  fireEvent.click(within(await question()).getByRole('button', { name: 'Use my passkey' }));
  await screen.findByText(/^Nothing was changed\. The passkey check was cancelled/);
  expect(sent.map(([path]) => path)).toEqual(['/api/limits/challenge']);
});

test('a raise that waits is shown as chosen, with the value in force, and is taken back without a passkey', async () => {
  open(withOne('max_position', { waits: WAITS }));
  expect((await screen.findByRole<HTMLInputElement>('slider', { name: 'Maximum position' })).value).toBe('1200');
  screen.getByText('Now: 10%');
  expect(save().disabled).toBe(true);
  openMore();
  screen.getByText('You raised it to 12%: today, 20:10 UK.');
  await slide('Maximum position', 1_000);
  const asked = await question();
  within(asked).getByText(/^Maximum position stays at 10%\./);
  fireEvent.click(within(asked).getByRole('button', { name: 'Change' }));
  await waitFor(() => expect(sent).toEqual([['/api/limits', { changes: [{ name: 'max_position', from: 1_000, to: 1_000 }], proof: null }]]));
});

test.each([['stopped', 'No limit can be raised while trading is stopped.'], ['loss_limit', 'No limit can be raised while buying is stopped.']] as const)('%s: no raise can be saved, and a lower one can', async (no_raise, why) => {
  open({ ...OWN, no_raise });
  await slide('Maximum position', 1_200);
  screen.getByText(why);
  expect(save().disabled).toBe(true);
  await slide('Maximum position', 800);
  expect(screen.queryByText(why)).toBeNull();
  expect(save().disabled).toBe(false);
});

test('when the limits have moved meanwhile, it says so and reads them again', async () => {
  open(OWN, () => answer({ error: { code: 'limits_moved', message: 'The limits have changed. Look at them again. Nothing was changed.' } }, 409));
  await slide('Daily loss limit', 100);
  const before = reads;
  fireEvent.click(within(await question()).getByRole('button', { name: 'Change' }));
  await screen.findByText('The limits have changed. Look at them again. Nothing was changed.');
  await waitFor(() => expect(reads).toBeGreaterThan(before));
});

test('the sample changes nothing and says so', async () => {
  open(demoLimits('paper'));
  await slide('Maximum position', 1_200);
  fireEvent.click(within(await question()).getByRole('button', { name: 'Use my passkey' }));
  await screen.findByText('This is sample data. Nothing was changed.');
  expect(sent).toEqual([]);
});
