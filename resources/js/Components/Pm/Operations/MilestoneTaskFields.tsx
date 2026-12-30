import type { ReactNode } from 'react';
import { matchByName } from '../../../lib/planImport';
import { TASK_PRIORITIES, type Employee, type PmMilestoneSubtask, type PmMilestoneTask, type Project } from '../../../types/pm';
import TaskForm, { taskInputCls } from '../TaskForm';

const label = 'block text-xs text-slate-600';

/** A plan task, edited in the standard task form. `extra` holds the fields only plans have. */
export default function MilestoneTaskFields({ title, onTitle, description, onDescription, due, onDue, task, onTask, employees, projects, extra }: {
  title: string; onTitle: (v: string) => void; description: string; onDescription: (v: string) => void;
  due: string; onDue: (v: string) => void;
  task: PmMilestoneTask; onTask: (patch: PmMilestoneTask) => void;
  employees: Employee[]; projects: Project[]; extra?: ReactNode;
}) {
  const ownerId = (id?: string | null, name?: string | null) => id || matchByName(employees, name)?.employeeId || '';
  const projectId = task.project_id || matchByName(projects, task.project_name)?._id || '';
  const subtasks = task.subtasks ?? [];
  const change = (i: number, patch: Partial<PmMilestoneSubtask>) => onTask({ subtasks: subtasks.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const pick = (id: string) => ({ owner_id: id || null, owner_name: employees.find(e => e.employeeId === id)?.name ?? null });
  const ownerSelect = (id: string, aria: string, set: (v: string) => void) => <select aria-label={aria} className={`${taskInputCls} w-full`} value={id} onChange={e => set(e.target.value)}>
    <option value="">Owner…</option>{employees.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}
  </select>;
  const unknown = [
    ...(employees.length ? [task, ...subtasks].filter(x => x.owner_name && !ownerId(x.owner_id, x.owner_name)).map(x => `Owner "${x.owner_name}" is not in Taskmandu staff.`) : []),
    ...(projects.length && task.project_name && !projectId ? [`Project "${task.project_name}" was not found.`] : []),
  ];

  return <TaskForm
    title={title} onTitle={onTitle} description={description} onDescription={onDescription}
    owner={ownerSelect(ownerId(task.owner_id, task.owner_name), 'Owner', v => onTask(pick(v)))}
    project={<select aria-label="Project" className={taskInputCls} value={projectId} onChange={e => onTask({ project_id: e.target.value || null, project_name: projects.find(p => p._id === e.target.value)?.name ?? null })}>
      <option value="">Business default</option>{projects.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
    </select>}
    priority={<select aria-label="Priority" className={taskInputCls} value={task.priority ?? ''} onChange={e => onTask({ priority: (e.target.value || null) as PmMilestoneTask['priority'] })}>
      <option value="">From goal or plan</option>{TASK_PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
    </select>}
    due={<input aria-label="Due date" type="date" className={taskInputCls} value={due} onChange={e => onDue(e.target.value)}/>}
    belowGrid={<div className="mt-2 grid gap-2 md:grid-cols-2">
      <label className={label}>Estimated hours<input type="number" min={0} max={1000} step={0.5} className={`${taskInputCls} w-full`} value={task.estimate_hours ?? ''} onChange={e => onTask({ estimate_hours: e.target.value === '' ? null : Number(e.target.value) })}/></label>
      {extra}
      <label className={`${label} md:col-span-2`}>Dependencies<textarea className={`${taskInputCls} w-full`} rows={2} value={task.dependencies ?? ''} onChange={e => onTask({ dependencies: e.target.value })}/></label>
      <label className={`${label} md:col-span-2`}>Notes / how to test<textarea className={`${taskInputCls} w-full`} rows={2} value={task.notes ?? ''} onChange={e => onTask({ notes: e.target.value })}/></label>
    </div>}
    notices={unknown.length > 0 ? <p className="mt-2 text-xs text-amber-700">{[...new Set(unknown)].join(' ')}</p> : undefined}
    subtaskCols="md:grid-cols-[1fr_180px_140px_auto]"
    onAddSubtask={() => onTask({ subtasks: [...subtasks, { title: '' }] })}
    subtasks={subtasks.map((s, i) => ({ key: i, cells: [
      <input aria-label="Subtask" className={`${taskInputCls} w-full`} placeholder="Action Item" value={s.title} onChange={e => change(i, { title: e.target.value })}/>,
      ownerSelect(ownerId(s.owner_id, s.owner_name), 'Subtask owner', v => change(i, pick(v))),
      <input aria-label="Subtask due date" type="date" className={`${taskInputCls} w-full`} value={s.due_date ?? ''} onChange={e => change(i, { due_date: e.target.value || null })}/>,
      <button type="button" className="text-sm text-red-600" onClick={() => onTask({ subtasks: subtasks.filter((_, k) => k !== i) })}>Remove</button>,
    ] }))}
  />;
}
