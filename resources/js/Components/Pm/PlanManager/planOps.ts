import { fetchCapacity } from '../../../lib/pmCapacity';
import { hours, hr, planHours, state, track, type Ctx, type Plan, type Task } from '../../../lib/pmPlan';
import type { PlanApi } from './usePlanManager';

/** Approve a plan: checks the tasks are complete, warns (never blocks) on overload, then locks the baseline. */
export const approvePlan = async (api: PlanApi, ctx: Ctx, p: Plan, setErr: (m: string | null) => void) => { if (!p.tids.length) { setErr(`Tick at least one task in "${p.name}" before approving it.`); return; } const incomplete = ctx.doc.tasks.filter((t) => p.tids.includes(t.id) && (!t.who || !ctx.people.some((staff) => staff.id === t.who && staff.monthly > 0) || !t.due || !hours(t) || (!planHours(p, t) && !p.carryovers?.some((c) => c.task_id === t.id && c.review)))); if (incomplete.length) { setErr(`Complete the owner and cost rate, due date, whole-project estimate and weekly allocation for: ${incomplete.slice(0, 3).map((t) => t.title || 'Untitled').join(', ')}.`); return; } let cap; try { cap = await fetchCapacity(ctx, p.start, p.end); } catch { setErr('Could not check capacity. Try again.'); return; } const overloads = Object.values(cap.people).filter((x) => x.plan_hours > 0 || x.overhead_hours > 0).filter((x) => x.status !== 'ok' || x.overhead_hours > x.overhead_allowance); const overloadNote = overloads.length ? `Approved with overload warning: ${overloads.map((x) => `${x.name}: task load ${hr(x.used_hours)}/${hr(x.target_hours)} productive hours; operational reservations ${hr(x.overhead_hours)}/${hr(x.overhead_allowance)} hours`).join('; ')}. Consider reducing allocations or moving work to another week.` : null; setErr(overloadNote); api.update((d) => { const x = d.plans.find((y) => y.id === p.id)!; x.base = [...x.tids]; x.baseAllocations = { ...(x.allocations ?? {}) }; x.baseOverhead = JSON.parse(JSON.stringify(x.overhead ?? {})); x.baseAvailabilityAdjustments = { ...(x.availabilityAdjustments ?? {}) }; x.actuals = {}; x.status = 'approved'; x.changes = []; }); };

/** Edit a plan; on an approved plan every change to scope, hours, actuals or availability is logged against the baseline. */
export const editPlan = (api: PlanApi, id: number, fn: (x: Plan) => void) => api.update((d) => { const x = d.plans.find((y) => y.id === id); if (!x) return; const beforeIds = [...x.tids], beforeHours = { ...(x.allocations ?? {}) }, beforeActuals = { ...(x.actuals ?? {}) }, beforeOverhead = JSON.parse(JSON.stringify(x.overhead ?? {})), beforeAvailability = { ...(x.availabilityAdjustments ?? {}) }; fn(x); if (x.status !== 'approved') return; x.changes ??= []; const stamp = new Date().toISOString(); const all = new Set([...beforeIds, ...x.tids]); all.forEach((taskId) => { const was = beforeIds.includes(taskId), now = x.tids.includes(taskId), task = d.tasks.find((t) => t.id === taskId), estimate = task ? hours(task) : 0; if (was !== now) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'included', from: was, to: now, reason: 'Approved weekly plan scope changed' }); const from = beforeHours[String(taskId)] ?? (was ? estimate : 0); const to = x.allocations?.[String(taskId)] ?? (now ? estimate : 0); if (from !== to && (was || now)) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'hours', from, to, reason: 'Approved weekly allocation changed' }); const oldActual = beforeActuals[String(taskId)] ?? 0, newActual = x.actuals?.[String(taskId)] ?? 0; if (oldActual !== newActual) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'actual', from: oldActual, to: newActual, reason: 'Weekly actual hours updated' }); }); const staffIds = new Set([...Object.keys(beforeOverhead), ...Object.keys(x.overhead ?? {})]); staffIds.forEach((staffId) => { const oldRow = (beforeOverhead[staffId] ?? {}) as Record<string, number>, newRow = (x.overhead?.[staffId] ?? {}) as Record<string, number>; (['meetings','qa','coordination','other'] as const).forEach((key) => { const from = Number(oldRow[key] ?? 0), to = Number(newRow[key] ?? 0); if (from !== to) x.changes!.push({ id: d.nid++, at: stamp, task_id: 0, staff_id: staffId, field: 'overhead', from, to, reason: `Operational ${key} reservation changed` }); }); }); const availabilityIds = new Set([...Object.keys(beforeAvailability), ...Object.keys(x.availabilityAdjustments ?? {})]); availabilityIds.forEach((staffId) => { const from = Number(beforeAvailability[staffId] ?? 0), to = Number(x.availabilityAdjustments?.[staffId] ?? 0); if (from !== to) x.changes!.push({ id: d.nid++, at: stamp, task_id: 0, staff_id: staffId, field: 'availability', from, to, reason: 'Leave/public holiday/availability adjustment changed' }); }); });

export type CarryItem = { task_id: number; remaining_hours: number; allocated_hours: number; review?: boolean };

/** Close a week: done tasks are archived, everything else in `carry` moves to a next-week draft. Fully reversible with reopenPlan. */
/** The week a close creates for the carried tasks: the day after `p` ends, for seven days. */
export const carryPeriod = (p: Plan) => { const start = new Date(`${p.end}T00:00:00Z`); start.setUTCDate(start.getUTCDate() + 1); const end = new Date(start); end.setUTCDate(end.getUTCDate() + 6); return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) }; };

/** `dues` (task id -> new date) is written onto the carried tasks in the same update; the old dates are kept in closeUndo. */
export const closePlan = (api: PlanApi, ctx: Ctx, p: Plan, carryIn: CarryItem[], dues: Record<number, string> = {}): number[] => {
  // A task already sitting in another open week is never carried again, so one task is never planned twice.
  const carry = carryIn.filter((v) => !ctx.doc.plans.some((y) => y.id !== p.id && y.status !== 'closed' && y.tids.includes(v.task_id)));
  // Linked tasks whose date changes: the caller pushes these to Taskmandu.
  const pushIds = carry.filter((v) => { const t = ctx.doc.tasks.find((y) => y.id === v.task_id); return !!t?.tmid && !!dues[v.task_id] && dues[v.task_id] !== t.due && !['done', 'archived', 'cancelled'].includes(t.st); }).map((v) => v.task_id);
  const sum = { ...track(ctx, p), carry: carry.length };
  api.update((d) => {
    const x = d.plans.find((y) => y.id === p.id)!; const undo: Record<string, Task['st']> = {}; const dueOld: Record<string, string> = {}, dueNew: Record<string, string> = {};
    x.sum = sum; x.status = 'closed';
    x.tids.forEach((id) => { const t = d.tasks.find((y) => y.id === id); if (!t) return; undo[String(id)] = t.st; const k = state(ctx, t); if (k === 'done') t.st = 'archived'; });
    let carryPlanId: number | null = null;
    if (carry.length) {
      const period = carryPeriod(p);
      const id = d.nid++; carryPlanId = id; const allocations: Record<string, number> = {};
      carry.forEach((v) => { allocations[String(v.task_id)] = v.allocated_hours; const task = d.tasks.find((t) => t.id === v.task_id); if (task) task.remaining_hours = v.remaining_hours; const due = dues[v.task_id]; if (task && due && due !== task.due && !['done', 'archived', 'cancelled'].includes(task.st)) { dueOld[String(task.id)] = task.due; dueNew[String(task.id)] = due; task.due = due; task.carry_due = due; } });
      d.plans.push({ id, name: `Carry-over: ${p.name}`, start: period.start, end: period.end, notes: `Carried over from ${p.name}. Tasks waiting for review have 0 hours and drop out once verified.`, tids: carry.map((v) => v.task_id), base: [], status: 'draft', allocations, carryovers: carry.map((v) => ({ ...v, source_plan_id: p.id, source_actual_hours: p.actuals?.[String(v.task_id)] ?? null })) });
    }
    x.closeUndo = { st: undo, carryPlanId, ...(Object.keys(dueOld).length ? { due: dueOld, dueNew } : {}) };
  });
  return pushIds;
};

/** Linked tasks whose old due date Reopen will put back (so the caller can push them to Taskmandu too). */
export const restoredDueIds = (ctx: Ctx, p: Plan): number[] => { const cp = p.closeUndo?.carryPlanId != null ? ctx.doc.plans.find((y) => y.id === p.closeUndo!.carryPlanId) : undefined; if (cp && cp.status !== 'draft') return []; return Object.keys(p.closeUndo?.due ?? {}).map(Number).filter((id) => { const t = ctx.doc.tasks.find((y) => y.id === id); return !!t?.tmid && t.due === p.closeUndo?.dueNew?.[String(id)]; }); };

/** Undo a close: restores task statuses, reopens the plan, removes the carry-over draft if it is still untouched. Returns a note for the user. */
export const reopenPlan = (api: PlanApi, ctx: Ctx, p: Plan): string => {
  const cp = p.closeUndo?.carryPlanId != null ? ctx.doc.plans.find((y) => y.id === p.closeUndo!.carryPlanId) : undefined;
  const removable = !cp || cp.status === 'draft';
  api.update((d) => {
    const x = d.plans.find((y) => y.id === p.id)!;
    Object.entries(x.closeUndo?.st ?? {}).forEach(([id, st]) => { const t = d.tasks.find((y) => y.id === Number(id)); if (t) t.st = st; });
    if (cp && removable) d.plans = d.plans.filter((y) => y.id !== cp.id);
    // Put the old due dates back, but only on tasks nobody has re-dated since, and only when the carry-over week is gone.
    if (!cp || removable) Object.entries(x.closeUndo?.due ?? {}).forEach(([id, due]) => { const t = d.tasks.find((y) => y.id === Number(id)); if (t && t.due === x.closeUndo?.dueNew?.[id]) { t.due = due; delete t.carry_due; } });
    x.status = 'approved'; x.sum = null; delete x.closeUndo;
  });
  return cp && !removable ? `"${p.name}" is open again. The carry-over week "${cp.name}" was already approved, so it was kept. Remove it yourself if you do not want it.` : `"${p.name}" is open again.`;
};
