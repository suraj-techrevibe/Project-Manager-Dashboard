import { useEffect, useRef, useState } from 'react';
import Linkify from './Linkify';
import { pmApi } from '../../lib/pmApi';
import type { Project, ProjectStatus, TaskFocus } from '../../types/pm';
import TasksPage from './TasksPage';
import type { AllTask } from './AllTasksPanel';
import { setUrlParams, useUrlParam } from '../../lib/urlState';
import { PROJECT_STATUSES } from '../../types/pm';
import { EmptyState, Pill, SortSelect, StatTile, btnChip, btnPrimary, btnSecondary, compareDates, type SortOption } from './ui/kit';
import ProjectWorkspace, { ColorPicker } from './Projects/ProjectWorkspace';
import {
  Badge,
  ErrorNote,
  Field,
  Modal,
  ProgressBar,
  err,
  ghostBtn,
  isOverdue,
  inputCls,
  primaryBtn,
  projectProgress,
  projectStatusColors,
  today,
  useEmployees,
} from './Projects/ui';

/**
 * Project tab — a live mirror of Taskmandu's Projects area: project list,
 * and per project the Details / Tasks (board + list + task detail with
 * sub-tasks and comments) / Documents / Secrets / Members views.
 * Everything is fetched from and written to Taskmandu via /pm/projects/*.
 */
type ProjectSort = 'attention' | 'end-asc' | 'end-desc' | 'start-desc' | 'start-asc' | 'created-desc' | 'created-asc' | 'updated-desc';
const PROJECT_SORTS: SortOption<ProjectSort>[] = [
  { value: 'attention', label: 'Sort: needs attention first' },
  { value: 'end-asc', label: 'End date: soonest first' },
  { value: 'end-desc', label: 'End date: latest first' },
  { value: 'start-desc', label: 'Start date: newest first' },
  { value: 'start-asc', label: 'Start date: oldest first' },
  { value: 'created-desc', label: 'Created: newest first' },
  { value: 'created-asc', label: 'Created: oldest first' },
  { value: 'updated-desc', label: 'Recently updated' },
];

export default function ProjectsPanel({
  seedProjects = [],
  onProjectsChange,
  tasks = null,
  tasksLoading = false,
  tasksError = null,
  onRetryTasks,
  onOpenTask,
}: {
  /** Projects the app already loaded (e.g. for All tasks). Shown immediately so opening a task never waits on a re-fetch. */
  seedProjects?: Project[];
  /** Called when this tab changes its project list, so other tabs don't go stale. */
  onProjectsChange?: (projects: Project[]) => void;
  tasks?: AllTask[] | null;
  tasksLoading?: boolean;
  tasksError?: string | null;
  onRetryTasks?: () => void;
  onOpenTask?: (focus: TaskFocus) => void;
}) {
  const [projects, setProjects] = useState<Project[]>(seedProjects);
  const [loading, setLoading] = useState(seedProjects.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<'projects' | 'tasks'>('projects');
  const quickTaskParam = useUrlParam('tq');
  const legacyTasksPath = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/pm/tasks';
  useEffect(() => { if (quickTaskParam || legacyTasksPath) setWorkspaceView('tasks'); }, [quickTaskParam, legacyTasksPath]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'All'>('All');
  const [sort, setSort] = useState<ProjectSort>('attention');
  // Quick filter driven by the overview tiles.
  const [risk, setRisk] = useState<'all' | 'overdue' | 'blocked'>('all');
  const [health, setHealth] = useState<Record<string, any>>({});

  // Which project is open lives in the URL (?project=<id>), not in React state.
  const openId = useUrlParam('project');
  const openProject = (id: string) => setUrlParams({ project: id, ptab: null, task: null, sub: null });
  const closeProject = () => setUrlParams({ project: null, ptab: null, task: null, sub: null });

  async function load() {
    // With projects already on screen, refresh quietly instead of swapping the view for a spinner.
    if (projects.length === 0) setLoading(true);
    setError(null);
    try {
      const { data } = await pmApi.projects();
      // A refresh that comes back empty must not wipe projects we already hold.
      setProjects((prev) => (data.projects.length === 0 && prev.length > 0 ? prev : data.projects));
      // Health badges are optional — if that endpoint fails the projects still load.
      try {
        const h = await pmApi.projectHealth();
        setHealth(Object.fromEntries(h.data.health.map((x: any) => [x.project_id, x])));
      } catch {
        setHealth({});
      }
    } catch (e) {
      setError(err(e, "Couldn't load projects from Taskmandu."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  // Keep the rest of the app (All tasks, Today) in step with edits made here.
  const firstProjects = useRef(true);
  useEffect(() => {
    if (firstProjects.current) {
      firstProjects.current = false;
      return;
    }
    onProjectsChange?.(projects);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  // A URL pointing at a project the list doesn't have. First try fetching that one project directly
  // (the list can fail or be slow while a single project still loads); only then say it wasn't found.
  const lookedUp = useRef<string | null>(null);
  useEffect(() => {
    if (!openId || loading) return;
    if (projects.some((p) => p._id === openId)) return;
    if (lookedUp.current === openId) return;
    lookedUp.current = openId;
    pmApi
      .project(openId)
      .then(({ data }) => {
        setProjects((ps) => (ps.some((p) => p._id === data.project._id) ? ps : [...ps, data.project]));
        setError(null);
      })
      .catch(() => {
        setError("That project wasn't found in Taskmandu — it may have been renamed or deleted.");
        setUrlParams({ project: null, ptab: null, task: null, sub: null }, { replace: true });
      });
  }, [openId, loading, projects]);

  const open = projects.find((p) => p._id === openId) ?? null;
  const workspaceNav = <div role="tablist" aria-label="Projects workspace" className="flex gap-1 border-b border-slate-200"><button type="button" role="tab" aria-selected={workspaceView === 'projects'} onClick={() => setWorkspaceView('projects')} className={'border-b-2 px-4 py-2.5 text-sm font-medium ' + (workspaceView === 'projects' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500')}>Projects</button><button type="button" role="tab" aria-selected={workspaceView === 'tasks'} onClick={() => setWorkspaceView('tasks')} className={'border-b-2 px-4 py-2.5 text-sm font-medium ' + (workspaceView === 'tasks' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500')}>All tasks</button></div>;

  if (workspaceView === 'tasks') return <div className="flex flex-col gap-4">{workspaceNav}<TasksPage tasks={tasks} loading={tasksLoading} error={tasksError} onRetry={onRetryTasks ?? (() => undefined)} projects={projects} projectsLoading={loading} onOpenTask={onOpenTask ?? (() => undefined)} onProjectChanged={(updated) => setProjects((ps) => ps.some((p) => p._id === updated._id) ? ps.map((p) => p._id === updated._id ? updated : p) : [updated, ...ps])} /></div>;

  if (openId && loading) return <div className="flex flex-col gap-4">{workspaceNav}<p className="text-sm text-slate-500">Loading project…</p></div>;

  if (open) {
    return (
      <div className="flex flex-col gap-4">{workspaceNav}<ProjectWorkspace
        key={open._id}
        project={open}
        onBack={closeProject}
        onChanged={(updated) => setProjects((ps) => ps.map((p) => (p._id === updated._id ? updated : p)))}
        onDeleted={() => {
          setProjects((ps) => ps.filter((p) => p._id !== open._id));
          closeProject();
        }}
      /></div>
    );
  }

  // Search + status + risk filters are client-side (like Taskmandu's list page) — we already hold every project.
  const q = search.trim().toLowerCase();
  const stats = (p: Project) => ({
    overdue: p.tasks.filter(isOverdue).length,
    blocked: p.tasks.filter((t) => t.status === 'Blocked').length,
  });
  const filtered = projects.filter((p) => {
    const matchesSearch = !q || p.name.toLowerCase().includes(q) || p.manager.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
    const st = stats(p);
    const matchesRisk = risk === 'all' || (risk === 'overdue' ? st.overdue > 0 : st.blocked > 0);
    return matchesSearch && matchesRisk && (statusFilter === 'All' || p.status === statusFilter);
  });
  // In the default portfolio view, surface projects needing attention before healthy projects.
  const sortedFiltered = [...filtered].sort((a, b) => {
    if (sort !== 'attention') {
      const [key, dir] = sort.split('-') as ['end' | 'start' | 'created' | 'updated', 'asc' | 'desc'];
      const get = (p: Project) => ({ end: p.endDate, start: p.startDate, created: p.createdAt, updated: p.updatedAt }[key]);
      return compareDates(get(a), get(b), dir) || a.name.localeCompare(b.name);
    }
    const sa = stats(a), sb = stats(b);
    const scoreA = sa.overdue * 3 + sa.blocked * 2;
    const scoreB = sb.overdue * 3 + sb.blocked * 2;
    return scoreB - scoreA || a.name.localeCompare(b.name);
  });

  const totalTasks = projects.reduce((n, p) => n + p.tasks.length, 0);
  const doneTasks = projects.reduce((n, p) => n + p.tasks.filter((t) => t.status === 'Completed').length, 0);
  const overdueTasks = projects.reduce((n, p) => n + stats(p).overdue, 0);
  const blockedTasks = projects.reduce((n, p) => n + stats(p).blocked, 0);
  const atRisk = projects.filter((p) => stats(p).overdue > 0 || stats(p).blocked > 0).length;
  const donePct = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const filtersOn = Boolean(search || statusFilter !== 'All' || risk !== 'all');
  const goList = () => document.getElementById('projects-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const clearFilters = () => { setSearch(''); setStatusFilter('All'); setRisk('all'); };
  const tile = (label: string, value: string | number, hint: string, tone: 'neutral' | 'danger' | 'warn' | 'ok' | 'info', active: boolean, onClick?: () => void) => (
    <StatTile label={label} value={value} hint={hint} tone={tone} active={active} onClick={onClick ? () => { onClick(); goList(); } : undefined} />
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200">
        {workspaceNav}
        <div className="mb-1.5 flex items-center gap-2">
          <button onClick={load} disabled={loading} className={btnSecondary}>{loading ? 'Loading…' : 'Refresh'}</button>
          <button onClick={() => setShowNew(true)} className={btnPrimary}>+ New project</button>
        </div>
      </div>

      <ErrorNote message={error} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tile('Projects', projects.length, atRisk ? `${atRisk} need attention` : 'All on track', 'neutral', !filtersOn, clearFilters)}
        {tile('Overdue tasks', overdueTasks, overdueTasks ? 'Show projects with late tasks' : 'Nothing late', overdueTasks ? 'danger' : 'neutral', risk === 'overdue', () => setRisk((r) => (r === 'overdue' ? 'all' : 'overdue')))}
        {tile('Blocked tasks', blockedTasks, blockedTasks ? 'Show projects with blockers' : 'Nothing blocked', blockedTasks ? 'warn' : 'neutral', risk === 'blocked', () => setRisk((r) => (r === 'blocked' ? 'all' : 'blocked')))}
        {tile('Tasks done', `${donePct}%`, `${doneTasks} of ${totalTasks} tasks`, 'ok', false)}
      </div>

      <section id="projects-list" className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search projects or managers…" aria-label="Search projects"
            className="min-w-[10rem] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
          <div className="flex flex-wrap gap-1.5">
            {(['All', ...PROJECT_STATUSES] as const).map((st) => <button key={st} onClick={() => setStatusFilter(st)} className={btnChip(statusFilter === st)}>{st}</button>)}
          </div>
          <SortSelect value={sort} onChange={setSort} options={PROJECT_SORTS} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        </div>
        <div className="flex items-center justify-between px-4 py-2 text-xs text-slate-500">
          <span>{filtersOn ? `Showing ${filtered.length} of ${projects.length} projects` : `${projects.length} project${projects.length === 1 ? '' : 's'}`}</span>
          {filtersOn && <button onClick={clearFilters} className="font-medium text-indigo-600 hover:text-indigo-800">Clear filters</button>}
        </div>

        {loading && <p className="px-4 pb-4 text-sm text-slate-500">Loading projects…</p>}
        {!loading && !error && projects.length === 0 && <div className="p-4"><EmptyState title="No projects found in Taskmandu" /></div>}
        {!loading && projects.length > 0 && filtered.length === 0 && <div className="p-4"><EmptyState title="No projects match those filters" /></div>}

        {sortedFiltered.length > 0 && (
          <>
            <div className="hidden grid-cols-[minmax(12rem,2.2fr)_6rem_minmax(8rem,1.4fr)_minmax(7rem,1fr)_8rem] gap-3 border-y border-slate-100 bg-slate-50/60 px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-slate-400 md:grid">
              <span>Project</span><span>Status</span><span>Progress</span><span>Needs attention</span><span className="text-right">Manager</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {sortedFiltered.map((p) => {
                const progress = projectProgress(p);
                const st = stats(p);
                return (
                  <li key={p._id}>
                    <button onClick={() => openProject(p._id)} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-3 text-left hover:bg-slate-50 md:grid-cols-[minmax(12rem,2.2fr)_6rem_minmax(8rem,1.4fr)_minmax(7rem,1fr)_8rem]">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${p.color || 'bg-slate-300'}`} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-900">{p.name}</span>
                          {p.description && <span className="block truncate text-xs text-slate-500"><Linkify>{p.description}</Linkify></span>}
                        </span>
                      </span>
                      <span className="justify-self-end md:justify-self-start"><Badge className={projectStatusColors[p.status]}>{p.status}</Badge></span>
                      <span className="col-span-2 md:col-span-1">
                        <span className="mb-1 block text-[11px] text-slate-500">{progress.done} of {progress.total} tasks done ({progress.pct}%)</span>
                        <ProgressBar pct={progress.pct} />
                      </span>
                      <span className="col-span-2 flex flex-wrap items-center gap-1.5 md:col-span-1">
                        {st.overdue > 0 && <Pill tone="danger">{st.overdue} overdue</Pill>}
                        {st.blocked > 0 && <Pill tone="warn">{st.blocked} blocked</Pill>}
                        {st.overdue === 0 && st.blocked === 0 && <span className="text-xs text-slate-400">{progress.total > 0 ? 'On track' : 'No tasks yet'}</span>}
                      </span>
                      <span className="col-span-2 truncate text-xs text-slate-500 md:col-span-1 md:text-right">{p.manager || 'No manager'} · {p.members.length} member{p.members.length === 1 ? '' : 's'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {showNew && (
        <NewProjectModal
          onClose={() => setShowNew(false)}
          onCreated={(p) => {
            setProjects((ps) => [p, ...ps]);
            setShowNew(false);
            openProject(p._id);
          }}
        />
      )}
    </div>
  );
}

function NewProjectModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Project) => void }) {
  const { employees } = useEmployees();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('Active');
  const [manager, setManager] = useState('');
  const [startDate, setStartDate] = useState(today());
  const [endDate, setEndDate] = useState(today(90));
  const [color, setColor] = useState('bg-teal-500');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const { data } = await pmApi.createProject({
        name: name.trim(),
        description: description.trim() || undefined,
        status,
        manager: manager.trim() || undefined,
        startDate: startDate || null,
        endDate: endDate || null,
        color,
      });
      onCreated(data.project);
    } catch (e) {
      setError(err(e, "Couldn't create the project."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="New project" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={inputCls} autoFocus />
        </Field>
        <Field label="Description">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={5000} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)} className={inputCls}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Manager">
            <input value={manager} onChange={(e) => setManager(e.target.value)} list="pm-new-managers" maxLength={100} className={inputCls} />
            <datalist id="pm-new-managers">
              {employees.map((e) => (
                <option key={e.employeeId} value={e.name} />
              ))}
            </datalist>
          </Field>
          <Field label="Start date">
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
          </Field>
          <Field label="End date">
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <Field label="Color">
          <ColorPicker value={color} onChange={setColor} />
        </Field>
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={ghostBtn}>Cancel</button>
          <button onClick={submit} disabled={saving || !name.trim()} className={primaryBtn}>{saving ? 'Creating…' : 'Create project'}</button>
        </div>
      </div>
    </Modal>
  );
}
