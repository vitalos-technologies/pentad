// The fixed sentences of Activity for what only a notification says (APP-255). A stored title or text is never passed on: the kind and the
// key of a notice pick its sentence, and the name of a share or a coin is all that is put into one.

/** By the key, up to its first colon. `its` is the whole key, without the account in front. */
const BY_KEY: Record<string, (name: string, its: string) => string> = {
  unsent: n => `The order for ${n} did not reach Alpaca.`,
  stuck: n => `The sale of ${n} was not sent.`,
  waiting: n => `The sale of ${n} had to wait.`,
  overdue: n => `The order for ${n} was still open after its day.`,
  unlisted: n => `The order for ${n} filled, but its fills could not be read.`,
  'order-silent': n => `Alpaca did not answer about the order for ${n}.`,
  back: n => `An order for ${n} that Alpaca had not listed came back.`,
  'no-stop': (n, its) => (its.endsWith(':changed') ? `The stop-loss of ${n} was changed at Alpaca.` : `${n} had no stop-loss.`),
  'no-stop-night': n => (n ? `${n} had no stop-loss for the next session.` : 'Some shares had no stop-loss for the next session.'),
  'no-stop-night-over': () => 'The stop-losses were in place again.',
  'stop-cancelled': n => `The stop-loss of ${n} was cancelled at Alpaca.`,
  'stops-unread': () => 'The stop-losses could not be checked.',
  'no-price': () => 'Pentad had no fresh price for something you hold.',
  'market-hours': () => "Alpaca's clock and its calendar did not agree.",
  'splits-unread': n => `${n} was not checked for a split.`,
  split: n => `A split of ${n} was listed.`,
  'stop-open': n => `The stop-loss of ${n} could not be cancelled.`,
  ticker: n => `${n} was gone from the account, and may have a new ticker.`,
  'split-price': n => `${n} split, but not in your account.`,
  'split-none': n => `${n} did not split after all.`,
  'split-unclear': n => `It was not clear whether ${n} had split.`,
  'round-late': () => 'Pentad was not watching your orders for a while.',
  'watchdog-late': () => 'Pentad was not watching itself for a while.',
  'account-blocked': () => 'Alpaca had blocked the account.',
  'account-settings': () => 'A setting at Alpaca had changed.',
  'loss-day': () => 'Buys stopped: the daily loss limit was reached.',
  switch: () => 'Something else was found while trading was stopped.',
  limits: () => 'You changed your limits.',
  journal: () => "The check of Pentad's records found something, or was late.",
  'journal-lock': () => "The lock on Pentad's records did not hold, or could not be checked.",
  device: (_, its) => (its.endsWith(':added') ? 'A device was added.' : 'A device was removed.'),
};
const PASSKEY: Record<string, string> = {
  added: 'A passkey was added.', removed: 'A passkey was removed.', code: 'A recovery code was set.', reset: 'A reset of the passkeys was asked for.', 'reset-cancelled': 'A reset of the passkeys was cancelled.', 'wrong-code': 'A wrong recovery code was typed.',
};
const BY_KIND: Record<string, (name: string, its: string, target?: string | null) => string> = {
  // In the words of its notice, with the price from the alert itself: that never changes once it is set.
  price_alert: (n, its, target) => (its.endsWith(':split') ? `${n} split, so its price alert ended.` : `${n} crossed ${target ?? 'your price alert'}.`),
  reminder: () => 'A reminder from your calendar.',
  proposal_ending: () => 'Proposals were about to end.',
  weekly_report: () => 'The weekly report was written.',
  run_goes_without: () => 'What the daily run goes without has changed.',
  run_problem: (_, its) => (its.endsWith(':late') ? 'The daily run was late.' : 'The daily run did not start.'),
  universe_refused: () => 'A new list of stocks was not let in.',
  universe_first: () => 'The first list of stocks was ready to read.',
  list_let_in: () => 'A new list of stocks came into use.',
  list_renewed: () => 'A new list of stocks came into use.',
  name_gone: () => 'A stock or coin had no price any more.',
  big_move: n => `${n} had no price that evening.`,
  export_broken: () => 'The backup had a fault.',
  journal_broken: () => 'The journal of the evening was not in order.',
  look_late: () => 'Pentad was not checked from outside for a while.',
  money_differs: () => 'Two amounts in Pentad did not agree.',
};

export const ANOTHER = 'Another event.';
/** What the notice is about, in one of the sentences above. */
export function sentenceOf(kind: string, its: string, symbol: string | null, target?: string | null): string {
  const [first = '', second = ''] = its.split(':'), name = symbol ?? 'a stock or coin';
  const say = Object.hasOwn(BY_KIND, kind) ? BY_KIND[kind] : Object.hasOwn(BY_KEY, first) ? BY_KEY[first] : undefined;
  if (first === 'passkey') return Object.hasOwn(PASSKEY, second) ? PASSKEY[second]! : ANOTHER;
  const text = say ? say(name, its, target) : ANOTHER;
  return text[0]!.toUpperCase() + text.slice(1);
}
/** Those about an order, by the start of their key. */
export const ABOUT_ORDERS = ['ending', 'unsent', 'stuck', 'waiting', 'overdue', 'unlisted', 'order-silent', 'back'];
