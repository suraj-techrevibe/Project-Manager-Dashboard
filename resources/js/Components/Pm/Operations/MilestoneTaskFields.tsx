import { matchByName } from '../../../lib/planImport';
import { TASK_PRIORITIES, type Employee, type PmMilestoneSubtask, type PmMilestoneTask, type Project } from '../../../types/pm';

const field = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900';
const label = 'text-xs text-slate-600';

/** The task part of a milestone: the same fields "Create task" sends to Taskmandu. */
export default function MilestoneTaskFields({ description, task, employees, projects, onDescription, onTask }: {
  description: string; task: PmMilestoneTask; employees: Employee[]; projects: Project[];
  onDescription: (v: string) => void; onTask: (patch: PmMilestoneTask) => void;
}) {
  const ownerId = (id?: string | null, name?: string | null) => id || matchByName(employees, name)?.employeeId || '';
  const projectId = task.project_id || matchByName(projects, task.project_name)?._id || '';
  const subtasks = task.subtasks ?? [];
  const change = (i: number, patch: Partial<PmMilestoneSubtask>) => onTask({ subtasks: subtasks.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const pick = (id: string) => ({ owner_id: id || null, owner_name: employees.find(e => e.employeeId === id)?.name ?? null });
  const ownerSelect = (id: string, aria: string, set: (v: string) => void) => <select aria-label={aria} className={field} value={id} onChange={e => set(e.target.value)}>
    <option value="">No owner</option>{employees.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}
  </select>;
  const unknown = [
    ...(employees.length ? [task, ...subtasks].filter(x => x.owner_name && !ownerId(x.owner_id, x.owner_name)).map(x => `Owner "${x.owner_name}" is not in Taskmandu staff.`) : []),
    ...(projects.length && task.project_name && !projectId ? [`Project "${task.project_name}" was not found.`] : []),
  ];

  return <fieldset className="grid gap-3 border-t border-slate-200 pt-3 md:col-span-2 md:grid-cols-2">
    <legend className="pr-2 text-sm font-semibold text-slate-800">Task details</legend>
    <label className={label}>Owner{ownerSelect(ownerId(task.owner_id, task.owner_name), 'Owner', v => onTask(pick(v)))}</label>
    <label className={label}>Project<select className={field} value={projectId} onChange={e => onTask({ project_id: e.target.value || null, project_name: projects.find(p => p._id === e.target.value)?.name ?? null })}>
      <option value="">Business default</option>{projects.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
    </select></label>
    <label className={label}>Priority<select className={field} value={task.priority ?? ''} onChange={e => onTask({ priority: (e.target.value || null) as PmMilestoneTask['priority'] })}>
      <option value="">From goal or plan</option>{TASK_PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
    </select></label>
    <label className={label}>Task due date<input type="date" className={field} value={task.due_date ?? ''} onChange={e => onTask({ due_date: e.target.value || null })}/></label>
    <label className={label}>Estimated hours<input type="number" min={0} max={1000} step={0.5} className={field} value={task.estimate_hours ?? ''} onChange={e => onTask({ estimate_hours: e.target.value === '' ? null : Number(e.target.value) })}/></label>
    <label className={label + ' md:col-span-2'}>Description<textarea className={field} rows={4} value={description} onChange={e => onDescription(e.target.value)}/></label>
    <label className={label + ' md:col-span-2'}>Dependencies<textarea className={field} rows={2} value={task.dependencies ?? ''} onChange={e => onTask({ dependencies: e.target.value })}/></label>
    <label className={label + ' md:col-span-2'}>Notes / how to test<textarea className={field} rows={2} value={task.notes ?? ''} onChange={e => onTask({ notes: e.target.value })}/></label>
    <div className="space-y-2 md:col-span-2">
      <p className={label}>Subtasks</p>
      {subtasks.map((s, i) => <div key={i} className="grid gap-2 md:grid-cols-[1fr_170px_150px_auto]">
        <input aria-label="Subtask" className={field} value={s.title} onChange={e => change(i, { title: e.target.value })}/>
        {ownerSelect(ownerId(s.owner_id, s.owner_name), 'Subtask owner', v => change(i, pick(v)))}
        <input aria-label="Subtask due date" type="date" className={field} value={s.due_date ?? ''} onChange={e => change(i, { due_date: e.target.value || null })}/>
        <button type="button" className="text-sm text-rose-600" onClick={() => onTask({ subtasks: subtasks.filter((_, k) => k !== i) })}>Remove</button>
      </div>)}
      <button type="button" className="text-sm font-medium text-indigo-700" onClick={() => onTask({ subtasks: [...subtasks, { title: '' }] })}>+ Add subtask</button>
    </div>
    {unknown.length > 0 && <p className="text-xs text-amber-700 md:col-span-2">{[...new Set(unknown)].join(' ')}</p>}
  </fieldset>;
}
