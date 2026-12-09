import type { PlanApi } from './usePlanManager';
import { PHASES, num, type Doc, type Task } from '../../../lib/pmPlan';

export const findTask = (d: Doc, id: number): Task | undefined => d.tasks.find((t) => t.id === id);

/** Take a task out of every open plan. It stays in its project as backlog. */
export const toBacklog = (api: PlanApi, id: number) => api.update((d) => {
  d.plans.forEach((p) => { if (p.status !== 'closed') p.tids = p.tids.filter((x) => x !== id); });
  const t = findTask(d, id); if (t && t.st === 'progress' && !t.tmid) t.st = 'todo';
});
export const addToPlan = (api: PlanApi, taskId: number, planId: number) => api.update((d) => {
  const p = d.plans.find((x) => x.id === planId); if (p && !p.tids.includes(taskId)) p.tids.push(taskId);
});
export const setState = (api: PlanApi, id: number, st: Task['st']) => api.update((d) => {
  const t = findTask(d, id); if (!t) return; t.st = st;
  if (st === 'done') { t.doneOn ||= new Date().toISOString().slice(0, 10); } else if (st !== 'archived') t.doneOn = '';
});
export function newTask(d: Doc, pid: number, who = ''): Task {
  const due = new Date(); due.setUTCDate(due.getUTCDate() + ((5 - due.getUTCDay() + 7) % 7 || 7));
  return { id: d.nid++, pid, title: '', desc: '', who, due: due.toISOString().slice(0, 10), pri: 'Medium', st: 'todo', doneOn: '', subs: [{ id: d.nid++, phase: 'Build', title: '', hrs: 0, act: '' }] };
}
/** Adds planning, requirements, test, QA and rework subtasks sized from the Build hours. */
export function addStandardPhases(d: Doc, t: Task) {
  const build = t.subs.filter((u) => u.phase === 'Build').reduce((a, u) => a + num(u.hrs), 0);
  if (!build) return;
  PHASES.forEach((p) => {
    const x = Math.round(build * num(d.addon[p]) / 100 * 4) / 4;
    if (p !== 'Build' && x >= 0.25 && !t.subs.some((u) => u.phase === p)) t.subs.push({ id: d.nid++, phase: p, title: p, hrs: x, act: '' });
  });
}

/** Put every given task into one open week at once, each with its full estimate (change the hours in the week). */
export const planAll = (api: PlanApi, taskIds: number[], planId: number) => api.update((d) => {
  const p = d.plans.find((x) => x.id === planId); if (!p || p.status === 'closed') return;
  p.allocations ??= {};
  taskIds.forEach((id) => {
    const t = findTask(d, id); if (!t) return;
    if (!p.tids.includes(id)) p.tids.push(id);
    p.allocations![String(id)] ??= t.subs.reduce((a, u) => a + num(u.hrs), 0);
  });
});
