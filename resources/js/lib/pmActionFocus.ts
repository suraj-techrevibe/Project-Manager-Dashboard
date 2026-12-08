/** Lets other pages open My Action List already filtered (e.g. the Today summary). */
export type ActionSpecial = null | 'starred' | 'followups' | 'waiting_nodate' | 'inbox_old' | 'stale' | 'high_noplan';
export type ActionView = 'open' | 'inbox' | 'today' | 'overdue' | 'upcoming' | 'nodate' | 'waiting' | 'done' | 'archived' | 'all';
export type ActionFocus = { special: ActionSpecial; view: ActionView };

const KEY = 'pm:action-focus'; export const ACTION_FOCUS_EVENT = 'pm:action-focus';

/** Remember the filter (for a list that is not mounted yet) and tell a mounted list to apply it. */
export function requestActionFocus(f: ActionFocus) {
  try { sessionStorage.setItem(KEY, JSON.stringify(f)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent<ActionFocus>(ACTION_FOCUS_EVENT, { detail: f }));
}
export function takeActionFocus(): ActionFocus | null {
  try { const raw = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return raw ? (JSON.parse(raw) as ActionFocus) : null; } catch { return null; }
}
