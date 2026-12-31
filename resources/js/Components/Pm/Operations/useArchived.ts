import { useEffect, useRef, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import type { PmOperationGoal, PmOperationPlan } from '../../../types/pm';

type Cache = { plans: Map<number, PmOperationPlan>; goals: Map<number, PmOperationGoal>; page: number; more: boolean };
const empty = (): Cache => ({ plans: new Map(), goals: new Map(), page: 0, more: false });

/**
 * The page only holds light rows for archived goals and plans. Their full details are fetched when
 * "Show archived" or a search that includes them asks, then kept so hide and show is instant.
 */
export function useArchived(query: string) {
  const [show, setShow] = useState(false);
  const [include, setInclude] = useState(false);
  const [cache, setCache] = useState<Cache>(empty);
  const [found, setFound] = useState<{ q: string; plans: PmOperationPlan[]; goals: PmOperationGoal[] } | null>(null);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const q = include ? query.trim() : '';

  async function fetchPage(page: number) {
    if (busy.current) return;
    busy.current = true; setError('');
    try {
      const { data } = await pmApi.archivedOperations({ page });
      setCache((c) => ({
        plans: new Map([...c.plans, ...data.plans.map((p) => [p.id, p] as const)]),
        goals: new Map(data.goals.map((g) => [g.id, g] as const)), page, more: data.more,
      }));
    } catch { setError('Unable to load archived items.'); }
    finally { busy.current = false; }
  }
  useEffect(() => { if (show && !cache.page) void fetchPage(1); }, [show, cache.page]);
  useEffect(() => {
    if (!q) return setFound(null);
    let live = true;
    const timer = setTimeout(() => {
      pmApi.archivedOperations({ q }).then(({ data }) => { if (live) setFound({ q, plans: data.plans, goals: data.goals }); })
        .catch(() => { if (live) setError('Unable to search archived items.'); });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);

  const planOf = (p: PmOperationPlan) => cache.plans.get(p.id) ?? found?.plans.find((x) => x.id === p.id);
  const goalOf = (g: PmOperationGoal) => cache.goals.get(g.id) ?? found?.goals.find((x) => x.id === g.id);
  return {
    show, setShow, include, setInclude, error, more: show && cache.more,
    loadMore: () => void fetchPage(cache.page + 1),
    /** Forget what was fetched, after something is archived, restored or edited. */
    reset: () => { setCache(empty()); setFound(null); },
    plan: (p: PmOperationPlan) => (p.archived_at ? planOf(p) ?? p : p),
    goal: (g: PmOperationGoal) => (g.archived_at ? goalOf(g) ?? g : g),
    /** Whether a row belongs in the list right now. */
    planShown: (p: PmOperationPlan) => !p.archived_at || ((show || !!found) && !!planOf(p)),
    goalShown: (g: PmOperationGoal) => !g.archived_at || ((show || !!found) && !!goalOf(g)),
  };
}

export async function archiveAllCompleted(): Promise<boolean> {
  if (!window.confirm('Archive every completed goal and plan? They stay in all totals and can be restored.')) return false;
  await pmApi.archiveCompletedOperations();
  return true;
}
