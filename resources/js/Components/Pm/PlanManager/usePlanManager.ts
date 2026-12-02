import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { clone, mergePeople, today, type Ctx, type Doc, type ExtCard, type Live } from '../../../lib/pmPlan';
import { useEmployees } from '../Projects/ui';
import type { Project as TaskmanduProject } from '../../../types/pm';

export type SaveState = 'saved' | 'saving' | 'error' | 'conflict';
export type SendResult = { task_id: number; ok: boolean; error: string | null; action?: string | null };

function errorText(e: any, fallback: string): string {
  return e?.response?.data?.message || e?.response?.data?.error || fallback;
}

/** Loads the Plan manager workspace, saves every change a moment after you make it, and exposes the maths context. */
export function usePlanManager() {
  const { employees } = useEmployees();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [live, setLive] = useState<Record<string, Live>>({});
  const [ext, setExt] = useState<ExtCard[]>([]);
  const [projects, setProjects] = useState<TaskmanduProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const docRef = useRef<Doc | null>(null);
  const revision = useRef(0);
  const dirty = useRef(false);
  const busy = useRef<Promise<void> | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      const [plan, list, out] = await Promise.all([pmApi.planManager(), pmApi.projects().catch(() => null), pmApi.planExternal().catch(() => null)]);
      if (out) setExt(out.data.cards);
      const loadedDoc = plan.data.doc ?? null;
      if (loadedDoc) loadedDoc.requests ??= [];
      docRef.current = loadedDoc; revision.current = plan.data.revision; dirty.current = false;
      setDoc(loadedDoc); setLive(plan.data.live ?? {}); setSave('saved'); setSaveError(null); setLoadedAt(new Date());
      if (list) setProjects(list.data.projects);
    } catch (e) { setLoadError(errorText(e, 'Could not load the Plan manager.')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    if (busy.current) return busy.current.then(() => (dirty.current ? flush() : undefined));
    if (!dirty.current || !docRef.current) return Promise.resolve();
    dirty.current = false; setSave('saving');
    const run = pmApi.savePlanManager(revision.current, docRef.current).then(({ data }) => {
      revision.current = data.revision; setLive(data.live ?? {}); if (!dirty.current) setSave('saved');
    }).catch((e) => {
      dirty.current = true;
      if (e?.response?.status === 409) { setSave('conflict'); setSaveError(errorText(e, 'Changed somewhere else.')); } else { setSave('error'); setSaveError(errorText(e, 'Could not save.')); }
    }).finally(() => { busy.current = null; });
    busy.current = run;
    return run.then(() => (dirty.current && !['conflict', 'error'].includes(stateRef.current) ? flush() : undefined));
  }, []);
  const stateRef = useRef<SaveState>('saved');
  stateRef.current = save;

  /** Change a copy of the workspace. The mutator may add ids with `d.nid++`. */
  const update = useCallback((mutate: (d: Doc) => void) => {
    if (!docRef.current || stateRef.current === 'conflict') return;
    const next = clone(docRef.current); mutate(next);
    docRef.current = next; dirty.current = true; setDoc(next); setSave('saving');
    window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { void flush(); }, 700);
  }, [flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); window.clearTimeout(timer.current); void flush(); };
  }, [flush]);

  /** Create (or update) the chosen tasks and subtasks in Taskmandu. */
  const send = useCallback(async (ids: number[], update_: boolean): Promise<SendResult[]> => {
    await flush();
    if (stateRef.current === 'conflict' || stateRef.current === 'error') throw new Error('Fix the save problem first.');
    const { data } = await pmApi.sendPlanManager(ids, update_);
    docRef.current = data.doc ?? docRef.current; revision.current = data.revision; setDoc(data.doc ?? null); setLive(data.live ?? {});
    return data.results;
  }, [flush]);

  const people = useMemo(() => mergePeople(doc?.staff ?? [], employees), [doc?.staff, employees]);
  const ctx: Ctx | null = useMemo(() => (doc ? { doc, people, live, ext, today: today() } : null), [doc, people, live, ext]);

  return { ctx, update, send, reload: load, loading, loadError, save, saveError, loadedAt, employees, projects, retry: flush };
}
export type PlanApi = ReturnType<typeof usePlanManager>;
