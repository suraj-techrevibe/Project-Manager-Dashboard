import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { adoptLive, archiveFinished, clone, mergePeople, normalizeDoc, today, type Ctx, type Doc, type ExtCard, type Live } from '../../../lib/pmPlan';
import { useEmployees } from '../Projects/ui';
import type { Project as TaskmanduProject } from '../../../types/pm';
import type { TeamCal } from '../../../lib/pmPlan';

export type SaveState = 'saved' | 'saving' | 'error' | 'conflict';
export type SyncState = 'idle' | 'pending' | 'syncing' | 'synced' | 'error';
export type SendResult = { task_id: number; ok: boolean; error: string | null; action?: string | null; status?: string | null; kept?: string[] };

function errorText(e: any, fallback: string): string {
  return e?.response?.data?.message || e?.response?.data?.error || fallback;
}

/** Loads the Plan manager workspace, saves every change a moment after you make it, and exposes the maths context. */
export function usePlanManager() {
  const { employees } = useEmployees();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [live, setLive] = useState<Record<string, Live>>({});
  const [matches, setMatches] = useState<NonNullable<Ctx['matches']>>({});
  const [ext, setExt] = useState<ExtCard[]>([]);
  const [cal, setCal] = useState<TeamCal | null>(null);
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
      const from = today(), to = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
      const [plan, list, out, teamCal] = await Promise.all([pmApi.planManager(), pmApi.projects().catch(() => null), pmApi.planExternal().catch(() => null), pmApi.teamCalendar(from, to).catch(() => null)]);
      if (teamCal) setCal(teamCal.data);
      if (out) setExt(out.data.cards);
      const loadedDoc = plan.data.doc ? normalizeDoc(plan.data.doc) : null;
      if (loadedDoc) loadedDoc.requests ??= [];
      docRef.current = loadedDoc; revision.current = plan.data.revision; dirty.current = false;
      setDoc(loadedDoc); setLive(plan.data.live ?? {}); setMatches(plan.data.matches ?? {}); setSave('saved'); setSaveError(null); setLoadedAt(new Date());
      if (list) setProjects(list.data.projects);
    } catch (e) { setLoadError(errorText(e, 'Could not load the Plan manager.')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  /** Taskmandu statuses change under you (QA passes, reviews). Re-read only the live status data every minute and when the tab is shown again; never the document. */
  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== 'visible' || !docRef.current) return; void pmApi.planManager().then(({ data }) => { setLive(data.live ?? {}); setMatches(data.matches ?? {}); }).catch(() => {}); void pmApi.planExternal().then(({ data }) => setExt(data.cards)).catch(() => {}); };
    const h = window.setInterval(refresh, 60_000); document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(h); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    if (busy.current) return busy.current.then(() => (dirty.current ? flush() : undefined));
    if (!dirty.current || !docRef.current) return Promise.resolve();
    dirty.current = false; setSave('saving');
    const run = pmApi.savePlanManager(revision.current, docRef.current).then(({ data }) => {
      revision.current = data.revision; setLive(data.live ?? {}); setMatches(data.matches ?? {}); if (!dirty.current) setSave('saved');
    }).catch((e) => {
      dirty.current = true;
      if (e?.response?.status === 409) { setSave('conflict'); setSaveError(errorText(e, 'Changed somewhere else.')); } else { setSave('error'); setSaveError(errorText(e, 'Could not save.')); }
    }).finally(() => { busy.current = null; });
    busy.current = run;
    return run.then(() => (dirty.current && !['conflict', 'error'].includes(stateRef.current) ? flush() : undefined));
  }, []);
  // Goals & plans can add tasks to this workspace; reload so the next save is not rejected as out of date.
  useEffect(() => { const reload = () => { void flush().then(load); }; window.addEventListener('pm:plan-workspace-changed', reload); return () => window.removeEventListener('pm:plan-workspace-changed', reload); }, [load, flush]);
  const stateRef = useRef<SaveState>('saved');
  // Edits and deletes of tasks already in Taskmandu, queued while a week is approved and pushed ~5 s after the last change.
  const editQueue = useRef<Set<number>>(new Set());
  const deleteQueue = useRef<Map<string, { tmid: string; project_id: string | null }>>(new Map());
  const syncTimer = useRef<number>();
  const syncing = useRef(false);
  const syncNowRef = useRef<() => Promise<void>>(async () => {});
  const [sync, setSync] = useState<SyncState>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  stateRef.current = save;
  /** Taskmandu wins: pull its title, description, due date, priority, owner and subtasks into linked tasks. */
  useEffect(() => {
    const d = docRef.current; if (!d || stateRef.current === 'conflict') return;
    const next = clone(d); const adopted = adoptLive(next, live, mergePeople(next.staff ?? [], employees)); const archived = archiveFinished(next, live); if (!adopted && !archived) return;
    docRef.current = next; dirty.current = true; setDoc(next); setSave('saving');
    window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { void flush(); }, 700);
  }, [live, doc?.tasks.length, employees, flush]);

  /** Change a copy of the workspace. The mutator may add ids with `d.nid++`. */
  const update = useCallback((mutate: (d: Doc) => void) => {
    if (!docRef.current || stateRef.current === 'conflict') return;
    const before = docRef.current;
    const next = clone(before); mutate(next);
    const stamp = new Date().toISOString();
    const taskSnapshot = (task: Doc['tasks'][number] | undefined) => task ? JSON.stringify({
      title: task.title, description: task.desc, owner: task.who, due: task.due, priority: task.pri,
      subtasks: task.subs.map((sub) => ({ phase: sub.phase, title: sub.title, hours: sub.hrs })),
    }) : null;
    const projectSnapshot = (project: Doc['projects'][number] | undefined) => project ? JSON.stringify({
      name: project.name, type: project.kind ?? 'internal', client: project.client_name ?? '', taskmanduProject: project.taskmandu_project_id,
      wholeProjectEstimate: project.estimate_hours ?? null, budget: project.budget, revenue: project.rev,
      directExpenses: project.exp, service: project.svc, incomeMonth: project.month, deliveryDays: project.days,
      preparedFor: project.to, scope: project.sum, terms: project.terms,
    }) : null;
    // Any edit to a task already in Taskmandu is sent there, whichever week (or backlog) it is in.
    next.tasks.forEach((task) => {
      const old = before.tasks.find((item) => item.id === task.id);
      if (old && task.tmid && !['cancelled', 'archived'].includes(task.st) && taskSnapshot(old) !== taskSnapshot(task)) editQueue.current.add(task.id);
    });
    before.plans.filter((plan) => plan.status === 'approved').forEach((oldPlan) => {
      const plan = next.plans.find((item) => item.id === oldPlan.id);
      if (!plan || plan.status !== 'approved') return;
      const taskIds = new Set([...oldPlan.base, ...oldPlan.tids, ...plan.tids]);
      const projectIds = new Set<number>();
      taskIds.forEach((taskId) => {
        const oldTask = before.tasks.find((task) => task.id === taskId);
        const newTask = next.tasks.find((task) => task.id === taskId);
        if (oldTask) projectIds.add(oldTask.pid);
        if (newTask) projectIds.add(newTask.pid);
        const from = taskSnapshot(oldTask), to = taskSnapshot(newTask);
        if (from !== to && newTask?.tmid && !['cancelled', 'archived'].includes(newTask.st ?? 'todo')) editQueue.current.add(taskId);
        if (oldTask?.tmid && !newTask) {
          deleteQueue.current.set(String(oldTask.tmid), { tmid: String(oldTask.tmid), project_id: before.projects.find((x) => x.id === oldTask.pid)?.taskmandu_project_id ?? null });
          editQueue.current.delete(taskId);
        }
        if (from !== to) {
          plan.changes ??= [];
          plan.changes.push({ id: next.nid++, at: stamp, task_id: taskId, field: 'task_details', from, to, reason: 'Task details changed while this weekly plan was approved' });
        }
      });
      projectIds.forEach((projectId) => {
        const from = projectSnapshot(before.projects.find((project) => project.id === projectId));
        const to = projectSnapshot(next.projects.find((project) => project.id === projectId));
        if (from !== to) {
          plan.changes ??= [];
          plan.changes.push({ id: next.nid++, at: stamp, task_id: 0, project_id: projectId, field: 'project_details', from, to, reason: 'Project scope or financial details changed while this weekly plan was approved' });
        }
      });
    });
    docRef.current = next; dirty.current = true; setDoc(next); setSave('saving');
    window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { void flush(); }, 700);
    if (editQueue.current.size || deleteQueue.current.size) {
      setSync('pending');
      window.clearTimeout(syncTimer.current); syncTimer.current = window.setTimeout(() => { void syncNowRef.current(); }, 5000);
    }
  }, [flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); window.clearTimeout(timer.current); void flush(); };
  }, [flush]);

  /** Create (or update) the chosen tasks and subtasks in Taskmandu. */
  const send = useCallback(async (ids: number[], update_: boolean, onProgress?: (done: number, total: number) => void): Promise<SendResult[]> => {
    await flush();
    if (stateRef.current === 'conflict' || stateRef.current === 'error') throw new Error('Fix the save problem first.');
    const results: SendResult[] = [];
    // Small batches: each Taskmandu call is slow, so one big request used to run for minutes with no sign of progress.
    for (let at = 0; at < ids.length; at += 3) {
      onProgress?.(at, ids.length);
      const { data } = await pmApi.sendPlanManager(ids.slice(at, at + 3), update_);
      const incoming = data.doc ? normalizeDoc(data.doc) : docRef.current; let next = incoming;
      if (dirty.current && docRef.current && incoming) { // keep anything typed while the request was running; take only the Taskmandu link fields from the server
        next = JSON.parse(JSON.stringify(docRef.current)) as Doc; const byId = new Map(incoming.tasks.map((x) => [x.id, x]));
        next.tasks.forEach((x) => { const s = byId.get(x.id); if (s) { x.tmid = s.tmid; x.sent_at = s.sent_at; x.send_error = s.send_error; x.tm_subs = s.tm_subs; x.subs.forEach((u) => { const id = s.subs.find((y) => y.id === u.id)?.tmsid; if (id) u.tmsid = id; }); } });
      }
      docRef.current = next; revision.current = data.revision; setDoc(next ?? null); setLive(data.live ?? {}); setMatches(data.matches ?? {});
      results.push(...data.results);
    }
    onProgress?.(ids.length, ids.length);
    return results;
  }, [flush]);

  /** Push queued edits and deletes of approved-week tasks to Taskmandu. Failures stay queued and are retried by the next change or the Retry button. */
  const syncNow = useCallback(async () => {
    window.clearTimeout(syncTimer.current);
    if (syncing.current) { syncTimer.current = window.setTimeout(() => { void syncNowRef.current(); }, 2000); return; }
    if (!editQueue.current.size && !deleteQueue.current.size) return;
    syncing.current = true; setSync('syncing'); setSyncError(null);
    const problems: string[] = [];
    try {
      await flush();
      if (['conflict', 'error'].includes(stateRef.current)) throw new Error('Fix the save problem first.');
      if (deleteQueue.current.size) {
        const items = [...deleteQueue.current.values()];
        const { data } = await pmApi.deletePlanManagerTasks(items);
        data.results.forEach((r) => { if (r.ok) deleteQueue.current.delete(r.tmid); else problems.push(r.error ?? 'Could not delete a task in Taskmandu.'); });
        revision.current = data.revision; setLive(data.live ?? {}); setMatches(data.matches ?? {});
      }
      const ids = [...editQueue.current].filter((id) => docRef.current?.tasks.some((t) => t.id === id && t.tmid));
      editQueue.current.clear();
      if (ids.length) {
        const results = await send(ids, true);
        results.forEach((r) => { if (!r.ok) { editQueue.current.add(r.task_id); problems.push(r.error ?? 'Could not update a task in Taskmandu.'); } });
      }
    } catch (e: any) {
      problems.push(errorText(e, e?.message ?? 'Could not sync with Taskmandu.'));
    } finally { syncing.current = false; }
    if (problems.length) { setSync('error'); setSyncError(problems[0]); } else if (editQueue.current.size || deleteQueue.current.size) { setSync('pending'); } else { setSync('synced'); }
  }, [flush, send]);
  syncNowRef.current = syncNow;
  useEffect(() => () => window.clearTimeout(syncTimer.current), []);

  const people = useMemo(() => mergePeople(doc?.staff ?? [], employees), [doc?.staff, employees]);
  const ctx: Ctx | null = useMemo(() => (doc ? { doc, people, live, matches, ext, today: today(), cal } : null), [doc, people, live, matches, ext, cal]);

  return { ctx, update, send, reload: load, loading, loadError, save, saveError, loadedAt, employees, projects, retry: flush, sync, syncError, syncNow };
}
export type PlanApi = ReturnType<typeof usePlanManager>;
