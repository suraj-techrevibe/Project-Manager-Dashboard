import { fetchCapacity } from '../../../lib/pmCapacity';
import { hours, hr, planHours, state, track, type Ctx, type Doc, type Plan, type Task } from '../../../lib/pmPlan';
import { labelOf } from '../../../lib/pmPlan';
import type { RebalanceResult } from '../../../lib/rebalance';
import type { PlanApi } from './usePlanManager';

/** Approve a plan: checks the tasks are complete, warns (never blocks) on overload, then locks the baseline. */
export const approvePlan = async (api: PlanApi, ctx: Ctx, p: Plan, setErr: (m: string | null) => void) => { if (!p.tids.length) { setErr(`Tick at least one task in "${p.name}" before approving it.`); return; } const incomplete = ctx.doc.tasks.filter((t) => p.tids.includes(t.id) && (!t.who || !ctx.people.some((staff) => staff.id === t.who && staff.monthly > 0) || !t.due || !hours(t) || (!planHours(p, t) && !p.carryovers?.some((c) => c.task_id === t.id && c.review)))); if (incomplete.length) { setErr(`Complete the owner and cost rate, due date, whole-project estimate and weekly allocation for: ${incomplete.slice(0, 3).map((t) => t.title || 'Untitled').join(', ')}.`); return; } let cap; try { cap = await fetchCapacity(ctx, p.start, p.end); } catch { setErr('Could not check capacity. Try again.'); return; } const overloads = Object.values(cap.people).filter((x) => x.plan_hours > 0 || x.overhead_hours > 0).filter((x) => x.status !== 'ok' || x.overhead_hours > x.overhead_allowance); const overloadNote = overloads.length ? `Approved with overload warning: ${overloads.map((x) => `${x.name}: task load ${hr(x.used_hours)}/${hr(x.target_hours)} productive hours; operational reservations ${hr(x.overhead_hours)}/${hr(x.overhead_allowance)} hours`).join('; ')}. Consider reducing allocations or moving work to another week.` : null; setErr(overloadNote); api.update((d) => { const x = d.plans.find((y) => y.id === p.id)!; x.base = [...x.tids]; x.baseAllocations = { ...(x.allocations ?? {}) }; x.baseOverhead = JSON.parse(JSON.stringify(x.overhead ?? {})); x.baseAvailabilityAdjustments = { ...(x.availabilityAdjustments ?? {}) }; x.actuals = {}; x.status = 'approved'; x.changes = []; }); };

/** Edit a plan; on an approved plan every change to scope, hours, actuals or availability is logged against the baseline. */
export const editPlan = (api: PlanApi, id: number, fn: (x: Plan) => void) => api.update((d) => { const x = d.plans.find((y) => y.id === id); if (!x) return; const beforeIds = [...x.tids], beforeHours = { ...(x.allocations ?? {}) }, beforeActuals = { ...(x.actuals ?? {}) }, beforeOverhead = JSON.parse(JSON.stringify(x.overhead ?? {})), beforeAvailability = { ...(x.availabilityAdjustments ?? {}) }; fn(x); if (x.status !== 'approved') return; x.changes ??= []; const stamp = new Date().toISOString(); const all = new Set([...beforeIds, ...x.tids]); all.forEach((taskId) => { const was = beforeIds.includes(taskId), now = x.tids.includes(taskId), task = d.tasks.find((t) => t.id === taskId), estimate = task ? hours(task) : 0; if (was !== now) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'included', from: was, to: now, reason: 'Approved weekly plan scope changed' }); const from = beforeHours[String(taskId)] ?? (was ? estimate : 0); const to = x.allocations?.[String(taskId)] ?? (now ? estimate : 0); if (from !== to && (was || now)) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'hours', from, to, reason: 'Approved weekly allocation changed' }); const oldActual = beforeActuals[String(taskId)] ?? 0, newActual = x.actuals?.[String(taskId)] ?? 0; if (oldActual !== newActual) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'actual', from: oldActual, to: newActual, reason: 'Weekly actual hours updated' }); }); const staffIds = new Set([...Object.keys(beforeOverhead), ...Object.keys(x.overhead ?? {})]); staffIds.forEach((staffId) => { const oldRow = (beforeOverhead[staffId] ?? {}) as Record<string, number>, newRow = (x.overhead?.[staffId] ?? {}) as Record<string, number>; (['meetings','qa','coordination','other'] as const).forEach((key) => { const from = Number(oldRow[key] ?? 0), to = Number(newRow[key] ?? 0); if (from !== to) x.changes!.push({ id: d.nid++, at: stamp, task_id: 0, staff_id: staffId, field: 'overhead', from, to, reason: `Operational ${key} reservation changed` }); }); }); const availabilityIds = new Set([...Object.keys(beforeAvailability), ...Object.keys(x.availabilityAdjustments ?? {})]); availabilityIds.forEach((staffId) => { const from = Number(beforeAvailability[staffId] ?? 0), to = Number(x.availabilityAdjustments?.[staffId] ?? 0); if (from !== to) x.changes!.push({ id: d.nid++, at: stamp, task_id: 0, staff_id: staffId, field: 'availability', from, to, reason: 'Leave/public holiday/availability adjustment changed' }); }); });

export type CarryItem = { task_id: number; remaining_hours: number; allocated_hours: number; review?: boolean };

/** Close a week: done tasks are archived, everything else in `carry` moves to a next-week draft. Fully reversible with reopenPlan. */
/** The week a close creates for the carried tasks: the day after `p` ends, for seven days. */
/** Tasks that only ever belonged to this week and have no work behind them: not in Taskmandu, still to do, no hours logged, in no other week. */
export const untouchedTasks = (doc: Doc, p: Plan): Task[] => doc.tasks.filter((t) => p.tids.includes(t.id) && !t.tmid && t.st === 'todo'
  && !t.subs.some((s) => s.act !== '' && s.act != null) && !doc.plans.some((y) => y.id !== p.id && y.tids.includes(t.id)));
/** Delete a week. With withTasks, the untouched tasks that were planned only in it are deleted too (everything else stays in its project as backlog). */
export const deletePlan = (api: PlanApi, p: Plan, withTasks: boolean) => api.update((d) => {
  if (withTasks) { const gone = new Set(untouchedTasks(d, p).map((t) => t.id)); d.tasks = d.tasks.filter((t) => !gone.has(t.id)); }
  d.plans = d.plans.filter((x) => x.id !== p.id);
});
/** An open week that was already made for the days right after this one (planned early). Carried tasks go into it instead of a new draft. */
export const carryTarget = (plans: Plan[], p: Plan): Plan | undefined => {
  const limit = new Date(`${p.end}T00:00:00Z`); limit.setUTCDate(limit.getUTCDate() + 8);
  const last = limit.toISOString().slice(0, 10);
  return plans.filter((y) => y.id !== p.id && y.status !== 'closed' && y.start > p.end && y.start <= last).sort((a, b) => a.start.localeCompare(b.start))[0];
};
export const carryPeriod = (p: Plan) => { const start = new Date(`${p.end}T00:00:00Z`); start.setUTCDate(start.getUTCDate() + 1); const end = new Date(start); end.setUTCDate(end.getUTCDate() + 6); return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) }; };

/** `dues` (task id -> new date) is written onto the carried tasks in the same update; the old dates are kept in closeUndo. */
export const closePlan = (api: PlanApi, ctx: Ctx, p: Plan, carryIn: CarryItem[], dues: Record<number, string> = {}): number[] => {
  // A task already sitting in another open week is never carried again, so one task is never planned twice.
  const carry = carryIn.filter((v) => !ctx.doc.plans.some((y) => y.id !== p.id && y.status !== 'closed' && y.tids.includes(v.task_id)));
  // Linked tasks whose date changes: the caller pushes these to Taskmandu.
  const pushIds = carry.filter((v) => { const t = ctx.doc.tasks.find((y) => y.id === v.task_id); return !!t?.tmid && !!dues[v.task_id] && dues[v.task_id] !== t.due && !['done', 'archived', 'cancelled'].includes(t.st); }).map((v) => v.task_id);
  const sum = { ...track(ctx, p), carry: carry.length };
  const target = carryTarget(ctx.doc.plans, p);
  api.update((d) => {
    const x = d.plans.find((y) => y.id === p.id)!; const undo: Record<string, Task['st']> = {}; const dueOld: Record<string, string> = {}, dueNew: Record<string, string> = {};
    x.sum = sum; x.status = 'closed';
    x.tids.forEach((id) => { const t = d.tasks.find((y) => y.id === id); if (!t) return; undo[String(id)] = t.st; const k = state(ctx, t); if (k === 'done') t.st = 'archived'; });
    let carryPlanId: number | null = null; let merged: number[] | undefined; let mergedChanges: number[] | undefined;
    const tgt = target ? d.plans.find((y) => y.id === target.id) : undefined;
    if (carry.length) {
      const id = tgt ? tgt.id : d.nid++; carryPlanId = id; const allocations: Record<string, number> = {};
      carry.forEach((v) => { allocations[String(v.task_id)] = v.allocated_hours; const task = d.tasks.find((t) => t.id === v.task_id); if (task) task.remaining_hours = v.remaining_hours; const due = dues[v.task_id]; if (task && due && due !== task.due && !['done', 'archived', 'cancelled'].includes(task.st)) { dueOld[String(task.id)] = task.due; dueNew[String(task.id)] = due; task.due = due; task.carry_due = due; } });
      if (tgt) {
        // The next week was already made: the unfinished tasks join it (with their new due dates) instead of a second plan being created.
        merged = carry.map((v) => v.task_id).filter((tid) => !tgt.tids.includes(tid)); mergedChanges = [];
        tgt.allocations = { ...(tgt.allocations ?? {}), ...allocations };
        tgt.tids = [...tgt.tids, ...merged];
        tgt.carryovers = [...(tgt.carryovers ?? []), ...carry.map((v) => ({ ...v, source_plan_id: p.id, source_actual_hours: p.actuals?.[String(v.task_id)] ?? null }))];
        tgt.notes = [tgt.notes, `Carried over from ${p.name}.`].filter(Boolean).join('\n');
        if (tgt.status === 'approved') {
          tgt.changes ??= []; const stamp = new Date().toISOString();
          carry.forEach((v) => { const reason = `Carried over from ${p.name}`; const c1 = d.nid++; tgt.changes!.push({ id: c1, at: stamp, task_id: v.task_id, field: 'included', from: false, to: true, reason }); mergedChanges!.push(c1); if (v.allocated_hours > 0) { const c2 = d.nid++; tgt.changes!.push({ id: c2, at: stamp, task_id: v.task_id, field: 'hours', from: 0, to: v.allocated_hours, reason }); mergedChanges!.push(c2); } });
        }
      } else d.plans.push({ id, name: `Carry-over: ${p.name}`, start: carryPeriod(p).start, end: carryPeriod(p).end, notes: `Carried over from ${p.name}. Tasks waiting for review have 0 hours and drop out once verified.`, tids: carry.map((v) => v.task_id), base: [], status: 'draft', allocations, carryovers: carry.map((v) => ({ ...v, source_plan_id: p.id, source_actual_hours: p.actuals?.[String(v.task_id)] ?? null })) });
    }
    x.closeUndo = { st: undo, carryPlanId, ...(merged ? { merged, mergedChanges } : {}), ...(Object.keys(dueOld).length ? { due: dueOld, dueNew } : {}) };
  });
  return pushIds;
};

/** Linked tasks whose old due date Reopen will put back (so the caller can push them to Taskmandu too). */
export const restoredDueIds = (ctx: Ctx, p: Plan): number[] => { const cp = p.closeUndo?.carryPlanId != null ? ctx.doc.plans.find((y) => y.id === p.closeUndo!.carryPlanId) : undefined; if (cp && cp.status !== 'draft' && !p.closeUndo?.merged) return []; return Object.keys(p.closeUndo?.due ?? {}).map(Number).filter((id) => { const t = ctx.doc.tasks.find((y) => y.id === id); return !!t?.tmid && t.due === p.closeUndo?.dueNew?.[String(id)]; }); };

/** Undo a close: restores task statuses, reopens the plan, removes the carry-over draft if it is still untouched. Returns a note for the user. */
export const reopenPlan = (api: PlanApi, ctx: Ctx, p: Plan): string => {
  const cp = p.closeUndo?.carryPlanId != null ? ctx.doc.plans.find((y) => y.id === p.closeUndo!.carryPlanId) : undefined;
  const merged = p.closeUndo?.merged; // carried tasks were put into an existing week: take them back out, never delete that week
  const removable = !cp || !!merged || cp.status === 'draft';
  api.update((d) => {
    const x = d.plans.find((y) => y.id === p.id)!;
    Object.entries(x.closeUndo?.st ?? {}).forEach(([id, st]) => { const t = d.tasks.find((y) => y.id === Number(id)); if (t) t.st = st; });
    if (cp && removable) {
      if (merged) { const tp = d.plans.find((y) => y.id === cp.id); if (tp) { const m = new Set(merged); const chg = new Set(x.closeUndo?.mergedChanges ?? []); tp.tids = tp.tids.filter((id) => !m.has(id)); m.forEach((id) => { if (tp.allocations) delete tp.allocations[String(id)]; }); tp.carryovers = (tp.carryovers ?? []).filter((c) => c.source_plan_id !== p.id); tp.changes = (tp.changes ?? []).filter((c) => !chg.has(c.id)); } }
      else d.plans = d.plans.filter((y) => y.id !== cp.id);
    }
    // Put the old due dates back, but only on tasks nobody has re-dated since, and only when the carry-over week is gone.
    if (!cp || removable) Object.entries(x.closeUndo?.due ?? {}).forEach(([id, due]) => { const t = d.tasks.find((y) => y.id === Number(id)); if (t && t.due === x.closeUndo?.dueNew?.[id]) { t.due = due; delete t.carry_due; } });
    x.status = 'approved'; x.sum = null; delete x.closeUndo;
  });
  if (cp && merged) return `"${p.name}" is open again. The tasks it carried were taken back out of "${cp.name}".`;
  return cp && !removable ? `"${p.name}" is open again. The carry-over week "${cp.name}" was already approved, so it was kept. Remove it yourself if you do not want it.` : `"${p.name}" is open again.`;
};

/** Apply a rebalance preview: moves not-started tasks between weeks (creating draft weeks where the work spills past the last one), keeps each task's label, and gives moved tasks new due dates. */
export const applyRebalance = (api: PlanApi, ctx: Ctx, r: RebalanceResult): number => {
  if (!r.moves.length) return 0;
  api.update((d) => {
    const stamp = new Date().toISOString(); const byStart = new Map<string, number>();
    r.newWeeks.forEach((w) => { const id = d.nid++; byStart.set(w.start, id); d.plans.push({ id, name: 'New week', start: w.start, end: w.end, notes: 'Made by Make room: work pushed out of earlier weeks.', tids: [], base: [], status: 'draft' }); });
    const log = (plan: Plan, task_id: number, from: boolean, reason: string) => { if (plan.status !== 'approved') return; plan.changes ??= []; plan.changes.push({ id: d.nid++, at: stamp, task_id, field: 'included', from, to: !from, reason }); };
    r.moves.forEach((m) => {
      const src = d.plans.find((p) => p.id === m.from); const dst = d.plans.find((p) => p.id === (m.to ?? byStart.get(m.toStart)));
      const task = d.tasks.find((t) => t.id === m.task_id);
      if (!src || !dst || !task || src.id === dst.id) return;
      task.label = labelOf(task, src);
      src.tids = src.tids.filter((id) => id !== m.task_id); if (src.allocations) delete src.allocations[String(m.task_id)];
      if (!dst.tids.includes(m.task_id)) dst.tids.push(m.task_id);
      dst.allocations = { ...(dst.allocations ?? {}), [String(m.task_id)]: m.hours };
      log(src, m.task_id, true, 'Moved to a later week to make room for Important work'); log(dst, m.task_id, false, `Moved here from ${src.name} to keep the weekly hours`);
      const due = r.dues[m.task_id]; if (due && due.newDue !== task.due) { task.due = due.newDue; task.carry_due = due.newDue; }
    });
  });
  return r.moves.length;
};
