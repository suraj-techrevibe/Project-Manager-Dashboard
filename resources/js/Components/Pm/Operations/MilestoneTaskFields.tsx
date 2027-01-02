import type { ReactNode } from 'react';
import type { SubtaskRow } from '../TaskForm';
import { matchByName } from '../../../lib/planImport';
import { TASK_PRIORITIES, type Employee, type PmMilestoneTask, type Project } from '../../../types/pm';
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
  const pick = (id: string) => ({ owner_id: id || null, owner_name: employees.find(e => e.employeeId === id)?.name ?? null });
  const ownerSelect = (id: string, aria: string, set: (v: string) => void) => <select aria-label={aria} className={`${taskInputCls} w-full`} value={id} onChange={e => set(e.target.value)}>
    <option value="">Owner…</option>{employees.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}
  </select>;
  const subtasks = task.subtasks ?? [];
  const updateSubtask = (index: number, patch: Partial<NonNullable<PmMilestoneTask['subtasks']>[number]>) => onTask({ subtasks: subtasks.map((row, i) => i === index ? { ...row, ...patch } : row) });
  const subtaskRows: SubtaskRow[] = subtasks.map((row, index) => ({
    key: `${index}/${subtasks.length}`,
    title: row.title,
    meta: [row.owner_name || 'No owner', row.due_date].filter(Boolean).join(' · '),
    onDelete: () => onTask({ subtasks: subtasks.filter((_, i) => i !== index) }),
    cells: [
      <input aria-label={`Subtask ${index + 1} title`} className={taskInputCls} value={row.title} placeholder="Subtask title" onChange={e => updateSubtask(index, { title: e.target.value })} />,
      ownerSelect(ownerId(row.owner_id, row.owner_name), `Subtask ${index + 1} owner`, v => updateSubtask(index, { ...pick(v) })) ,
      <input aria-label={`Subtask ${index + 1} due date`} type="date" className={taskInputCls} value={row.due_date ?? ''} onChange={e => updateSubtask(index, { due_date: e.target.value || null })} />,
    ],
  }));
  const unknown = [
    ...(employees.length ? [task].filter(x => x.owner_name && !ownerId(x.owner_id, x.owner_name)).map(x => `Owner "${x.owner_name}" is not in Taskmandu staff.`) : []),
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
    subtasks={subtaskRows} subtaskCols="md:grid-cols-[1fr_180px_140px]" subtaskHeaders={['Subtask', 'Owner', 'Due date']}
    onAddSubtask={() => onTask({ subtasks: [...subtasks, { title: '', owner_id: task.owner_id ?? null, owner_name: task.owner_name ?? null, due_date: task.due_date ?? null }] })}
  />;
}
