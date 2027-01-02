import type { NoticeGroup } from '@pentad/shared/schemas';

/**
 * The kinds of notice that may be muted, or held back in the quiet hours, each in the group it has on screen 42 (APP-242). It is a closed list
 * the safe way round: a kind that isn't here, a new one too, is about safety, goes out at any hour and can't be turned off. So a kind is put
 * here only on purpose. `order_filled` is not, nor `stop_sold`: both say what became of the Owner's money. Neither are `big_move` and `name_gone`:
 * both can be about a holding, and want the Owner to look.
 */
export const MAY_WAIT: Readonly<Record<string, NoticeGroup>> = {
  proposal_ready: 'proposals', proposal_blocked: 'proposals', proposal_ending: 'proposals',
  research_complete: 'evening', weekly_report: 'evening',
  universe_first: 'names', list_renewed: 'names',
  price_alert: 'alerts', reminder: 'reminders',
};

/**
 * What follows "Proposal alerts" on Agents: news of the trades and of the evening that needs nobody. Everything else reaches the phone whether
 * that switch is on or off: what needs the Owner or tells of a fault, a new kind too, and what was asked for by itself, a price alert or a
 * reminder. So a silent evening is never one that went wrong. What Intelligence tells follows it too (`intel_…`, in the query itself), and has
 * switches of its own; at night it stands in the app only and does not come afterwards (docs/62, section 5).
 */
export const WITH_PROPOSALS: readonly string[] = [...Object.keys(MAY_WAIT).filter(k => k !== 'price_alert' && k !== 'reminder'), 'order_filled'];
