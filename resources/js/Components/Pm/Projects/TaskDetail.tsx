import Menu from '../Operations/Menu';
import { useEffect, useRef, useState } from 'react';
import Linkify from '../Linkify';
import { setUrlParams, useUrlParam } from '../../../lib/urlState';
import { pmApi } from '../../../lib/pmApi';
import { keepTasksIfEmpty } from '../../../lib/normalizeProject';
import type { Employee, NewSubTaskInput, NewTaskInput, Project, ProjectComment, ProjectTask, SubTask, TaskPriority, TaskStatus } from '../../../types/pm';
import { TASK_PRIORITIES, TASK_STATUSES } from '../../../types/pm';
import TaskForm, { type SubtaskRow } from '../TaskForm';
import { MediaPreview } from './MediaPreview';
import { mergeAttachments } from '../../../lib/pasteMedia';
import {
  Avatar,
  Badge,
  ConfirmModal,
  ErrorNote,
  Field,
  formatTimestamp,
  ghostBtn,
  inputCls,
  isOverdue,
  today,
  primaryBtn,
  priorityColors,
  taskProgress,
  taskStatusColors,
  useRunner,
} from './ui';

/** Everything the inline editor can change, held as a draft until Save. */
interface TaskDraft { title: string; description: string; status: TaskStatus; priority: TaskPriority; dueDate: string; hours: string; tags: string; assignees: string[] }
interface SubDraft { title: string; assignees: string[]; status: TaskStatus; remove: boolean }
interface NewSub { key: string; title: string; assignees: string[] }

const taskDraft = (t: ProjectTask): TaskDraft => ({ title: t.title, description: t.description, status: t.status, priority: t.priority, dueDate: t.dueDate, hours: String(t.estimatedHours ?? 0), tags: (t.tags ?? []).join(', '), assignees: t.assignedToId });
const subDraft = (s: SubTask): SubDraft => ({ title: s.title, assignees: s.assignedToId, status: s.status, remove: false });
const sameIds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');
const parseTags = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

export default function TaskDetail({
  project,
  task,
  employees,
  nameFor,
  onChanged,
  onBack,
  showBackButton = true,
}: {
  project: Project;
  task: ProjectTask;
  employees: Employee[];
  nameFor: (employeeId: string) => string;
  onChanged: (p: Project) => void;
  onBack: () => void;
  showBackButton?: boolean;
}) {
  const { busy, error, run } = useRunner(onChanged);
  // The 15s poll lives across renders; read the freshest project through a ref.
  const projectRef = useRef(project);
  projectRef.current = project;
  const [commentText, setCommentText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The form is always open. Nothing is sent until Save; `touched` guards the draft from the 15s refresh.
  const [touched, setTouched] = useState(false);
  const [d, setD] = useState<TaskDraft>(() => taskDraft(task));
  const [subD, setSubD] = useState<Record<string, SubDraft>>(() => Object.fromEntries(task.subTasks.map((x) => [x._id, subDraft(x)])));
  const [newSubs, setNewSubs] = useState<NewSub[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let inFlight = false;

    const refreshFromTaskmandu = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const { data } = await pmApi.project(project._id);
        // An empty task list from a read-only poll is a bad response, not a real deletion.
        if (active) onChanged(keepTasksIfEmpty(projectRef.current, data.project).project);
      } catch {
        // A temporary network/API failure should not blank the current task.
      } finally {
        inFlight = false;
      }
    };

    void refreshFromTaskmandu();
    // Taskmandu is authoritative: pick up completions made outside PM while
    // this detail is open, without requiring a manual refresh or checkbox click.
    const interval = window.setInterval(refreshFromTaskmandu, 15000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [project._id, task._id]);

  const index = project.tasks.findIndex((t) => t._id === task._id);
  const taskKey = `${project.name.slice(0, 4).toUpperCase()}-${index + 1}`;
  const sub = taskProgress(task);
  // Taskmandu refuses any status change while a review is pending; only the review decision moves it.
  const statusLocked = task.reviewStatus === 'PENDING' || task.status === 'In Review';

  const update = (patch: Parameters<typeof pmApi.updateProjectTask>[2], key = 'task') =>
    run(key, () => pmApi.updateProjectTask(project._id, task._id, patch), "Couldn't update that task.");

  async function addComment() {
    const text = commentText.trim();
    if (!text) return;
    const ok = await run('comment', () => pmApi.addTaskComment(project._id, task._id, text), "Couldn't add that comment.");
    if (ok) setCommentText('');
  }

  function resetDraft() {
    setD(taskDraft(task));
    setSubD(Object.fromEntries(task.subTasks.map((x) => [x._id, subDraft(x)])));
    setNewSubs([]);
    setTouched(false);
  }

  function cancelEdit() {
    setFormError(null);
    resetDraft();
  }

  // Follow Taskmandu while the person has not started typing; never overwrite their draft.
  const baseKey = JSON.stringify([taskDraft(task), task.subTasks.map(subDraft)]);
  useEffect(() => { if (!touched) resetDraft(); }, [task._id, baseKey]);

  /** Save the task, then each changed sub-task, removed sub-task and new sub-task. Only what changed is sent. */
  async function saveAll() {
    const title = d.title.trim();
    if (!title) { setFormError('Give the task a title.'); return; }
    if (!d.dueDate) { setFormError('Pick a due date.'); return; }
    const rows = task.subTasks.map((x) => ({ s: x, x: subD[x._id] ?? subDraft(x) }));
    if (rows.some(({ x }) => !x.remove && !x.title.trim())) { setFormError('Every sub-task needs a title (or remove it).'); return; }
    setFormError(null);

    const patch: Partial<NewTaskInput> = {};
    const hrs = Math.max(0, Number(d.hours) || 0);
    if (title !== task.title) patch.title = title;
    if (d.description !== task.description) {
      patch.description = d.description;
      const att = mergeAttachments(task.attachments, d.description);
      if (att) patch.attachments = att;
    }
    if (!statusLocked && d.status !== task.status) patch.status = d.status;
    if (d.priority !== task.priority) patch.priority = d.priority;
    if (d.dueDate !== task.dueDate) patch.dueDate = d.dueDate;
    if (hrs !== (task.estimatedHours ?? 0)) patch.estimatedHours = hrs;
    if (parseTags(d.tags).join(', ') !== (task.tags ?? []).join(', ')) patch.tags = parseTags(d.tags);
    if (!sameIds(d.assignees, task.assignedToId)) patch.assignedToId = d.assignees;
    if (Object.keys(patch).length && !(await update(patch, 'save'))) return;

    for (const { s: sub, x } of rows) {
      if (x.remove) {
        if (!(await run(sub._id, () => pmApi.deleteSubTask(project._id, task._id, sub._id), "Couldn't remove a sub-task."))) return;
        continue;
      }
      const sp: Partial<NewSubTaskInput> = {};
      if (x.title.trim() !== sub.title) sp.title = x.title.trim();
      if (x.status !== sub.status) {
        sp.status = x.status;
        sp.completedAt = x.status === 'Completed' ? new Date().toISOString() : null;
      }
      if (!sameIds(x.assignees, sub.assignedToId)) sp.assignedToId = x.assignees;
      if (Object.keys(sp).length && !(await run(sub._id, () => pmApi.updateSubTask(project._id, task._id, sub._id, sp), "Couldn't update a sub-task."))) return;
    }

    for (const n of newSubs.filter((v) => v.title.trim())) {
      if (!(await run('new', () => pmApi.addSubTask(project._id, task._id, { title: n.title.trim(), assignedToId: n.assignees }), "Couldn't add a sub-task."))) return;
      setNewSubs((list) => list.filter((v) => v.key !== n.key)); // already saved: a retry must not add it twice
    }
    setNewSubs([]);
    setTouched(false);
  }

  async function removeTask() {
    const ok = await run('delete', () => pmApi.deleteProjectTask(project._id, task._id), "Couldn't delete that task.");
    if (ok) onBack();
  }

  const touch = <T,>(fn: (v: T) => void) => (v: T) => { setTouched(true); fn(v); };
  // Taskmandu may store an assignee as the employeeId OR the Mongo _id. Match either form so the select
  // shows the person's name, never the raw id; an id nobody matches shows as "Unknown user".
  const matchEmployee = (id?: string) => (id ? employees.find((x) => x.employeeId === id || (!!x.id && x.id === id)) : undefined);
  const ownerSel = (ids: string[], on: (ids: string[]) => void, label: string) => {
    const current = ids[0] ?? '';
    const hit = matchEmployee(current);
    return (
      <select aria-label={label} className={inputCls} value={hit ? hit.employeeId : current} onChange={(e) => on(e.target.value ? [e.target.value] : [])}>
        <option value="">{label}…</option>
        {current && !hit && <option value={current}>{employees.length ? `Unknown user (${current.slice(0, 6)}…)` : 'Loading name…'}</option>}
        {employees.map((x) => <option key={x.employeeId} value={x.employeeId}>{x.name}</option>)}
      </select>
    );
  };
  const patchRow = (x: SubTask, p: Partial<SubDraft>) => { setTouched(true); setSubD((m) => ({ ...m, [x._id]: { ...(m[x._id] ?? subDraft(x)), ...p } })); };
  const patchNew = (key: string, p: Partial<NewSub>) => { setTouched(true); setNewSubs((list) => list.map((v) => (v.key === key ? { ...v, ...p } : v))); };
  const statusSel = (v: TaskStatus, on: (s: TaskStatus) => void, disabled = false) => (
    <select aria-label="Status" className={inputCls} value={v} disabled={disabled} onChange={(e) => on(e.target.value as TaskStatus)}>
      {TASK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );

  const subRows: SubtaskRow[] = [
    ...task.subTasks.map((x) => {
      const row = subD[x._id] ?? subDraft(x);
      return {
        key: x._id,
        title: row.title,
        meta: `${matchEmployee(row.assignees[0])?.name ?? 'No owner'} · ${row.status}`,
        struck: row.remove,
        onDelete: () => patchRow(x, { remove: !row.remove }),
        cells: [
          <input key="t" aria-label="Subtask title" className={`${inputCls} ${row.remove ? 'line-through opacity-50' : ''}`} value={row.title} disabled={row.remove} maxLength={200} onChange={(e) => patchRow(x, { title: e.target.value })} />,
          ownerSel(row.assignees, (ids) => patchRow(x, { assignees: ids }), 'Owner'),
          statusSel(row.status, (s) => patchRow(x, { status: s }), row.remove),
        ],
      };
    }),
    ...newSubs.map((n) => ({
      key: n.key,
      title: n.title,
      meta: `${matchEmployee(n.assignees[0])?.name ?? 'No owner'} · New`,
      onDelete: () => { setTouched(true); setNewSubs((list) => list.filter((v) => v.key !== n.key)); },
      cells: [
        <input key="t" aria-label="Subtask title" className={inputCls} value={n.title} maxLength={200} placeholder="New subtask" onChange={(e) => patchNew(n.key, { title: e.target.value })} />,
        ownerSel(n.assignees, (ids) => patchNew(n.key, { assignees: ids }), 'Owner'),
        <span key="s" className="text-xs text-slate-400">New</span>,
      ],
    })),
  ];

  return (
    <div className="pm-lite pm-detail flex flex-col gap-4">
      <div className="pm-detail-head flex items-center justify-between gap-2">
        {showBackButton ? <button onClick={onBack} className="text-sm text-slate-500 hover:text-slate-700">← Back<span className="hidden sm:inline"> to {project.name}</span></button> : <span className="hidden text-xs text-slate-500 sm:inline">{project.name}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-500">{taskKey}</span>
          <span className="hidden text-slate-400 sm:inline">Created {formatTimestamp(task.createdAt)}{task.assignedByName && ` · by ${task.assignedByName}`}</span>
          <Menu label="Task actions" items={[{ label: 'Delete task', danger: true, onSelect: () => setConfirmDelete(true) }]} />
        </div>
      </div>

      <ErrorNote message={formError ?? error} />

      <TaskForm
        title={d.title}
        onTitle={touch((v: string) => setD((p) => ({ ...p, title: v })))}
        description={d.description}
        onDescription={touch((v: string) => setD((p) => ({ ...p, description: v })))}
        owner={ownerSel(d.assignees, touch((ids: string[]) => setD((p) => ({ ...p, assignees: ids }))), 'Owner')}
        project={<input aria-label="Project" className={inputCls} value={project.name} disabled readOnly />}
        priority={<select aria-label="Priority" className={inputCls} value={d.priority} onChange={(e) => { setTouched(true); setD((p) => ({ ...p, priority: e.target.value as TaskPriority })); }}>{TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</select>}
        due={<input aria-label="Due date" className={inputCls} type="date" value={d.dueDate} onChange={(e) => { setTouched(true); setD((p) => ({ ...p, dueDate: e.target.value })); }} />}
        toolbar={
          <>
            <label className="flex items-center gap-1 text-xs text-slate-500">Status {statusSel(statusLocked ? task.status : d.status, (s) => { setTouched(true); setD((p) => ({ ...p, status: s })); }, statusLocked)}</label>
            <label className="flex items-center gap-1 text-xs text-slate-500">Hours <input aria-label="Estimated hours" className={`${inputCls} w-20`} type="number" min={0} max={1000} value={d.hours} onChange={(e) => { setTouched(true); setD((p) => ({ ...p, hours: e.target.value })); }} /></label>
            {isOverdue(task) && <span className="text-xs text-red-600">Overdue</span>}
          </>
        }
        notices={<>
          {statusLocked && <p className="mt-2 text-xs text-amber-700">Waiting for review, so the status is locked. Pass it or send it back from QA Center. Other changes can still be saved.</p>}
          {task.assignedToId.length > 1 && sameIds(d.assignees, task.assignedToId) && <p className="mt-2 text-xs text-slate-500">This task has {task.assignedToId.length} owners in Taskmandu; picking an owner here replaces them with one.</p>}
        </>}
        subtasks={subRows}
        subtaskCols="md:grid-cols-[1fr_160px_130px]"
        subtaskHeaders={['Title', 'Owner', 'Status']}
        onAddSubtask={() => { setTouched(true); setNewSubs((list) => [...list, { key: `${Date.now()}-${list.length}`, title: '', assignees: [] }]); }}
        footer={
          <div className="pm-detail-save mt-3 flex justify-end gap-2">
            <div className="flex gap-2">
              <button type="button" onClick={cancelEdit} disabled={!touched || busy !== null} className={ghostBtn}>Discard changes</button>
              <button type="button" onClick={saveAll} disabled={!touched || busy !== null || !d.title.trim()} className={primaryBtn}>{busy !== null ? 'Saving…' : 'Save changes'}</button>
            </div>
          </div>
        }
      />

      <Section title="Comments" className="pm-tone-talk" action={<span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-800">{task.comments.length}</span>}>
        <CommentList comments={task.comments} />
        <div className="mt-3 flex gap-2">
          <input
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addComment()}
            maxLength={2000}
            placeholder="Write a comment…"
            className={inputCls}
          />
          <button onClick={addComment} disabled={busy === 'comment' || !commentText.trim()} className={primaryBtn}>Post</button>
        </div>
      </Section>

      {confirmDelete && (
        <ConfirmModal
          title="Delete task"
          message={`Delete "${task.title}" along with its sub-tasks and comments? This can't be undone.`}
          busy={busy === 'delete'}
          onConfirm={removeTask}
          onClose={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}

function Section({ title, action, children, className = '' }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`${className} rounded-xl border border-slate-200 bg-white p-4`}>
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</h4>
        {action}
      </div>
      {children}
    </div>
  );
}

function CommentList({ comments }: { comments: ProjectComment[] }) {
  if (comments.length === 0) return <p className="text-sm text-slate-400">No comments yet.</p>;

  return (
    <div className="flex flex-col gap-3">
      {comments.map((c) => (
        <div key={c._id} className="flex gap-2">
          <Avatar name={c.authorName || '?'} />
          <div className="min-w-0">
            <div className="text-xs text-slate-500">
              <span className="font-medium text-slate-700">{c.authorName || 'Unknown'}</span>
              {c.authorRole && ` · ${c.authorRole}`} · {formatTimestamp(c.createdAt)}
            </div>
            <p className="whitespace-pre-wrap text-sm text-slate-700"><Linkify>{c.text.replace(/!\[[^\]]*\]\(https?:[^)\s]+\)/g, '')}</Linkify></p>
            <MediaPreview text={c.text} />
          </div>
        </div>
      ))}
    </div>
  );
}



const NEW_PROJECT = '__new_project__';

/**
 * "New task" form with exactly the same layout as the edit form above: title, description,
 * sub-tasks on the left; status, priority, due date, hours, tags and assignees on the right.
 * Nothing exists in Taskmandu until Create is pressed; sub-tasks are added right after the task.
 */
