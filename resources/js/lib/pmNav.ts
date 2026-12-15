import { useEffect, useState } from 'react';

/**
 * The PM dashboard is one Inertia page (Pages/Pm/App) that shows one panel per tab.
 * Each tab still has its own address (/pm, /pm/projects, ...) so Back / Forward / refresh /
 * bookmarks work, but switching tabs only changes the browser history and React state —
 * nothing is requested from Laravel. Nested state inside a tab (open project / task /
 * sub-task, selected meeting…) lives in that tab's query string, e.g.
 * /pm/projects?project=<id>&ptab=tasks&task=<id>&sub=<id>.
 */
/** The page's name. Change it here and the sidebar, the page title and the guide all follow. */
export const CHECKIN_NAME = 'Check-in';

export type PmPage = 'today' | 'team' | 'tasks' | 'operations' | 'projects' | 'minutes' | 'checkin' | 'brief' | 'plan-manager' | 'reports' | 'scope' | 'git' | 'qa' | 'qa-reports' | 'checklist' | 'action-list' | 'dictionary' | 'more';

export const PM_PAGES: { key: PmPage; label: string; href: string }[] = [
  { key: 'today', label: 'Today', href: '/pm' },
  { key: 'team', label: 'Team workload', href: '/pm/team' },
  { key: 'operations', label: 'Operations & Requests', href: '/pm/operations' },
  { key: 'projects', label: 'Projects & tasks', href: '/pm/projects' },
  { key: 'minutes', label: 'Meetings & follow-ups', href: '/pm/minutes' },
  { key: 'checkin', label: CHECKIN_NAME, href: '/pm/checkin' },
  { key: 'brief', label: 'Brief to tickets', href: '/pm/brief' },
  { key: 'plan-manager', label: 'Plan manager', href: '/pm/plan-manager' },
  { key: 'reports', label: 'Reports', href: '/pm/reports' },
  { key: 'scope', label: 'Scope check', href: '/pm/scope' },
  { key: 'git', label: 'Git', href: '/pm/git' },
  { key: 'qa-reports', label: 'QA Reports', href: '/pm/qa-reports' },
  { key: 'qa', label: 'QA Center', href: '/pm/qa' },
  { key: 'checklist', label: 'Daily Checklist', href: '/pm/checklist' },
  { key: 'action-list', label: 'My Action List', href: '/pm/action-list' },
  { key: 'dictionary', label: 'Dictionary', href: '/pm/dictionary' },
  { key: 'more', label: 'More', href: '/pm/more' },
];

export const isPmPage = (v: string): v is PmPage => PM_PAGES.some((p) => p.key === v);

/** Fired after every URL change made by the app (tab switch or query-string change). */
export const URL_EVENT = 'pm:urlchange';
const NAV_EVENT = 'pm:navigate';

type Params = Record<string, string | null | undefined>;

/** "/pm/projects" -> 'projects', "/pm" -> 'today'. */
export function pageFromPath(pathname: string = window.location.pathname): PmPage {
  const seg = pathname.replace(/\/+$/, '').split('/')[2];
  if (seg === 'tasks') return 'projects'; // Legacy All Tasks URL now opens the combined Projects workspace.
  return seg && isPmPage(seg) ? seg : 'today';
}

const toSearch = (params: Params): string => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && qs.set(k, v));
  const s = qs.toString();
  return s ? `?${s}` : '';
};

export function pmUrl(page: PmPage, params: Params = {}): string {
  return PM_PAGES.find((p) => p.key === page)!.href + toSearch(params);
}

/** Reuses Inertia's history.state (so its bookkeeping stays valid) but points its url at the new address. */
export function nextHistoryState(url: string): unknown {
  const s = window.history.state;
  return s && typeof s === 'object' && typeof (s as { url?: unknown }).url === 'string' ? { ...s, url } : s;
}

/** Where each tab was left (query string), so coming back to a tab restores its open project / meeting. */
const remembered: Partial<Record<PmPage, string>> = {};

/**
 * Switch tab without a server request.
 *  - params omitted  -> return to where that tab was left
 *  - params given    -> exactly those params ({} = the tab's start screen)
 */
export function visitPm(page: PmPage, params?: Params, opts: { replace?: boolean } = {}) {
  remembered[pageFromPath()] = window.location.search;

  const url = PM_PAGES.find((p) => p.key === page)!.href + (params ? toSearch(params) : (remembered[page] ?? ''));
  if (url === `${window.location.pathname}${window.location.search}`) return;

  window.history[opts.replace ? 'replaceState' : 'pushState'](nextHistoryState(url), '', url + window.location.hash);
  window.dispatchEvent(new Event(URL_EVENT));
  window.dispatchEvent(new Event(NAV_EVENT));
}

/** The tab the address bar is on right now. Updates on tab clicks and Back / Forward. */
export function usePmPage(initial: PmPage = 'today'): PmPage {
  const [page, setPage] = useState<PmPage>(() => (typeof window === 'undefined' ? initial : pageFromPath()));

  useEffect(() => {
    const sync = () => setPage(pageFromPath());
    sync();
    window.addEventListener('popstate', sync);
    window.addEventListener(NAV_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(NAV_EVENT, sync);
    };
  }, []);

  return page;
}

/** "← Back to Check-in": set before sending someone to another tab, so they can return in one click. */
export type ReturnTo = { page: PmPage; params: string; label: string };
const RETURN_EVENT = 'pm:return-changed';
let returnTo: ReturnTo | null = null;

export function setReturnTo(): void {
  const page = pageFromPath();
  returnTo = { page, params: window.location.search, label: PM_PAGES.find((p) => p.key === page)?.label ?? 'previous page' };
  window.dispatchEvent(new Event(RETURN_EVENT));
}

export function clearReturnTo(): void {
  returnTo = null;
  window.dispatchEvent(new Event(RETURN_EVENT));
}

/** The pending return link, hidden while you are already on that page. */
export function useReturnTo(current: PmPage): ReturnTo | null {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    window.addEventListener(RETURN_EVENT, on);
    return () => window.removeEventListener(RETURN_EVENT, on);
  }, []);
  // Arriving back on the page you left clears the link.
  useEffect(() => { if (returnTo && returnTo.page === current) clearReturnTo(); }, [current]);
  return returnTo && returnTo.page !== current ? returnTo : null;
}
