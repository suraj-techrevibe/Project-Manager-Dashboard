/** Plan manager: types and the maths behind every number on its pages. No React in here. */
import type { Employee } from '../types/pm';
import { hoursText as hr, money } from './pmBudget';

export { hr, money };

export const PHASES = ['Planning', 'Requirements', 'Build', 'Test', 'QA', 'Rework'] as const;
export const PHASE_COLOR: Record<string, string> = { Planning: '#8b5cf6', Requirements: '#0ea5e9', Build: '#4f46e5', Test: '#14b8a6', QA: '#f59e0b', Rework: '#ef4444' };
export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export type TaskState = 'todo' | 'progress' | 'done' | 'cancelled' | 'archived';
export type Shown = 'backlog' | 'planned' | TaskState;

export type Sub = { id: number; phase: string; title: string; hrs: number; act: number | '' };
export type Task = {
  id: number; pid: number; title: string; desc: string; who: string; due: string; pri: string; st: TaskState; doneOn: string;
  subs: Sub[]; remaining_hours?: number; imported?: boolean; tmid?: string | null; sent_at?: string | null; send_error?: string | null;
};
export type Project = {
  id: number; taskmandu_project_id: string | null; name: string; to: string; sum: string; terms: string; kind?: 'internal' | 'client'; client_name?: string; estimate_hours?: number;
  budget: number; svc: string; rev: number; exp: number; month: string; days: number;
};
export type Staff = { id: string; employee_id: string | null; name: string; monthly: number; hpd: number; util: number };
export type Expense = { id: string; name: string; amt: number };
export type PlanStatus = 'draft' | 'approved' | 'closed';
export type Summary = { c: number; d: number; ot: number; add: number; drop: number; ph: number; pa: number; n: number; carry: number | null };
export type AllocationChange = { id: number; at: string; task_id: number; field: 'included' | 'hours' | 'actual' | 'overhead' | 'availability' | 'task_details' | 'project_details'; staff_id?: string; project_id?: number; from: number | boolean | string | null; to: number | boolean | string | null; reason: string };
export type OperationalHours = { meetings: number; qa: number; coordination: number; other: number };
export type CarryoverRecord = { task_id: number; source_plan_id: number; remaining_hours: number; allocated_hours: number; source_actual_hours: number | null };
export type Plan = { id: number; name: string; start: string; end: string; notes: string; status: PlanStatus; tids: number[]; base: number[]; allocations?: Record<string, number>; baseAllocations?: Record<string, number>; baseOverhead?: Record<string, OperationalHours>; actuals?: Record<string, number>; overhead?: Record<string, OperationalHours>; availabilityAdjustments?: Record<string, number>; baseAvailabilityAdjustments?: Record<string, number>; changes?: AllocationChange[]; carryovers?: CarryoverRecord[]; sum?: Summary | null };
export type ClientRequestStatus = 'unassessed' | 'estimating' | 'capacity_review' | 'proposed' | 'approved' | 'deferred' | 'declined';
export type ClientRequest = { id: number; client_name: string; project_name: string; scope: string; deadline: string; urgency: 'low' | 'normal' | 'high' | 'urgent'; estimate_hours: number; status: ClientRequestStatus; notes: string; created_at: string; project_id?: number | null; plan_id?: number | null; weekly_allocations?: Record<string, number>; approved_at?: string | null };
export type Doc = {
  nid: number; margin: number; uplan: number | null; sizes: Record<string, number>; addon: Record<string, number>;
  staff: Staff[]; exp: Expense[]; projects: Project[]; tasks: Task[]; plans: Plan[]; requests?: ClientRequest[]; pmonth?: string;
};
export type Live = { status: string; due: string | null; assignee: string | null; url: string | null; subtasks: number; done: number };
export type PlanResponse = { revision: number; live: Record<string, Live>; doc?: Doc };
/** An open task that already exists in Taskmandu (from the local mirror). */
export type ExtCard = { task_id: string; project_id: string | null; title: string; assignee: string | null; due: string | null; hours: number; status: string | null; priority: string | null; url: string | null };
export type Ctx = { doc: Doc; people: Staff[]; live: Record<string, Live>; ext: ExtCard[]; today: string };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dn = (d: string): string => { const x = new Date(`${d}T00:00:00Z`); return Number.isNaN(x.getTime()) ? 'No date' : `${DAYS[x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };
export const num = (v: unknown): number => Math.max(0, Number(v) || 0);
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function blankStaff(over: Partial<Staff> = {}): Staff { return { id: '', employee_id: null, name: '', monthly: 0, hpd: 6, util: 70, ...over }; }

/** Everyone you can assign: all Taskmandu staff (rate 0 until you set one) plus people you typed in. */
export function mergePeople(saved: Staff[], employees: Employee[]): Staff[] {
  const byId = new Map(saved.map((s) => [s.id, s]));
  const fromTaskmandu = employees.map((e) => byId.get(e.employeeId) ?? blankStaff({ id: e.employeeId, employee_id: e.employeeId, name: e.name }));
  const known = new Set(fromTaskmandu.map((s) => s.id));
  const rest = saved.filter((s) => !known.has(s.id));
  return [...fromTaskmandu.map((s) => ({ ...s, name: employees.find((e) => e.employeeId === s.id)?.name ?? s.name })), ...rest]
    .sort((a, b) => Number(!!a.employee_id) - Number(!!b.employee_id) || a.name.localeCompare(b.name));
}

export const person = (c: Ctx, id: string): Staff => c.people.find((s) => s.id === id) ?? { id: '', employee_id: null, name: 'Unassigned', monthly: 0, hpd: 6, util: 100 };
/** Cost of one paid hour, then of one task hour (paid time is only partly spent on tasks). Team works Sunday to Friday. */
export const baseRate = (s: Staff) => (s.monthly / ((s.hpd || 6) * 6 * 52 / 12));
export const rate = (s: Staff) => baseRate(s) / ((s.util || 100) / 100);
export const hours = (t: Task) => t.subs.reduce((a, u) => a + num(u.hrs), 0);
export const cost = (c: Ctx, t: Task) => hours(t) * rate(person(c, t.who));
export const planHours = (p: Plan, t: Task) => num(p.allocations?.[String(t.id)] ?? hours(t));
export const planCost = (c: Ctx, p: Plan, t: Task) => planHours(p, t) * rate(person(c, t.who));

/** Status the task really has: Taskmandu's own once it has been sent, otherwise what you set here. */
export function state(c: Ctx, t: Task): TaskState {
  const live = t.tmid ? c.live[t.tmid] : undefined;
  if (live && t.st !== 'archived') {
    if (live.status === 'Completed') return 'done';
    if (live.status === 'Cancelled') return 'cancelled';
    if (['In Progress', 'In Review', 'Blocked'].includes(live.status)) return 'progress';
    return 'todo';
  }
  return t.st;
}
export const openIn = (c: Ctx, id: number) => c.doc.plans.some((p) => p.status !== 'closed' && p.tids.includes(id));
export function shown(c: Ctx, t: Task): Shown { const k = state(c, t); return k !== 'todo' ? k : openIn(c, t.id) ? 'planned' : 'backlog'; }
export const isDone = (c: Ctx, t: Task) => ['done', 'archived'].includes(state(c, t));

export function workingDays(p: { start: string; end: string }): number {
  let n = 0;
  for (let d = new Date(`${p.start}T00:00:00Z`), e = new Date(`${p.end}T00:00:00Z`); d <= e; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() !== 6) n++;
  return Math.max(1, n);
}
export const paidCapacity = (p: Plan, s: Staff, days: number) => Math.max(0, s.hpd * days - (Number(p.availabilityAdjustments?.[s.id]) || 0));
export const targetCapacity = (p: Plan, s: Staff, days: number) => paidCapacity(p, s, days) * s.util / 100;
export function loadStatus(s: Staff, h: number, days: number, unavailableHours = 0): ['Over paid hours' | 'Over target' | 'OK', 'r' | 'w' | ''] {
  const paid = Math.max(0, s.hpd * days - (Number(unavailableHours) || 0)), target = paid * s.util / 100;
  return h > paid ? ['Over paid hours', 'r'] : h > target ? ['Over target', 'w'] : ['OK', ''];
}

export type Outside = { h: number; n: number; noEst: number; items: ExtCard[] };
const assignees = (c: ExtCard) => (c.assignee ?? '').split(',').map((x) => x.trim()).filter(Boolean);
/** Work a person already has in Taskmandu that is actively In Progress/In Review/Blocked, or otherwise due by the end of this plan (overdue included), excluding tasks this plan itself sent. */
export function outside(c: Ctx, p: Plan, s: Staff): Outside {
  const mine = new Set(c.doc.tasks.filter((t) => p.tids.includes(t.id) && t.tmid).map((t) => String(t.tmid)));
  const items = c.ext.filter((x) => ((!!x.due && x.due <= p.end) || ['In Progress', 'In Review', 'Blocked'].includes(x.status ?? '')) && !mine.has(x.task_id) && assignees(x).some((n) => sameName(n, s.name)));
  const o: Outside = { h: 0, n: items.length, noEst: 0, items };
  items.forEach((x) => { o.h += num(x.hours) / Math.max(1, assignees(x).length); if (!x.hours) o.noEst++; });
  return o;
}

export type PlanCalc = {
  tasks: Task[]; h: number; c: number; days: number; ext: Record<string, Outside>;
  phases: Record<string, { h: number; c: number }>; staff: Record<string, { h: number; c: number; t: Task[] }>; overhead: Record<string, number>; warnings: ['w' | 'r', string][];
};
export function calcPlan(c: Ctx, p: Plan): PlanCalc {
  const R: PlanCalc = { tasks: c.doc.tasks.filter((t) => p.tids.includes(t.id) && state(c, t) !== 'cancelled'), h: 0, c: 0, days: workingDays(p), ext: {}, phases: {}, staff: {}, overhead: {}, warnings: [] };
  c.people.forEach((s) => { R.staff[s.id] = { h: 0, c: 0, t: [] }; });
  R.tasks.forEach((t) => {
    const allocated = planHours(p, t), original = hours(t), r = rate(person(c, t.who));
    const q = (R.staff[t.who] ??= { h: 0, c: 0, t: [] }); q.t.push(t);
    R.h += allocated; R.c += allocated * r; q.h += allocated; q.c += allocated * r;
    t.subs.forEach((u) => {
      const share = original > 0 ? num(u.hrs) / original : (u.phase === 'Build' ? 1 : 0);
      const h = allocated * share; const f = (R.phases[u.phase] ??= { h: 0, c: 0 }); f.h += h; f.c += h * r;
    });
    if (!original) R.warnings.push(['w', `${t.title || 'Untitled'}: no whole-task estimate yet`]);
    if (!allocated) R.warnings.push(['w', `${t.title || 'Untitled'}: no hours allocated to this week`]);
    if (!t.who) R.warnings.push(['w', `${t.title || 'Untitled'}: no person assigned`]);
    else if (r === 0) R.warnings.push(['w', `${t.title || 'Untitled'}: ${person(c, t.who).name} has no cost rate`]);
    if (t.due < p.start || t.due > p.end) R.warnings.push(['w', `${t.title || 'Untitled'}: due date is outside the plan period`]);
  });
  c.people.forEach((s) => {
    const o = (R.ext[s.id] = outside(c, p, s)); const q = R.staff[s.id]; const oh = p.overhead?.[s.id] ?? { meetings: 0, qa: 0, coordination: 0, other: 0 }; const overhead = num(oh.meetings) + num(oh.qa) + num(oh.coordination) + num(oh.other); R.overhead[s.id] = overhead;
    const paid = paidCapacity(p, s, R.days), target = paid * s.util / 100, overheadAllowance = paid - target;
    const [l, k] = loadStatus(s, q.h + o.h, R.days, p.availabilityAdjustments?.[s.id] ?? 0);
    if (k) R.warnings.unshift([k, `${s.name}: ${hr(q.h)} planned${o.h ? ` + ${hr(o.h)} already in Taskmandu` : ''}, ${l.toLowerCase()} (target ${hr(target)}, paid ${hr(paid)})`]);
    if (o.noEst) R.warnings.unshift(['w', `${s.name}: ${o.noEst} open Taskmandu task(s) have no hour estimate; capacity cannot be confirmed until they are estimated`]);
    if (overhead > overheadAllowance) R.warnings.unshift(['w', `${s.name}: operational reservations ${hr(overhead)} exceed the ${hr(overheadAllowance)} hour allowance for meetings, QA and coordination`]);
  });
  c.doc.projects.forEach((pr) => {
    const total = c.doc.tasks.filter((t) => t.pid === pr.id && state(c, t) !== 'cancelled').reduce((a, t) => a + cost(c, t), 0);
    if (pr.budget && total > pr.budget && R.tasks.some((t) => t.pid === pr.id)) R.warnings.push(['r', `${pr.name}: all tasks cost ${money(total)}, over budget ${money(pr.budget)}`]);
  });
  return R;
}

/** Staff whose weekly allocation plus existing Taskmandu work exceeds target productive capacity. */
export function capacityOverloads(c: Ctx, p: Plan): { staff: Staff; hours: number; target: number; paid: number; overhead: number; overheadAllowance: number; unestimated: number }[] {
  const r = calcPlan(c, p);
  return c.people.flatMap((staff) => {
    const tasks = (r.staff[staff.id]?.h ?? 0) + (r.ext[staff.id]?.h ?? 0), overhead = r.overhead[staff.id] ?? 0, unestimated = r.ext[staff.id]?.noEst ?? 0;
    const paid = paidCapacity(p, staff, r.days), target = paid * staff.util / 100, overheadAllowance = paid - target;
    return tasks > target || overhead > overheadAllowance || tasks + overhead > paid || unestimated > 0 ? [{ staff, hours: tasks, target, paid, overhead, overheadAllowance, unestimated }] : [];
  });
}

/** Completion, on-time rate and scope changes for a plan, against the tasks it held when approved. */
export function track(c: Ctx, p: Plan): Summary {
  if (p.status === 'closed' && p.sum) return p.sum;
  const ids = p.status === 'draft' ? p.tids : p.base;
  const bt = ids.map((id) => c.doc.tasks.find((t) => t.id === id)).filter((t): t is Task => !!t);
  const fin = bt.filter((t) => isDone(c, t));
  const k: Summary = { c: bt.length, d: fin.length, ot: fin.filter((t) => !t.doneOn || t.doneOn <= t.due).length, add: 0, drop: 0, ph: 0, pa: 0, n: 0, carry: null };
  if (p.status !== 'draft') {
    k.add = p.tids.filter((id) => !p.base.includes(id)).length;
    k.drop = bt.filter((t) => !p.tids.includes(t.id) || state(c, t) === 'cancelled').length;
  }
  bt.forEach((t) => { if (p.actuals) { const actual = p.actuals[String(t.id)]; if (actual !== undefined) { k.ph += p.baseAllocations?.[String(t.id)] ?? p.allocations?.[String(t.id)] ?? hours(t); k.pa += num(actual); k.n++; } return; } t.subs.forEach((u) => { if (u.act === '' || u.act == null) return; k.ph += num(u.hrs); k.pa += num(u.act); k.n++; }); });
  return k;
}

export type ProjectFigures = { pr: Project; h: number; l: number; rev: number; est: boolean; ex: number; p: number; d: number };
export function projectFigures(c: Ctx, pr: Project): ProjectFigures {
  const ts = c.doc.tasks.filter((t) => t.pid === pr.id && state(c, t) !== 'cancelled');
  const h = ts.reduce((a, t) => a + hours(t), 0), l = ts.reduce((a, t) => a + cost(c, t), 0);
  const m = Math.min(90, num(c.doc.margin)), est = !(num(pr.rev) > 0), ex = num(pr.exp), rev = est ? (l + ex) / (1 - m / 100) : num(pr.rev);
  return { pr, h, l, rev, est, ex, p: rev - l - ex, d: num(pr.days) };
}
export const quote = (c: Ctx, labour: number) => labour / (1 - Math.min(90, num(c.doc.margin)) / 100);

/** Cost per hour is the same for every task of a person, so this lists them cheapest first. */
export const cheapest = (c: Ctx) => c.people.filter((s) => s.monthly > 0).sort((a, b) => rate(a) - rate(b));

export function newId(d: Doc): number { return d.nid++; }
export function clone<T>(v: T): T { return JSON.parse(JSON.stringify(v)); }
export const today = () => new Date().toISOString().slice(0, 10);
