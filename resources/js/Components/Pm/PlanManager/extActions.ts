import { hours, type Ctx, type ExtCard, type Plan } from '../../../lib/pmPlan';
import { importedTask } from './ImportExisting';
import { editPlan } from './planOps';
import type { PlanApi } from './usePlanManager';

/** Put open Taskmandu tasks into a plan: linked to the real task (never created again), project added if it is new here. */
export function addExternal(api: PlanApi, ctx: Ctx, plan: Plan, cards: ExtCard[]) {
  if (!cards.length || plan.status === 'closed') return;
  const hrs: Record<number, number> = {}; const ids: number[] = [];
  api.update((d) => {
    cards.forEach((x) => {
      let local = d.tasks.find((t) => t.tmid === x.task_id);
      if (!local) {
        let pr = d.projects.find((p) => p.taskmandu_project_id === x.project_id);
        if (!pr) { const tm = api.projects.find((p) => p._id === x.project_id); if (!tm) return; pr = { id: d.nid++, taskmandu_project_id: tm._id, name: tm.name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }; d.projects.push(pr); }
        local = importedTask(ctx, d, pr.id, x); local.tmid = x.task_id; local.sent_at = new Date().toISOString(); d.tasks.push(local);
      }
      ids.push(local.id); hrs[local.id] = local.subs.reduce((a, s) => a + (s.hrs || 0), 0) || hours(local) || 0;
    });
  });
  if (ids.length) editPlan(api, plan.id, (x) => { x.allocations ??= {}; ids.forEach((id) => { if (!x.tids.includes(id)) x.tids.push(id); x.allocations![String(id)] ??= hrs[id] ?? 0; }); });
}

/** Link an open Taskmandu task into Plan manager without planning it, so it can be opened and edited like a plan task. Returns its plan-task id. */
export function linkExternal(api: PlanApi, ctx: Ctx, x: ExtCard): number | undefined {
  const have = ctx.doc.tasks.find((t) => t.tmid === x.task_id); if (have) return have.id;
  let id: number | undefined;
  api.update((d) => {
    let pr = d.projects.find((p) => p.taskmandu_project_id === x.project_id);
    if (!pr) { const tm = api.projects.find((p) => p._id === x.project_id); if (!tm) return; pr = { id: d.nid++, taskmandu_project_id: tm._id, name: tm.name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }; d.projects.push(pr); }
    const t = importedTask(ctx, d, pr.id, x); t.tmid = x.task_id; t.sent_at = new Date().toISOString(); d.tasks.push(t); id = t.id;
  });
  return id;
}
