import { useEffect, useMemo, useState } from 'react';
import { pmApi } from '../../lib/pmApi';
import { MAX_TICKETS, blankSubtask, blankTicket, findExisting, sameTitle, type EditableTicket } from '../../lib/briefHeuristics';
import { localISO } from '../../lib/meetingNotes';
import { TASK_PRIORITIES } from '../../types/pm';
import type { BriefContext, Employee, ExistingTitle, Project, PushResult, PushTicket } from '../../types/pm';
import { btnPrimary, btnSecondary } from './ui/kit';
import TaskForm from './TaskForm';
import { plainMediaUrls } from '../../lib/pasteMedia';
import { TASK_NOTE_TEMPLATE, parseTaskNote } from '../../lib/parseTaskNote';

/**
 * The one way to create Taskmandu tasks. The card is the Brief to tickets card; Brief, Projects, All tasks,
 * My Action List and Meeting minutes all use it, and all of them write through the same push endpoint.
 */
export const inputCls = 'rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';

export function errorText(e: unknown, fallback: string) {
  const d = (e as { response?: { data?: { error?: string; errors?: Record<string, string[]>; message?: string } } })?.response?.data;
  if (d?.error) return d.error;
  if (d?.errors) { const first = Object.values(d.errors)[0]; if (first?.[0]) return first[0]; }
  return d?.message || fallback;
}

/** Why this list cannot be pushed yet, or null. Same rules everywhere. */
export function pushProblem(list: EditableTicket[]): string | null {
  if (list.some((t) => !t.title.trim())) return 'Every task needs a title.';
  if (list.some((t) => !t.assigneeId)) return 'Every task needs an owner. Select an owner before creating.';
  const unconfirmed = list.filter((t) => t.projectNeedsConfirmation && !t.projectConfirmed);
  if (unconfirmed.length) return `Confirm or change the project for: ${unconfirmed.map((t) => t.projectName).join(', ')}.`;
  return null;
}

export function toPushPayload(list: EditableTicket[]): PushTicket[] {
  return list.map((t) => ({
    title: t.title.trim(), description: plainMediaUrls(t.description.trim()), level: t.level,
    estimate_hours: t.estimate_hours === '' ? null : Number(t.estimate_hours), priority: t.priority,
    assignee_employee_id: t.assigneeId, due_date: t.dueDate || null,
    project_id: t.projectId || null, project_name: t.projectName || null, project_confirmed: t.projectConfirmed,
    subtasks: t.subtasks.filter((s) => s.title.trim()).map((s) => ({ title: s.title.trim(), description: s.description?.trim() || '', assignee_employee_id: s.assigneeId || t.assigneeId, due_date: s.dueDate || null })),
  }));
}

/** Employees, existing task titles (for the duplicate warning) and projects. */
export function useTaskContext() {
  const [ctx, setCtx] = useState<BriefContext | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [projectsReady, setProjectsReady] = useState(false);
  useEffect(() => {
    let live = true;
    pmApi.briefContext().then(({ data }) => live && setCtx(data)).catch((e) => live && setError(errorText(e, "Couldn't load staff from Taskmandu.")));
    pmApi.projects().then(({ data }) => live && setProjects(data.projects)).catch(() => undefined).finally(() => live && setProjectsReady(true));
    return () => { live = false; };
  }, []);
  return { employees: (ctx?.employees ?? []) as Employee[], titles: (ctx?.titles ?? []) as ExistingTitle[], projects, error, ready: projectsReady && (ctx !== null || error !== null) };
}

type CardProps = {
  t: EditableTicket; index: number; employees: Employee[]; projects: Project[];
  lockProject?: boolean; allowNewProject?: boolean; duplicate?: string; busy?: boolean;
  onChange: (patch: Partial<EditableTicket>) => void;
  onSubtask: (si: number, patch: Partial<EditableTicket['subtasks'][number]>) => void;
  onAddSubtask: () => void; onRemoveSubtask: (si: number) => void;
  onRemove?: () => void; onRetry?: () => void;
};

export function TicketCard({ t, index, employees, projects, lockProject, allowNewProject, duplicate, busy, onChange, onSubtask, onAddSubtask, onRemoveSubtask, onRemove, onRetry }: CardProps) {
  const today = localISO(new Date());
  const newProject = allowNewProject && !t.projectId && t.projectNeedsConfirmation;
  return (
    <TaskForm
      index={index} title={t.title} onTitle={(v) => onChange({ title: v })} description={t.description} onDescription={(v) => onChange({ description: v })} onRemove={onRemove}
      owner={<select aria-label="Owner" className={inputCls} value={t.assigneeId} onChange={(e) => onChange({ assigneeId: e.target.value })}><option value="">Owner…</option>{employees.map((e) => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}</select>}
      project={<select aria-label="Project" className={inputCls} value={newProject ? '__new__' : t.projectId} disabled={lockProject} onChange={(e) => {
        if (e.target.value === '__new__') onChange({ projectId: '', projectName: '', projectNeedsConfirmation: true, projectConfirmed: false });
        else { const p = projects.find((x) => x._id === e.target.value); onChange({ projectId: e.target.value, projectName: p?.name ?? '', projectConfirmed: Boolean(p), projectNeedsConfirmation: false }); }
      }}>
        <option value="">Standalone</option>{projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        {allowNewProject && <option value="__new__">New project…</option>}
      </select>}
      priority={<select aria-label="Priority" className={inputCls} value={t.priority} onChange={(e) => onChange({ priority: e.target.value as EditableTicket['priority'] })}>{TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</select>}
      due={<input aria-label="Due date" className={inputCls} type="date" min={today} value={t.dueDate} onChange={(e) => onChange({ dueDate: e.target.value })} />}
      belowGrid={newProject ? <input className={`${inputCls} mt-2 w-full`} placeholder="Name of the new Taskmandu project" value={t.projectName} onChange={(e) => onChange({ projectName: e.target.value, projectConfirmed: e.target.value.trim() !== '' })} /> : undefined}
      notices={<>
        {t.projectNeedsConfirmation && !t.projectConfirmed && !newProject && <p className="mt-2 text-xs text-amber-700">New project “{t.projectName}” requires confirmation before push.</p>}
        {duplicate && <p className="mt-2 text-xs text-amber-700">⚠ {duplicate}</p>}
      </>}
      subtaskCols="md:grid-cols-[1fr_180px_140px]"
      onAddSubtask={onAddSubtask}
      subtasks={t.subtasks.map((s, si) => ({ key: s.uid, title: s.title, meta: [employees.find((e) => e.employeeId === (s.assigneeId || t.assigneeId))?.name ?? 'No owner', s.dueDate].filter(Boolean).join(' · '), onDelete: () => onRemoveSubtask(si), cells: [
        <input className={inputCls} value={s.title} onChange={(e) => onSubtask(si, { title: e.target.value })} placeholder="Action Item" />,
        <select className={inputCls} value={s.assigneeId || t.assigneeId} onChange={(e) => onSubtask(si, { assigneeId: e.target.value })}><option value="">Owner…</option>{employees.map((e) => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}</select>,
        <input className={inputCls} type="date" min={today} value={s.dueDate} onChange={(e) => onSubtask(si, { dueDate: e.target.value })} />,
      ] }))}
      footer={t.state === 'failed' ? <div className="mt-2 flex justify-between text-xs text-red-600"><span>{t.error}</span>{onRetry && <button type="button" onClick={onRetry} disabled={busy}>Retry</button>}</div> : undefined}
    />
  );
}

/** Editing helpers shared by every screen that holds a list of EditableTickets. */
export function useTicketEditing(initial: () => EditableTicket[]) {
  const [tickets, setTickets] = useState<EditableTicket[]>(initial);
  const update = (uid: string, patch: Partial<EditableTicket>) => setTickets((p) => p.map((t) => (t.uid === uid ? { ...t, ...patch, state: t.state === 'failed' ? 'draft' : t.state } : t)));
  const updateSubtask = (uid: string, i: number, patch: Partial<EditableTicket['subtasks'][number]>) => setTickets((p) => p.map((t) => (t.uid === uid ? { ...t, subtasks: t.subtasks.map((s, k) => (k === i ? { ...s, ...patch } : s)) } : t)));
  const addSubtask = (uid: string) => setTickets((p) => p.map((t) => (t.uid === uid ? { ...t, subtasks: [...t.subtasks, blankSubtask({ assigneeId: t.assigneeId })] } : t)));
  const removeSubtask = (uid: string, i: number) => setTickets((p) => p.map((t) => (t.uid === uid ? { ...t, subtasks: t.subtasks.filter((_, k) => k !== i) } : t)));
  const remove = (uid: string) => setTickets((p) => p.filter((t) => t.uid !== uid));
  const add = () => setTickets((p) => (p.length >= MAX_TICKETS ? p : [...p, blankTicket()]));
  return { tickets, setTickets, update, updateSubtask, addSubtask, removeSubtask, remove, add };
}

export function duplicateWarnings(tickets: EditableTicket[], titles: ExistingTitle[]): Record<string, string> {
  const out: Record<string, string> = {};
  tickets.forEach((t, i) => {
    if (t.state === 'pushed' || !t.title.trim()) return;
    const existing = findExisting(t.title, titles);
    if (existing) out[t.uid] = `Similar task already exists${existing.project_name ? ` in ${existing.project_name}` : ''}: “${existing.title}”`;
    const prior = tickets.findIndex((x, j) => j < i && x.state !== 'pushed' && sameTitle(x.title, t.title));
    if (prior >= 0) out[t.uid] = `Same as ticket #${prior + 1} in this batch`;
  });
  return out;
}

/** "Paste note": paste tasks written in the template format (for example by an AI chatbot) and the form fills itself. */
export function PasteNote({ employees, projects, fallbackDue, onFill, hint }: { employees: Employee[]; projects: Project[]; fallbackDue: string; onFill: (tickets: EditableTicket[]) => void; hint?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(TASK_NOTE_TEMPLATE);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const untouched = text.trim() === TASK_NOTE_TEMPLATE.trim();
  const fill = () => {
    const r = parseTaskNote(text, employees, projects, fallbackDue);
    setWarnings(r.warnings);
    if (!r.tickets.length) return;
    onFill(r.tickets);
    if (!r.warnings.length) setOpen(false);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(TASK_NOTE_TEMPLATE); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* select and copy by hand */ } };
  return (
    <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
      <button type="button" className="text-sm font-semibold text-indigo-700" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} Paste note to fill the form</button>
      {open && <div className="mt-2 space-y-2">
        <p className="text-xs text-slate-600">Copy the template, give it to an AI chatbot with your idea or notes, then paste its answer here. Each “TASK” block becomes a task in this form. {hint ?? 'Nothing is created until you press Create.'}</p>
        <textarea aria-label="Paste note" className={`${inputCls} min-h-56 w-full font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => { if (untouched) e.currentTarget.select(); }} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={!text.trim() || untouched} title={untouched ? 'Replace the template with your note first' : undefined} onClick={fill}>Fill the form</button>
          <button type="button" className={btnSecondary} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy template'}</button>
          <button type="button" className={btnSecondary} onClick={() => { setText(''); setWarnings([]); }}>Clear</button>
        </div>
        {warnings.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      </div>}
    </div>
  );
}

export type CreatedInfo = { results: PushResult[]; tickets: EditableTicket[]; projectIds: string[] };

/**
 * Popup used by every "Create task" button. Opens with the details the button already knows (title, description,
 * project, owner, due date), shows the Brief card, and creates through the same push endpoint as Brief to tickets.
 * Nothing is written to Taskmandu until you press Create.
 */
export function TaskComposerModal({ initial, lockedProject, intakeId, heading = 'New task', maxTasks = 30, onClose, onCreated }: {
  initial?: Partial<EditableTicket>[]; lockedProject?: { id: string; name: string }; intakeId?: number; heading?: string; maxTasks?: number;
  onClose: () => void; onCreated?: (info: CreatedInfo) => void;
}) {
  const { employees, titles, projects, error: ctxError } = useTaskContext();
  const lock = lockedProject ? { projectId: lockedProject.id, projectName: lockedProject.name, projectConfirmed: true, projectNeedsConfirmation: false } : {};
  const ed = useTicketEditing(() => (initial?.length ? initial : [{}]).map((p) => blankTicket({ dueDate: localISO(new Date(Date.now() + 86400000)), ...p, ...lock })));
  const { tickets } = ed;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const duplicates = useMemo(() => duplicateWarnings(tickets, titles), [tickets, titles]);
  const pending = tickets.filter((t) => t.state !== 'pushed');

  async function create(list: EditableTicket[]) {
    setError(null); setSummary(null);
    const problem = pushProblem(list);
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      // A project typed as "New project…" is created first (once per name), then the tasks go into it.
      const made = new Map<string, string>();
      const ready: EditableTicket[] = [];
      for (const t of list) {
        if (!t.projectId && t.projectNeedsConfirmation && t.projectConfirmed && t.projectName.trim()) {
          const key = t.projectName.trim().toLowerCase();
          let id = made.get(key) ?? projects.find((p) => p.name.trim().toLowerCase() === key)?._id;
          if (!id) { const r = await pmApi.createProject({ name: t.projectName.trim(), status: 'Active', color: 'bg-teal-500' }); id = r.data.project._id; }
          made.set(key, id);
          ready.push({ ...t, projectId: id, projectNeedsConfirmation: false });
        } else ready.push(t);
      }
      const { data } = await pmApi.pushTickets(toPushPayload(ready), undefined, intakeId);
      const byUid = new Map(data.results.map((r) => [list[r.index].uid, r]));
      ed.setTickets((prev) => prev.map((t) => { const r = byUid.get(t.uid); if (!r) return t; return r.ok ? { ...t, state: 'pushed', error: undefined } : { ...t, state: 'failed', error: r.error ?? 'Failed' }; }));
      const sub = data.results.reduce((n, r) => n + (r.subtasks_created ?? 0), 0);
      setSummary(`${data.created} task${data.created === 1 ? '' : 's'} created in Taskmandu${sub ? ` with ${sub} subtask${sub === 1 ? '' : 's'}` : ''}${data.failed ? `; ${data.failed} failed.` : '.'}`);
      onCreated?.({ results: data.results, tickets: ready, projectIds: [...new Set(ready.map((t) => t.projectId).filter(Boolean))] });
      if (!data.failed) window.setTimeout(onClose, 900);
    } catch (e) { setError(errorText(e, "Couldn't create in Taskmandu. Check Taskmandu before retrying.")); } finally { setBusy(false); }
  }

  return (
    <div className="pm-veil pm-drawer fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={heading} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="pm-glass flex w-full flex-col overflow-hidden shadow-2xl [--pm-w:56rem]">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
          <div><p className="text-xs text-slate-500">Taskmandu{lockedProject ? ` · ${lockedProject.name}` : ''}</p><h2 className="text-sm font-semibold text-slate-900">{heading}</h2></div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {ctxError && <p className="text-sm text-amber-700">{ctxError}</p>}
          <PasteNote employees={employees} projects={projects} fallbackDue={localISO(new Date(Date.now() + 86400000))}
            onFill={(list) => ed.setTickets((prev) => { const keep = prev.filter((t) => t.state === 'pushed' || t.title.trim() || t.description.trim()); return [...keep, ...list.map((t) => blankTicket({ ...t, ...lock }))].slice(0, maxTasks); })} />
          {tickets.map((t, i) => (
            <TicketCard key={t.uid} t={t} index={i} employees={employees} projects={projects} lockProject={Boolean(lockedProject)} allowNewProject={!lockedProject} duplicate={duplicates[t.uid]} busy={busy}
              onChange={(p) => ed.update(t.uid, p)} onSubtask={(si, p) => ed.updateSubtask(t.uid, si, p)} onAddSubtask={() => ed.addSubtask(t.uid)} onRemoveSubtask={(si) => ed.removeSubtask(t.uid, si)}
              onRemove={tickets.length > 1 ? () => ed.remove(t.uid) : undefined} onRetry={() => void create([t])} />
          ))}
          {tickets.length < maxTasks && <button type="button" className="text-sm font-medium text-indigo-700" onClick={() => ed.setTickets((p) => [...p, blankTicket({ dueDate: p[p.length - 1]?.dueDate ?? '', ...lock })])}>+ Add another task</button>}
        </div>
        <div className="shrink-0 border-t border-slate-200 px-4 py-3">
          {error && <p className="mb-2 text-sm text-red-600">{error}</p>}{summary && <p className="mb-2 text-sm text-green-700">{summary}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btnPrimary} disabled={busy || pending.length === 0} onClick={() => void create(pending)}>{busy ? 'Creating…' : `Create ${pending.length} in Taskmandu`}</button>
            <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>Close</button>
            <span className="text-xs text-slate-500">Nothing is sent to Taskmandu until you press Create.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
