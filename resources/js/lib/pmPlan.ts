/** Plan manager: types and the maths behind every number on its pages. No React in here. */
import type { Employee } from '../types/pm';
import { hoursText as hr, money } from './pmBudget';

export { hr, money };

export const PHASES = ['Planning', 'Requirements', 'Build', 'Test', 'QA', 'Rework'] as const;
export const PHASE_COLOR: Record<string, string> = { Planning: '#8b5cf6', Requirements: '#0ea5e9', Build: '#4f46e5', Test: '#14b8a6', QA: '#f59e0b', Rework: '#ef4444' };
export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export type TaskState = 'todo' | 'progress' | 'done' | 'cancelled' | 'archived';
export type Shown = 'backlog' | 'planned' | TaskState;

/** Important: boss-directed work. Regular: filler assigned only when nothing important needs the hours. Stays in the PM; nothing is sent to Taskmandu. */
export type Label = 'important' | 'regular';
export const LABELS: { key: Label; name: string; cls: string }[] = [
  { key: 'important', name: 'Important', cls: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200' },
  { key: 'regular', name: 'Regular', cls: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200' },
];
export const labelOf = (t: { label?: Label }, p?: { label?: Label }): Label => t.label ?? p?.label ?? 'regular';

export type Sub = { id: number; phase: string; title: string; hrs: number; act: number | ''; tmsid?: string };
export type Task = {
  id: number; pid: number; title: string; desc: string; who: string; due: string; pri: string; st: TaskState; doneOn: string;
  subs: Sub[]; remaining_hours?: number; imported?: boolean; tmid?: string | null; sent_at?: string | null; send_error?: string | null; tm_seen?: string; tm_subs?: string[];
  /** Due date given by Close week. Kept against the Taskmandu pull until Taskmandu has the same date. */
  carry_due?: string;
  label?: Label;
};
export type Project = {
  id: number; taskmandu_project_id: string | null; name: string; to: string; sum: string; terms: string; kind?: 'internal' | 'client'; client_name?: string; estimate_hours?: number; monthly_budget?: number;
  budget: number; svc: string; rev: number; exp: number; month: string; days: number;
};
export type Staff = { id: string; employee_id: string | null; name: string; monthly: number; weekly?: number; hpd?: number; util: number };
export type Expense = { id: string; name: string; amt: number };
export type PlanStatus = 'draft' | 'approved' | 'closed';
export type Summary = { c: number; d: number; ot: number; add: number; drop: number; ph: number; pa: number; n: number; carry: number | null };
export type AllocationChange = { id: number; at: string; task_id: number; field: 'included' | 'hours' | 'actual' | 'overhead' | 'availability' | 'task_details' | 'project_details'; staff_id?: string; project_id?: number; from: number | boolean | string | null; to: number | boolean | string | null; reason: string };
export type OperationalHours = { meetings: number; qa: number; coordination: number; other: number };
export type CarryoverRecord = { task_id: number; source_plan_id: number; remaining_hours: number; allocated_hours: number; source_actual_hours: number | null; review?: boolean };
export type Plan = { id: number; label?: Label; name: string; start: string; end: string; notes: string; status: PlanStatus; tids: number[]; base: number[]; allocations?: Record<string, number>; baseAllocations?: Record<string, number>; baseOverhead?: Record<string, OperationalHours>; actuals?: Record<string, number>; overhead?: Record<string, OperationalHours>; availabilityAdjustments?: Record<string, number>; baseAvailabilityAdjustments?: Record<string, number>; changes?: AllocationChange[]; carryovers?: CarryoverRecord[]; sum?: Summary | null; closeUndo?: { st: Record<string, Task['st']>; carryPlanId: number | null; merged?: number[]; mergedChanges?: number[]; due?: Record<string, string>; dueNew?: Record<string, string> } };
export type ClientRequestStatus = 'unassessed' | 'estimating' | 'capacity_review' | 'proposed' | 'approved' | 'deferred' | 'declined';
export type ClientRequest = { id: number; client_name: string; project_name: string; scope: string; deadline: string; urgency: 'low' | 'normal' | 'high' | 'urgent'; estimate_hours: number; status: ClientRequestStatus; notes: string; created_at: string; project_id?: number | null; plan_id?: number | null; weekly_allocations?: Record<string, number>; approved_at?: string | null };
export type Doc = {
  nid: number; margin: number; uplan: number | null; sizes: Record<string, number>; addon: Record<string, number>;
  staff: Staff[]; exp: Expense[]; projects: Project[]; tasks: Task[]; plans: Plan[]; requests?: ClientRequest[]; pmonth?: string;
};
export type Live = { archived?: boolean; hours?: number; qa?: { code: string | null; stage: string | null; remarks: string; at: string | null } | null; title?: string; desc?: string; pri?: string | null; subs?: { id?: string; title: string; done: boolean }[]; status: string; review?: string | null; due: string | null; assignee: string | null; url: string | null; subtasks: number; done: number };
export type PlanResponse = { revision: number; live: Record<string, Live>; matches?: Record<string, Live & { task_id: string }>; doc?: Doc };
/** An open task that already exists in Taskmandu (from the local mirror). */
export type ExtCard = { archived?: boolean; task_id: string; project_id: string | null; project_name?: string | null; title: string; assignee: string | null; due: string | null; hours: number; status: string | null; review?: string | null; priority: string | null; url: string | null };
/** Leave and days off from Taskmandu's calendar. */
export type TeamLeave = { id: string; employee_id: string; name: string; type: string; start: string; end: string; status: 'Approved' | 'Pending'; reason: string };
export type TeamCal = { from: string; to: string; leaves: TeamLeave[]; days_off: { title: string; start: string; end: string; office_closed: boolean }[]; events: { title: string; start: string; end: string; category: string }[]; notes: string[] };
export type Ctx = { doc: Doc; people: Staff[]; live: Record<string, Live>; matches?: Record<string, Live & { task_id: string }>; ext: ExtCard[]; today: string; cal?: TeamCal | null };
/** Hidden from lists only; hours and costs still include it. */
export const isArchived = (c: Ctx, t: Task) => !!(t.tmid && c.live[String(t.tmid)]?.archived);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dn = (d: string): string => { const x = new Date(`${d}T00:00:00Z`); return Number.isNaN(x.getTime()) ? 'No date' : `${DAYS[x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };
export const num = (v: unknown): number => Math.max(0, Number(v) || 0);
export const sameName = (a: string, b: string) => {
  const [x, y] = [a, b].map((n) => n.trim().toLowerCase().replace(/\s+/g, ' '));
  if (x === y) return true;
  const [f1, l1 = ''] = x.split(' '), [f2, l2 = ''] = y.split(' ');
  const rest = (n: string) => n.split(' ').slice(1).join(' ');
  return f1 === f2 && !!f1 && (!rest(x) || !rest(y) || rest(x).startsWith(rest(y).slice(0, 2)) || rest(y).startsWith(rest(x).slice(0, 2))) && (l1 || l2 ? l1.slice(0, 1) === l2.slice(0, 1) : true);
};

export function blankStaff(over: Partial<Staff> = {}): Staff { return { id: '', employee_id: null, name: '', monthly: 0, weekly: 40, util: 100, ...over }; }

/** Everyone you can assign: all Taskmandu staff (rate 0 until you set one) plus people you typed in. */
export function mergePeople(saved: Staff[], employees: Employee[]): Staff[] {
  const byId = new Map(saved.map((s) => [s.id, s]));
  const fromTaskmandu = employees.map((e) => byId.get(e.employeeId) ?? blankStaff({ id: e.employeeId, employee_id: e.employeeId, name: e.name }));
  const known = new Set(fromTaskmandu.map((s) => s.id));
  const rest = saved.filter((s) => !known.has(s.id));
  return [...fromTaskmandu.map((s) => ({ ...s, name: employees.find((e) => e.employeeId === s.id)?.name ?? s.name })), ...rest]
    .sort((a, b) => Number(!!a.employee_id) - Number(!!b.employee_id) || a.name.localeCompare(b.name));
}

/** Leave of one person that touches a date range (matched by Taskmandu employee id, else by name). */
export function leaveIn(c: Ctx, s: Staff | undefined, from: string, to = from): TeamLeave[] {
  if (!s || !c.cal || !from) return [];
  return c.cal.leaves.filter((l) => l.start <= to && l.end >= from && ((l.employee_id && l.employee_id === s.employee_id) || ((!l.employee_id || !s.employee_id) && sameName(l.name, s.name))));
}
export const leaveText = (l: TeamLeave) => `${l.type} ${l.start === l.end ? dn(l.start) : `${dn(l.start)} – ${dn(l.end)}`}${l.status === 'Pending' ? ' (not approved yet)' : ''}`;

export const person = (c: Ctx, id: string): Staff => c.people.find((s) => s.id === id) ?? { id: '', employee_id: null, name: 'Unassigned', monthly: 0, weekly: 40, util: 100 };
/** Cost of one paid hour, then of one task hour (paid time is only partly spent on tasks). Team works Sunday to Friday. */
/** Paid hours per week (default 40). */
export const weeklyOf = (s: Staff) => s.weekly || 40;
/** Hourly cost = monthly cost / paid hours in a month. Cost is exactly hours x rate. */
export const baseRate = (s: Staff) => (s.monthly / (weeklyOf(s) * 52 / 12));
export const rate = (s: Staff) => baseRate(s);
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
    if (['In Progress', 'Blocked'].includes(live.status) || /review/i.test(live.status)) return 'progress';
    return 'todo';
  }
  return t.st;
}
/** Where a task is on its way to done: not pushed yet, or the live Taskmandu status once it has been pushed. */
export type Stage = 'unpushed' | 'assigned' | 'progress' | 'review' | 'blocked' | 'done' | 'cancelled';
export function stage(c: Ctx, t: Task): Stage {
  const k = state(c, t);
  if (k === 'cancelled') return 'cancelled';
  if (t.st === 'archived') return 'done'; // Close week archives finished tasks only, so archived means completed, never cancelled.
  const live = t.tmid ? c.live[t.tmid] : c.matches?.[String(t.id)];
  if (!t.tmid && !live) return k === 'done' ? 'done' : 'unpushed';
  if (!live) return 'assigned';
  return live.status === 'Completed' ? 'done' : /review/i.test(live.status) ? 'review' : live.status === 'Blocked' ? 'blocked' : live.status === 'In Progress' ? 'progress' : 'assigned';
}
export const STAGES: { key: Stage; label: string; cls: string; on: string }[] = [
  { key: 'unpushed', label: 'Not pushed', cls: 'bg-white text-slate-700 ring-1 ring-slate-300', on: 'bg-slate-700 text-white' },
  { key: 'assigned', label: 'Assigned', cls: 'bg-sky-50 text-sky-800 ring-1 ring-sky-200', on: 'bg-sky-600 text-white' },
  { key: 'progress', label: 'In progress', cls: 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200', on: 'bg-indigo-600 text-white' },
  { key: 'review', label: 'In review', cls: 'bg-violet-50 text-violet-800 ring-1 ring-violet-200', on: 'bg-violet-600 text-white' },
  { key: 'blocked', label: 'Blocked', cls: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200', on: 'bg-rose-600 text-white' },
  { key: 'done', label: 'Completed', cls: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200', on: 'bg-emerald-600 text-white' },
];
export const openIn = (c: Ctx, id: number) => c.doc.plans.some((p) => p.status !== 'closed' && p.tids.includes(id));
export function shown(c: Ctx, t: Task): Shown { const k = state(c, t); return k !== 'todo' ? k : openIn(c, t.id) ? 'planned' : 'backlog'; }
export const isDone = (c: Ctx, t: Task) => ['done', 'archived'].includes(state(c, t));

export function workingDays(p: { start: string; end: string }): number {
  let n = 0;
  for (let d = new Date(`${p.start}T00:00:00Z`), e = new Date(`${p.end}T00:00:00Z`); d <= e; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() !== 6) n++;
  return Math.max(1, n);
}
export type PlanCalc = {
  tasks: Task[]; h: number; c: number; days: number;
  phases: Record<string, { h: number; c: number }>; staff: Record<string, { h: number; c: number; t: Task[] }>; warnings: ['w' | 'r', string][];
};
export function calcPlan(c: Ctx, p: Plan): PlanCalc {
  const R: PlanCalc = { tasks: c.doc.tasks.filter((t) => p.tids.includes(t.id) && state(c, t) !== 'cancelled'), h: 0, c: 0, days: workingDays(p), phases: {}, staff: {}, warnings: [] };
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
    const away = leaveIn(c, c.people.find((s) => s.id === t.who), p.start, p.end);
    if (away.length) R.warnings.push(['w', `${t.title || 'Untitled'}: ${person(c, t.who).name} has leave in this plan (${away.map(leaveText).join(', ')})${away.some((l) => t.due >= l.start && t.due <= l.end) ? ', and the task is due on a leave day' : ''}`]);
  });
  c.doc.projects.forEach((pr) => {
    const total = c.doc.tasks.filter((t) => t.pid === pr.id && state(c, t) !== 'cancelled').reduce((a, t) => a + cost(c, t), 0);
    if (pr.budget && total > pr.budget && R.tasks.some((t) => t.pid === pr.id)) R.warnings.push(['r', `${pr.name}: all tasks cost ${money(total)}, over budget ${money(pr.budget)}`]);
  });
  return R;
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
/**
 * Laravel turns every blank text field into null when the workspace is saved, so a task with an empty title or
 * description comes back as null and `.trim()` on it crashes the screen. Put '' back so the pages can rely on strings.
 */
export function normalizeDoc(doc: Doc): Doc {
  const str = (o: any, keys: string[]) => keys.forEach((k) => { if (o[k] == null) o[k] = ''; });
  doc.projects?.forEach((p) => str(p, ['name', 'to', 'sum', 'terms', 'svc', 'month']));
  doc.tasks?.forEach((t) => { str(t, ['title', 'desc', 'who', 'due', 'doneOn']); t.pri ||= 'Medium'; t.subs = (t.subs ?? []).map((u) => { str(u, ['phase', 'title']); return u; }); });
  doc.plans?.forEach((p) => str(p, ['name', 'notes']));
  doc.staff?.forEach((m) => str(m, ['name']));
  return doc;
}
export const today = () => new Date().toISOString().slice(0, 10);

// ---- Weeks run Sunday to Friday (Saturday is the day off), so a full week is always six working days = the weekly hours.
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const shiftDay = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return isoOf(d); };
const dow = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
/** The Sunday that starts the working week containing this date (a Saturday belongs to the week that follows). */
export const weekStart = (s: string) => { const w = dow(s); return shiftDay(s, w === 6 ? 1 : -w); };
export const weekEnd = (start: string) => shiftDay(start, 5);
/** Local calendar date today (not UTC), so Sydney mornings do not land on yesterday. */
export const localToday = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
/** Start of the first week that begins after the given date (a Sunday). */
export const nextWeekStartAfter = (s: string) => shiftDay(weekStart(s), 7);
/**
 * Start of the week a "New week" should create: the week right after the latest plan, so no week is ever skipped,
 * and never in the past. On Saturday the coming Sunday is the next week (weekStart already points there). With no
 * plans yet it is the next week, except on Saturday, when it is the week starting tomorrow.
 */
export const nextOpenWeekStart = (plans: { start: string }[], today = localToday()): string => {
  const latest = plans.reduce<string>((m, p) => (p.start > m ? p.start : m), '');
  const floor = latest || dow(today) === 6 ? weekStart(today) : nextWeekStartAfter(today);
  const after = latest ? nextWeekStartAfter(latest) : floor;
  let start = after > floor ? after : floor;
  while (plans.some((p) => p.start === start)) start = shiftDay(start, 7);
  return start;
};

/** Archive finished work that no open week holds any more: Completed in Taskmandu (QA review not pending), linked, and part of a week that was closed. Returns true when anything changed. */
export function archiveFinished(doc: Doc, live: Record<string, Live>): boolean {
  let changed = false;
  const inClosed = new Set<number>(); const inOpen = new Set<number>();
  doc.plans.forEach((p) => p.tids.forEach((id) => (p.status === 'closed' ? inClosed : inOpen).add(id)));
  doc.tasks.forEach((t) => {
    if (t.st === 'archived' || t.st === 'cancelled' || !t.tmid || inOpen.has(t.id) || !inClosed.has(t.id)) return;
    const l = live[t.tmid];
    if (!l || l.status !== 'Completed' || String(l.review ?? '').toUpperCase() === 'PENDING') return;
    t.st = 'archived'; if (!t.doneOn) t.doneOn = localToday(); changed = true;
  });
  return changed;
}

/** Taskmandu is the source of truth: for every task already linked to it, take title, description, due date, priority, owner and subtasks from Taskmandu whenever they changed there since the last look (and once, the first time). Returns true when anything changed. */
/** Give plan subtasks their Taskmandu ids (matched by title) without touching anything else. */
function linkSubs(t: Task, remote: { id?: string; title: string }[]): boolean {
  const norm = (s: string) => s.trim().toLowerCase();
  const used = new Set(t.subs.map((s) => s.tmsid).filter(Boolean));
  let changed = false;
  t.subs.forEach((s) => {
    if (s.tmsid) return;
    const title = s.title || s.phase;
    const hit = remote.find((r) => r.id && !used.has(r.id) && [norm(`${s.phase}: ${title}`), norm(title)].includes(norm(r.title)));
    if (!hit?.id) return;
    s.tmsid = hit.id; used.add(hit.id); changed = true;
    t.tm_subs = [...new Set([...(t.tm_subs ?? []), hit.id])];
  });
  return changed;
}
export function adoptLive(doc: Doc, live: Record<string, Live>, people: Staff[]): boolean {
  let changed = false;
  doc.tasks.forEach((t) => {
    const l = t.tmid ? live[t.tmid] : undefined;
    if (!l || l.title === undefined) return;
    if (linkSubs(t, l.subs ?? [])) changed = true;
    const seen = JSON.stringify([l.title, l.desc ?? '', l.due, l.pri ?? '', l.assignee ?? '', (l.subs ?? []).map((u) => u.title), l.hours ?? 0]);
    if (t.tm_seen === seen) return;
    t.tm_seen = seen; changed = true;
    if (l.title.trim()) t.title = l.title;
    t.desc = l.desc ?? '';
    if (t.carry_due && t.due !== t.carry_due) delete t.carry_due; // edited by hand since: normal rules again
    if (t.carry_due && l.due === t.carry_due) delete t.carry_due; // Taskmandu has caught up
    if (l.due && !t.carry_due) t.due = l.due;
    if (l.pri && (PRIORITIES as readonly string[]).includes(l.pri)) t.pri = l.pri;
    const names = (l.assignee ?? '').split(',').map((n) => n.trim()).filter(Boolean);
    const who = people.find((p) => names.some((n) => sameName(p.name, n)));
    if (who) t.who = who.id;
    if (l.subs?.length) {
      const old = t.subs;
      t.subs = l.subs.map((u, i) => {
        const m = u.title.match(/^([^:]{1,20}):\s*(.*)$/); const phase = m && (PHASES as readonly string[]).includes(m[1].trim()) ? m[1].trim() : 'Build'; const title = m && (PHASES as readonly string[]).includes(m[1].trim()) ? m[2] : u.title;
        const prev = (u.id ? old.find((o) => o.tmsid === u.id) : undefined) ?? old.find((o) => o.phase === phase && (o.title === title || (!o.title && title === phase))) ?? old[i];
        return { id: prev?.id ?? doc.nid++, phase, title: title === phase ? '' : title, hrs: prev?.hrs ?? 0, act: prev?.act ?? '', ...(u.id ? { tmsid: u.id } : {}) } as Sub;
      });
      t.tm_subs = l.subs.flatMap((u) => (u.id ? [u.id] : []));
    }
    // Taskmandu holds one total; keep the split between subtasks and scale it to match.
    const total = t.subs.reduce((n, u) => n + num(u.hrs), 0);
    if (l.hours && t.subs.length && Math.abs(total - l.hours) > 0.01) {
      t.subs.forEach((u, i) => { u.hrs = total > 0 ? Math.round((num(u.hrs) * l.hours! / total) * 100) / 100 : i === 0 ? l.hours! : 0; });
    }
  });
  return changed;
}
