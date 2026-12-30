import type { NoticeGroup } from '@pentad/shared/schemas';

/**
 * The kinds of notice that may be muted, or held back in the quiet hours, each in the group it has on screen 42 (APP-242). It is a closed list
 * the safe way round: a kind that isn't here, a new one too, is about safety, goes out at any hour and can't be turned off. So a kind is put
 * here only on purpose. `order_filled` is not: under it a stop-loss tells that it sold.
 */
export const MAY_WAIT: Readonly<Record<string, NoticeGroup>> = {
  proposal_ready: 'proposals', proposal_blocked: 'proposals',
  research_complete: 'evening', weekly_report: 'evening', big_move: 'evening',
  universe_first: 'names', list_renewed: 'names', name_gone: 'names',
  price_alert: 'alerts', reminder: 'reminders',
};
