import { useRef, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { MILESTONE_TEMPLATE, fillMilestoneForm, resolveTaskIds } from '../../../lib/planImport';
import type { Employee, PmMilestoneTask, PmOperationGoal, PmOperationPlan, PmRoadmapItem, Project } from '../../../types/pm';
import MilestoneTaskFields from './MilestoneTaskFields';
import MilestoneTaskModal from './MilestoneTaskModal';
import PasteFill from './PasteFill';
import PopupForm from './PopupForm';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900';
type Form = { title: string; goal_id: string; target_date: string; status: PmRoadmapItem['status']; success_measure: string; description: string; task: PmMilestoneTask };

/**
 * The one editor for a plan task, used by Goals & plans and Proposals.
 * A task already in Taskmandu opens the full Taskmandu task; any other opens the standard task form.
 */
export default function PlanTaskEditor({ plan, milestone, goalId, goals, employees, projects, onClose }: {
  plan: PmOperationPlan; milestone?: PmRoadmapItem; goalId?: number; goals: PmOperationGoal[];
  employees: Employee[]; projects: Project[]; onClose: (changed: boolean) => void;
}) {
  const [form, setForm] = useState<Form>(() => ({
    title: milestone?.title ?? '', goal_id: milestone?.goal_id ? String(milestone.goal_id) : goalId ? String(goalId) : '',
    target_date: milestone?.target_date ?? '', status: milestone?.status ?? 'planned', success_measure: milestone?.success_measure ?? '',
    description: milestone?.description ?? '', task: milestone?.task_details ?? {},
  }));
  const initial = useRef(JSON.stringify(form));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (milestone?.task?.project_id && milestone.task.task_id) {
    return <MilestoneTaskModal projectId={milestone.task.project_id} taskId={milestone.task.task_id} employees={employees}
      onRemove={() => {
        if (!window.confirm(`Remove "${milestone.title}" from this plan? The Taskmandu task is kept.`)) return;
        void pmApi.deleteRoadmapItem(plan.id, milestone.id).then(() => onClose(true)).catch(() => window.alert('Unable to remove the task.'));
      }} onClose={() => onClose(true)}/>;
  }

  const save = async () => {
    const { title, goal_id, target_date, status, success_measure, description, task } = form;
    if (!title.trim()) return setError('Enter a task title.');
    const due = task.due_date || target_date || null;
    const data = { title: title.trim(), goal_id: goal_id ? Number(goal_id) : null, target_date: due, status, success_measure: success_measure || null, description: description || null, task_details: { ...resolveTaskIds(task, employees, projects), due_date: due } };
    setSaving(true); setError('');
    try {
      if (milestone) await pmApi.updateRoadmapItem(plan.id, milestone.id, data);
      else await pmApi.createRoadmapItem(plan.id, { ...data, item_type: 'milestone', sequence: Math.max(-1, ...(plan.roadmap_items || []).map((m) => m.sequence)) + 1 });
      onClose(true);
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to save task.'); setSaving(false); }
  };
  const remove = async () => {
    if (!milestone || !window.confirm(`Delete task "${form.title}"?`)) return;
    try { await pmApi.deleteRoadmapItem(plan.id, milestone.id); onClose(true); }
    catch (e: any) { setError(e?.response?.data?.message || 'Unable to delete task.'); }
  };

  return <PopupForm title={milestone ? 'Edit task' : 'New task'} dirty={JSON.stringify(form) !== initial.current} saving={saving} saveLabel="Save task" error={error} onSave={() => void save()} onClose={() => onClose(false)}
    extra={milestone ? <button type="button" className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50" onClick={() => void remove()}>Delete</button> : undefined}>
    <p className="mb-3 text-xs text-slate-500">{plan.title}</p>
    <PasteFill template={MILESTONE_TEMPLATE} onFill={(t) => { const r = fillMilestoneForm(t, goals); setForm((f) => ({ ...f, ...r.patch, task: { ...f.task, ...r.task,
      ...(r.task.owner_name ? { owner_id: null } : {}), ...(r.task.project_name ? { project_id: null } : {}) } } as Form)); return r; }}/>
    <MilestoneTaskFields employees={employees} projects={projects}
      title={form.title} onTitle={(title) => setForm((f) => ({ ...f, title }))}
      description={form.description} onDescription={(description) => setForm((f) => ({ ...f, description }))}
      due={form.task.due_date || form.target_date}
      onDue={(due) => setForm((f) => ({ ...f, target_date: due, task: { ...f.task, due_date: due || null } }))}
      task={form.task} onTask={(patch) => setForm((f) => ({ ...f, task: { ...f.task, ...patch } }))}
      extra={<>
        <label className="block text-xs text-slate-600">Goal it counts towards<select className={input} value={form.goal_id} onChange={(e) => setForm({ ...form, goal_id: e.target.value })}><option value="">No goal</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
        <label className="block text-xs text-slate-600">Status<select className={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as PmRoadmapItem['status'] })}><option value="planned">Planned</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="blocked">Blocked</option><option value="cancelled">Cancelled</option></select></label>
        <label className="block text-xs text-slate-600 md:col-span-2">Success measure<textarea className={input} rows={2} value={form.success_measure} onChange={(e) => setForm({ ...form, success_measure: e.target.value })}/></label>
      </>}/>
  </PopupForm>;
}
