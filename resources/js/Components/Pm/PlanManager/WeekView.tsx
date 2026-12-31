import { useEffect, useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { capacityWarnings, useCapacity } from '../../../lib/pmCapacity';
import { LABELS, STAGES, nextWeekStartAfter, shiftDay, weekEnd, weekStart, calcPlan, dn, hours, hr, money, planHours, shown, stage, state, track, type ExtCard, type Label, type Plan, type Stage, type Task, isArchived } from '../../../lib/pmPlan';
import RebalancePanel from './RebalancePanel';
import GoalBudgetLines from './GoalBudgetLines';
import { PersonMoney, ProjectMoney } from './Money';
import { weekMonth } from '../../../lib/pmMoney';
import { newTask } from './actions';
import { approvePlan, editPlan } from './planOps';
import { CarryoverReview, Status, nextWeek } from './PlansView';
import { closePlan } from './planOps';
import { addExternal, linkExternal } from './extActions';
import TaskEditor, { AddTask, PersonPicker, useSend } from './TaskEditor';
import { FilterChips, useChipSelection } from './TaskFilters';
import { Card, HealthBar, LabelBadge, NumField, StagePill, Warn, inputCls, muted, type Props } from './shared';

export const ADHOC = 'Ad-hoc / random work';
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/** The week board: one week, its projects and tasks, the team's load beside it. */
export default function WeekView({ api, ctx, go, id }: Props & { id?: number }) {
  const { doc } = ctx;
  const plans = [...doc.plans].sort((a, b) => a.start.localeCompare(b.start));
  const current = plans.find((p) => p.id === id)
    ?? plans.find((p) => p.status !== 'closed' && p.start <= ctx.today && ctx.today <= p.end)
    ?? plans.find((p) => p.status !== 'closed' && p.start >= ctx.today)
    ?? plans[plans.length - 1];
  const [err, setErr] = useState<string | null>(null); const [closing, setClosing] = useState<Plan | null>(null);
  const [open, setOpen] = useState<number | null>(null); const [pull, setPull] = useState(false); const [room, setRoom] = useState(false); const [roomMsg, setRoomMsg] = useState<string | null>(null);
  // Nothing selected = every task is shown and every chip is light. Selecting chips filters down to them (bright).
  const { selected, toggle: toggleSel, reset: resetSel } = useChipSelection();
  const retSel = selected.includes('returned');
  const stageSel = selected.filter((k) => k !== 'ext' && k !== 'returned');
  const extOnlySel = selected.includes('ext') && stageSel.length === 0 && !retSel;
  const anyPick = stageSel.length > 0 || retSel;
  // Returned from QA: QA failed it and it is back with the developer (Taskmandu review status: changes requested).
  const isReturned = (t: Task) => (t.tmid ? ctx.live[t.tmid] : ctx.matches?.[String(t.id)])?.review === 'CHANGES_REQUESTED';
  const planOk = (t: Task) => !extOnlySel && (!anyPick || stageSel.includes(stage(ctx, t)) || (retSel && isReturned(t)));
  const extOk = (x: ExtCard) => !anyPick || stageSel.includes(extStage(x)) || (retSel && x.review === 'CHANGES_REQUESTED');
  const [shut, setShut] = useState<number[]>([]); const toggle = (pid: number) => setShut((l) => (l.includes(pid) ? l.filter((x) => x !== pid) : [...l, pid]));
  const [extra, setExtra] = useState<number[]>([]); const [drafts, setDrafts] = useState<number[]>([]);
  const onDraft = (t: number, on: boolean) => setDrafts((l) => (on ? [...l, t] : l.filter((x) => x !== t)));
  const { send, busy, msg } = useSend(api);
  const [group, setGroup] = useState<'project' | 'team'>('project');
  const [q, setQ] = useState(''); const [sortBy, setSortBy] = useState<'plan' | 'due' | 'priority' | 'hours' | 'title' | 'person' | 'status'>('plan');
  const [qa, setQa] = useState({ title: '', who: '', h: 1 });
  const { cap } = useCapacity(ctx, current?.start, current?.end);
  // Weeks run Sunday to Friday. Snap any open week that is shorter or off by a day (e.g. Sat 12 to Thu 17) to a full Sun to Fri week, so capacity is the full 40h.
  useEffect(() => {
    const odd = doc.plans.filter((x) => x.status !== 'closed' && x.start && x.end && x.end >= x.start && shiftDay(x.start, 7) > x.end && (x.start !== weekStart(x.start) || x.end !== weekEnd(weekStart(x.start))));
    if (!odd.length) return;
    api.update((d) => { for (const x of d.plans) { if (odd.some((o) => o.id === x.id)) { x.start = weekStart(x.start); x.end = weekEnd(x.start); } } });
  }, [doc.plans]); // eslint-disable-line react-hooks/exhaustive-deps

  const newWeek = () => { const start = nextWeek(plans).start; const nid = doc.nid;
    api.update((d) => { d.plans.push({ id: d.nid++, name: 'New week', start, end: weekEnd(start), notes: '', tids: [], base: [], status: 'draft' }); }); go({ v: 'week', id: nid }); };
  if (!current) return <Card><p className="text-sm text-slate-600">No weeks yet. A week is where you pick projects and tasks and see whether the team can carry them.</p><button type="button" className={`${btnPrimary} mt-3`} onClick={newWeek}>+ Create the first week</button></Card>;

  const p = current; const locked = p.status === 'closed'; const R = calcPlan(ctx, p); const k = track(ctx, p);
  const idx = plans.findIndex((x) => x.id === p.id);
  const edit = (fn: (x: Plan) => void) => editPlan(api, p.id, fn);
  const include = (taskId: number) => edit((x) => { if (!x.tids.includes(taskId)) x.tids.push(taskId); x.allocations ??= {}; const t = ctx.doc.tasks.find((y) => y.id === taskId); if (t) x.allocations[String(taskId)] ??= hours(t); });
  const remove = (taskId: number) => edit((x) => { x.tids = x.tids.filter((i) => i !== taskId); });
  const unsent = doc.tasks.filter((t) => p.tids.includes(t.id) && !t.tmid && !t.imported && !['cancelled', 'archived'].includes(t.st) && stage(ctx, t) === 'unpushed');
  const patchTask = (taskId: number, fn: (t: Task) => void) => api.update((d) => { const t = d.tasks.find((x) => x.id === taskId); if (t) fn(t); });

  /** Reschedule: take the task out of this week and into the next or previous open week (creating it if needed), moving its due date with it. */
  const move = (t: Task, dir: 1 | -1) => {
    const hrsNow = planHours(p, t);
    let target = dir === 1 ? plans.find((x) => x.start > p.end && x.status !== 'closed') : [...plans].reverse().find((x) => x.end < p.start && x.status !== 'closed');
    const tid = target?.id ?? doc.nid;
    if (!target) { const s = dir === 1 ? nextWeekStartAfter(p.start) : shiftDay(weekStart(p.start), -7); target = { id: tid, name: 'New week', start: s, end: weekEnd(s), notes: '', tids: [], base: [], status: 'draft' }; const made = target; api.update((d) => { d.plans.push({ ...made, id: d.nid++ }); }); }
    const dest = target;
    api.update((d) => { const x = d.plans.find((y) => y.id === tid); if (!x) return; if (!x.tids.includes(t.id)) x.tids.push(t.id); x.allocations ??= {}; x.allocations[String(t.id)] = hrsNow; const tk = d.tasks.find((y) => y.id === t.id); if (tk && (tk.due < dest.start || tk.due > dest.end)) tk.due = dest.end; });
    remove(t.id);
  };

  const quickAdd = () => {
    const title = qa.title.trim(); if (!title) return; const made: { id?: number } = {};
    api.update((d) => { let pr = d.projects.find((x) => x.name === ADHOC); if (!pr) { pr = { id: d.nid++, taskmandu_project_id: null, name: ADHOC, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }; d.projects.push(pr); }
      const t = newTask(d, pr.id, qa.who); t.title = title; t.due = p.end; t.subs[0].title = title; t.subs[0].hrs = qa.h || 1; d.tasks.push(t); made.id = t.id; });
    if (made.id !== undefined) { const tid = made.id; edit((x) => { x.tids.push(tid); x.allocations ??= {}; x.allocations[String(tid)] = qa.h || 1; }); setQa({ title: '', who: qa.who, h: qa.h }); }
  };

  const matched = doc.tasks.filter((t) => p.tids.includes(t.id) && !t.tmid && ctx.matches?.[String(t.id)]);
  const adhocId = doc.projects.find((x) => x.name === ADHOC)?.id;
  const needle = q.trim().toLowerCase();
  const who = (id: string) => ctx.people.find((x) => x.id === id)?.name ?? '';
  const projName = (pid: number) => doc.projects.find((x) => x.id === pid)?.name ?? '';
  const PRI: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  const STAGE_ORDER = STAGES.map((x) => x.key as string);
  const hit = (...parts: (string | null | undefined)[]) => !needle || parts.some((x) => (x ?? '').toLowerCase().includes(needle));
  const cmp = (a: { title: string; due: string; pri: string; hrs: number; who: string; st: number }, b: typeof a) => sortBy === 'due' ? (a.due || '9999').localeCompare(b.due || '9999') : sortBy === 'priority' ? (PRI[a.pri] ?? 9) - (PRI[b.pri] ?? 9) : sortBy === 'hours' ? b.hrs - a.hrs : sortBy === 'title' ? a.title.localeCompare(b.title) : sortBy === 'person' ? (a.who || '~').localeCompare(b.who || '~') : sortBy === 'status' ? a.st - b.st : 0;
  const keyOf = (t: Task) => ({ title: t.title, due: t.due, pri: t.pri, hrs: planHours(p, t), who: who(t.who), st: STAGE_ORDER.indexOf(stage(ctx, t)) });
  const inWeek = doc.tasks.filter((t) => p.tids.includes(t.id) && state(ctx, t) !== 'cancelled' && !drafts.includes(t.id))
    .filter((t) => hit(t.title, t.desc, who(t.who), projName(t.pid), ...t.subs.map((u) => u.title)))
    .sort((a, b) => cmp(keyOf(a), keyOf(b)));
  // Open Taskmandu tasks due this week that are not in the plan (not linked to it, not matched by title).
  const inPlanTm = new Set(doc.tasks.filter((t) => p.tids.includes(t.id) && t.tmid).map((t) => String(t.tmid)));
  const matchedTm = new Set(Object.values(ctx.matches ?? {}).map((m) => m.task_id));
  const weekExt = ctx.ext.filter((x) => !!x.due && x.due >= p.start && x.due <= p.end && !inPlanTm.has(x.task_id) && !matchedTm.has(x.task_id) && hit(x.title, x.assignee, x.project_name))
  weekExt.sort((a, b) => cmp({ title: a.title, due: a.due ?? '', pri: a.priority ?? 'Medium', hrs: a.hours, who: a.assignee ?? '', st: 0 }, { title: b.title, due: b.due ?? '', pri: b.priority ?? 'Medium', hrs: b.hours, who: b.assignee ?? '', st: 0 }));
  const extStage = (x: ExtCard): Stage => (x.status === 'In Review' ? 'review' : x.status === 'Blocked' ? 'blocked' : x.status === 'In Progress' ? 'progress' : 'assigned');
  const extShown = weekExt.filter(extOk);
  const docPid = (x: ExtCard) => doc.projects.find((pr) => pr.taskmandu_project_id === x.project_id)?.id;
  const extByPid = extShown.filter((x) => !x.archived).reduce<Record<number, ExtCard[]>>((m, x) => { const k = docPid(x); if (k !== undefined) (m[k] ??= []).push(x); return m; }, {});
  const extOnly = Object.entries(extShown.filter((x) => !x.archived && docPid(x) === undefined).reduce<Record<string, ExtCard[]>>((m, x) => { (m[x.project_id ?? 'none'] ??= []).push(x); return m; }, {}))
    .map(([k, rows], i) => ({ pid: -(100 + i), title: api.projects.find((pr) => pr._id === k)?.name ?? rows[0].project_name ?? 'Taskmandu project', rows }));
  const pids = [...new Set([...inWeek.map((t) => t.pid), ...extra, ...Object.keys(extByPid).map(Number)])].filter((x) => x !== adhocId);
  const backlog = doc.tasks.filter((t) => shown(ctx, t) === 'backlog' && !p.tids.includes(t.id) && t.pid !== adhocId);
  const freeTm = api.projects.filter((x) => !doc.projects.some((pr) => pr.taskmandu_project_id === x._id));
  const addTmProject = (tmId: string) => { const tm = api.projects.find((x) => x._id === tmId); if (!tm) return; const id = doc.nid;
    api.update((d) => { d.projects.push({ id: d.nid++, taskmandu_project_id: tm._id, name: tm.name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }); }); setExtra((l) => [...l, id]); };
  const addable = doc.projects.filter((x) => x.id !== adhocId && !pids.includes(x.id));
  const people = Object.values(cap?.people ?? {}).filter((c) => c.weekly_hours > 0).sort((a, b) => b.used_hours - a.used_hours);
  const warns = [...R.warnings, ...capacityWarnings(cap, ctx.people.map((s) => s.id).filter((i) => R.staff[i]?.t.length))];

  const row = (t: Task, showProject = false) => {
    const who = ctx.people.find((s) => s.id === t.who);
    return <div key={t.id} className="min-w-0 border-t border-slate-100 py-3 first:border-t-0">
      <div className="flex min-w-0 flex-col items-stretch gap-2 rounded-xl bg-slate-50/70 p-2.5 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:bg-transparent sm:p-0">
        <button type="button" className="min-w-0 max-w-[26rem] truncate text-left font-medium text-slate-900 hover:text-indigo-700" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id}>{t.title || 'Untitled'}</button>
        <StagePill ctx={ctx} t={t} /><LabelBadge t={t} plan={p} />
        {showProject && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{doc.projects.find((x) => x.id === t.pid)?.name ?? 'Project'}</span>}
        <span className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto sm:justify-end">
          <PersonPicker api={api} ctx={ctx} value={t.who} label={`Owner of ${t.title}`} from={t.due} strict onChange={(v) => patchTask(t.id, (x) => { x.who = v; })} />
          <label className={`${muted} flex items-center gap-1`}>Hours<NumField aria-label={`Hours this week for ${t.title}`} step="0.5" className="w-20 !py-1" disabled={locked} value={planHours(p, t)} onCommit={(n) => edit((x) => { x.allocations ??= {}; x.allocations[String(t.id)] = n; })} /></label>
          <input type="date" aria-label={`Due date of ${t.title}`} className={`${inputCls} !py-1`} value={t.due} onChange={(e) => patchTask(t.id, (x) => { x.due = e.target.value; })} />
          {!locked && <><button type="button" className="text-xs text-indigo-700 underline" title="Move to the previous open week and shift the due date" onClick={() => move(t, -1)}>← Prev week</button>
            <button type="button" className="text-xs text-indigo-700 underline" title="Move to the next open week and shift the due date" onClick={() => move(t, 1)}>Next week →</button>
            <button type="button" className="text-xs text-slate-500 underline" title="Back to the project backlog" onClick={() => remove(t.id)}>Remove</button></>}
        </span></div>
      {!who && <p className="mt-1 text-xs text-amber-700">No owner yet</p>}
      {open === t.id && <TaskEditor api={api} ctx={ctx} task={t} send={send} busy={busy} />}
    </div>;
  };

  const extRow = (x: ExtCard) => { const s = STAGES.find((y) => y.key === extStage(x))!; const who = (x.assignee ?? '').split(',')[0]?.trim() || 'Unassigned';
    const local = doc.tasks.find((t) => t.tmid === x.task_id); const isOpen = !!local && open === local.id;
    const toggleExt = () => { if (local) { setOpen(isOpen ? null : local.id); return; } const id = linkExternal(api, ctx, x); if (id !== undefined) setOpen(id); };
    return <div key={x.task_id} className="-mx-2 rounded border-t border-dashed border-sky-200 bg-sky-50/50 px-2 py-2">
     <div className="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" className="min-w-0 max-w-[26rem] truncate text-left font-medium text-slate-900 hover:text-indigo-700" onClick={toggleExt} aria-expanded={isOpen} title="Open to view and edit">{x.title}</button>
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800" title="Open in Taskmandu, not part of this plan yet">In Taskmandu, not in plan</span>
      <span className="ml-auto flex flex-wrap items-center gap-3"><span className={muted}>{who}</span><span className={muted}>{x.hours ? hr(x.hours) : 'no estimate'}</span><span className={muted}>{x.due ? dn(x.due) : ''}</span>
        {!locked && <button type="button" className="text-xs font-semibold text-indigo-700 underline" title="Link it into this week's plan (never created again)" onClick={() => addExternal(api, ctx, p, [x])}>+ Add to plan</button>}</span></div>
     {isOpen && local && <div>{x.url && <p className={`${muted} mt-1`}><a href={x.url} target="_blank" rel="noreferrer" className="underline hover:text-indigo-700">Open in Taskmandu ↗</a></p>}<TaskEditor api={api} ctx={ctx} task={local} send={send} busy={busy} /></div>}</div>; };

  const healthOf = (ts: Task[], ex: ExtCard[]) => { const h: Record<string, number> = {}; ts.forEach((t) => { const k = stage(ctx, t); const kk = k === 'cancelled' ? 'unpushed' : k; h[kk] = (h[kk] || 0) + planHours(p, t); }); ex.forEach((x) => { h.ext = (h.ext || 0) + (x.hours || 0); }); return h; };
  // --- Team view: every person with what they carry this week and the hours it adds up to ---
  const nameKey = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
  const staffOfExt = (x: ExtCard) => { const names = (x.assignee ?? '').split(',').map(nameKey).filter(Boolean); return ctx.people.find((st) => names.includes(nameKey(st.name))); };
  const teamCard = (key: string, title: string, mine: Task[], theirExt: ExtCard[], capRow?: (typeof people)[number]) => {
    const visible = mine.filter(planOk);
    const visibleExt = theirExt.filter(extOk);
    const planned = mine.reduce((a, t) => a + planHours(p, t), 0); const extH = theirExt.reduce((a, x) => a + (x.hours || 0), 0);
    const total = planned + extH; const count = mine.length + theirExt.length; const target = capRow?.target_hours ?? 0;
    const over = target > 0 && total > target + 0.001; const hidden = count - visible.length - visibleExt.length;
    return <Card key={key}>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><div><h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className={muted}>{count} task{count === 1 ? '' : 's'} this week{extH > 0 ? ` (${theirExt.length} only in Taskmandu)` : ''}</p></div>
        <div className="text-right"><div className={`text-lg font-semibold tabular-nums ${over ? 'text-amber-700' : 'text-slate-900'}`}>{hr(total)}{target > 0 && <span className="text-sm font-normal text-slate-500"> / {hr(target)}</span>}</div>
          {target > 0 && <p className={`text-xs ${over ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>{over ? `${hr(total - target)} over, warning only` : `${hr(target - total)} free`}</p>}</div></div>
      <HealthBar hours={healthOf(mine, theirExt)} cap={target > 0 ? target : undefined} />
      {key !== 'none' && <PersonMoney ctx={ctx} staffId={key} plan={p} ym={weekMonth(p)} targetHours={target > 0 ? target : undefined} />}
      {capRow && capRow.leave_hours > 0 && <p className="mt-1 text-xs text-amber-700">On leave: {Math.round(capRow.leave_hours / 6 * 10) / 10} day(s), {hr(capRow.leave_hours)} off. Capacity {hr(capRow.weekly_hours)} → {hr(capRow.paid_hours)}.</p>}
      {visible.map((t) => row(t, true))}
      {visibleExt.map(extRow)}
      {count === 0 && <p className={`${muted} mt-2`}>Nothing planned this week.</p>}
      {count > 0 && !visible.length && !visibleExt.length && <p className={`${muted} mt-2`}>{hidden} task{hidden === 1 ? ' is' : 's are'} hidden by the status filter.</p>}
      {(visible.length > 0 || visibleExt.length > 0) && hidden > 0 && <p className={`${muted} mt-2 border-t border-slate-100 pt-2`}>{hidden} more hidden by the status filter.</p>}
    </Card>;
  };
  const teamView = () => {
    const live = inWeek.filter((t) => t.pid !== undefined);
    const cards = ctx.people.map((st) => ({ st, mine: live.filter((t) => t.who === st.id), ext: weekExt.filter((x) => staffOfExt(x)?.id === st.id), cap: people.find((c) => c.id === st.id) }))
      .filter((r) => r.mine.length || r.ext.length || (r.cap && r.cap.weekly_hours > 0))
      .sort((a, b) => (b.mine.reduce((n, t) => n + planHours(p, t), 0) + b.ext.reduce((n, x) => n + (x.hours || 0), 0)) - (a.mine.reduce((n, t) => n + planHours(p, t), 0) + a.ext.reduce((n, x) => n + (x.hours || 0), 0)));
    const none = live.filter((t) => !ctx.people.some((st) => st.id === t.who)); const noneExt = weekExt.filter((x) => !staffOfExt(x));
    const cp = cards.map((r) => r.cap).filter(Boolean) as typeof people; const tw = cp.reduce((a, c) => a + c.weekly_hours, 0); const tl = cp.reduce((a, c) => a + c.leave_hours, 0); const tp = cp.reduce((a, c) => a + c.paid_hours, 0);
    return <>{tw > 0 && <Card><p className="text-sm"><b>Team capacity this week: {hr(tp)}</b> <span className={muted}>({hr(tw)} standard{tl > 0 ? `, minus ${hr(tl)} leave` : ''})</span></p></Card>}
      {cards.map((r) => teamCard(r.st.id, r.st.name, r.mine, r.ext, r.cap))}
      {(none.length > 0 || noneExt.length > 0) && teamCard('none', 'Unassigned', none, noneExt)}
      {!cards.length && !none.length && !noneExt.length && <Card><p className="text-sm text-slate-600">No tasks in this week yet.</p></Card>}</>;
  };

  const card = (pid: number, title: string, adhoc = false, extRows: ExtCard[] = []) => {
    const all = inWeek.filter((t) => t.pid === pid); const ts = all.filter((t) => planOk(t) && !isArchived(ctx, t)); const h = all.reduce((a, t) => a + planHours(p, t), 0);
    const done = all.filter((t) => stage(ctx, t) === 'done').length; const hidden = all.length - ts.length; const todo = all.filter((t) => stage(ctx, t) === 'unpushed').map((t) => t.id);
    const isShut = shut.includes(pid);
    return <Card key={pid}>
      <div className="flex min-w-0 flex-col items-start justify-between gap-2 sm:flex-row sm:items-center"><div className="min-w-0"><button type="button" className="mr-1.5 inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100" aria-expanded={!isShut} aria-label={`${isShut ? 'Expand' : 'Collapse'} ${title}`} onClick={() => toggle(pid)}><span className={`inline-block text-xs transition-transform ${isShut ? '' : 'rotate-90'}`}>▶</span></button><b className="text-sm">{title}</b><span className={`${muted} ml-2`}>{all.length} task{all.length === 1 ? '' : 's'} · {hr(h)} this week{done > 0 ? ` · ${done} completed` : ''}{extRows.length > 0 ? ` · ${extRows.length} more in Taskmandu, not planned` : ''}{todo.length < all.length - done && all.length > 0 ? ` · ${all.length - done - todo.length} in Taskmandu` : ''}</span>{all.length > 0 && done === all.length && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">All done ✓</span>}</div>
        {p.status === 'approved' && todo.length > 0 && !isShut && <button type="button" className={btnSecondary} disabled={busy} title="Only tasks not yet in Taskmandu" onClick={() => void send(todo, false)}>Send {todo.length} to Taskmandu</button>}
        {!locked && !adhoc && pid > 0 && !isShut && <div className="flex flex-wrap items-center gap-2"><AddTask api={api} ctx={ctx} pid={pid} plan={p} onPlanned={include} onDraft={onDraft} /></div>}</div>
      {!isShut && !adhoc && pid > 0 && <ProjectMoney api={api} ctx={ctx} pid={pid} plan={p} ym={weekMonth(p)} />}
      <HealthBar hours={healthOf(all, extRows)} compact={isShut} />
      {!isShut && ts.map((t) => row(t))}
      {!isShut && extRows.map(extRow)}
      {!isShut && !ts.length && !extRows.length && <p className={`${muted} mt-2`}>{all.length === 0 ? (adhoc ? 'Nothing ad-hoc this week.' : 'No tasks from this project yet. Add one, or pull from the backlog above.') : `${hidden} task${hidden === 1 ? ' is' : 's are'} hidden by the status filter.`}</p>}
      {!isShut && ts.length > 0 && hidden > 0 && <p className={`${muted} mt-2 border-t border-slate-100 pt-2`}>{hidden} more hidden by the status filter.</p>}
      {adhoc && !locked && !isShut && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <input aria-label="Ad-hoc task title" className={`${inputCls} min-w-[14rem] flex-1`} placeholder="Quick task: what is it? (Enter to add)" value={qa.title} onChange={(e) => setQa({ ...qa, title: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') quickAdd(); }} />
        <PersonPicker api={api} ctx={ctx} value={qa.who} label="Who" from={p.start} to={p.end} strict onChange={(v) => setQa({ ...qa, who: v })} />
        <label className={`${muted} flex items-center gap-1`}>Hours<NumField aria-label="Ad-hoc hours" step="0.5" className="w-20 !py-1" value={qa.h} onCommit={(n) => setQa((q) => ({ ...q, h: n }))} /></label>
        <button type="button" className={btnSecondary} disabled={!qa.title.trim()} onClick={quickAdd}>Add</button></div>}
    </Card>;
  };

  return <div className="mx-auto w-full min-w-0 space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={btnSecondary} disabled={idx <= 0} onClick={() => go({ v: 'week', id: plans[idx - 1].id })} aria-label="Previous week">‹</button>
      <select aria-label="Week" className={`${inputCls} min-w-0 flex-1 font-semibold sm:flex-none sm:min-w-64`} value={p.id} onChange={(e) => go({ v: 'week', id: +e.target.value })}>{plans.map((x) => <option key={x.id} value={x.id}>{x.name} · {dn(x.start)} – {dn(x.end)}</option>)}</select>
      <button type="button" className={btnSecondary} disabled={idx >= plans.length - 1} onClick={() => go({ v: 'week', id: plans[idx + 1].id })} aria-label="Next week">›</button>
      <Status p={p} /><span className={muted}>{R.tasks.length} tasks · {hr(R.h)} · {money(R.c)}{p.status !== 'draft' ? ` · ${k.d} of ${k.c} done` : ''}{weekExt.length ? ` · +${weekExt.length} in Taskmandu, not planned` : ''}</span>
      <span className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
        <button type="button" className={btnSecondary} onClick={newWeek}>+ New week</button>
        <button type="button" className={btnSecondary} onClick={() => go({ v: 'edit', id: p.id })} title="Dates, notes, leave, meeting and QA hours, change log">Week settings</button>
        <button type="button" className={btnSecondary} onClick={() => go({ v: 'plans' })}>All weeks</button>
        {p.status === 'draft' && <button type="button" className={btnPrimary} onClick={() => void approvePlan(api, ctx, p, setErr)}>Approve week</button>}
        {p.status === 'approved' && <button type="button" className={btnPrimary} disabled={busy || !unsent.length} onClick={() => void send(unsent.map((t) => t.id), false)}>{busy ? 'Sending…' : unsent.length ? `Send ${unsent.length} to Taskmandu` : 'All sent to Taskmandu'}</button>}
        {p.status === 'approved' && <button type="button" className={btnSecondary} onClick={() => setClosing(p)}>Close week</button>}
      </span></div>
    <GoalBudgetLines people={ctx.people} />
    <div className="flex flex-wrap items-center gap-2">
      <input type="search" aria-label="Search this week's tasks" placeholder="Search tasks, people, projects…" className={`${inputCls} w-64 max-w-full`} value={q} onChange={(e) => setQ(e.target.value)} />
      <label className="flex items-center gap-1.5 text-xs text-slate-500">Sort<select aria-label="Sort tasks" className={`${inputCls} !py-1.5`} value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
        <option value="plan">Plan order</option><option value="due">Due date</option><option value="priority">Priority</option><option value="hours">Hours (most first)</option><option value="status">Status</option><option value="person">Person</option><option value="title">Title A–Z</option></select></label>
      {needle && <span className="text-xs text-amber-700">Search is on: hours and counts below cover matching tasks only.</span>}
      {(q || sortBy !== 'plan') && <button type="button" className="text-xs text-indigo-700 underline" onClick={() => { setQ(''); setSortBy('plan'); }}>Reset</button>}
    </div>
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Group this week by">
      <span className="mr-1 text-xs text-slate-500">View</span>
      {([['project', 'By project'], ['team', 'By team member']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}
        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${group === k ? 'bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-200 ring-offset-1' : 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200 hover:brightness-95'}`}>{label}</button>)}
    </div>
    <FilterChips
      chips={[...STAGES.map((st) => ({ key: st.key, label: st.label, cls: st.cls, on: st.on, count: inWeek.filter((t) => stage(ctx, t) === st.key).length })),
        { key: 'returned', label: 'Failed QA', cls: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200', on: 'bg-rose-600 text-white', count: inWeek.filter(isReturned).length + weekExt.filter((x) => x.review === 'CHANGES_REQUESTED').length },
        { key: 'ext', label: 'In Taskmandu only', cls: 'bg-sky-50 text-sky-800 ring-1 ring-sky-300', on: 'bg-sky-600 text-white', count: weekExt.length }]}
      selected={selected} onToggle={toggleSel} onReset={resetSel}
      hint="Showing all tasks. Pick a badge to filter." />
    {matched.length > 0 && !locked && <Warn tone="i">{matched.length} task{matched.length === 1 ? ' in this week already exists' : 's in this week already exist'} in Taskmandu (same title). They are not counted as unsent and will never be created twice. <button type="button" className="ml-1 font-semibold underline" disabled={busy} onClick={() => void send(matched.map((t) => t.id), false)}>Link {matched.length === 1 ? 'it' : 'them'} now</button></Warn>}
    {locked && <Warn>This week is closed and locked. Use the arrows to open another week.</Warn>}
    {msg && <Warn tone="i">{msg}</Warn>}
    {room && !locked && <RebalancePanel api={api} ctx={ctx} plan={p} onClose={() => setRoom(false)} setMsg={setRoomMsg} />}
    {roomMsg && <Warn tone="i">{roomMsg}</Warn>}
    {err && <Warn tone={err.startsWith('Approved') ? 'w' : 'r'}>{err}</Warn>}
    {warns.length > 0 && <details className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2"><summary className="cursor-pointer text-sm font-semibold text-amber-900">{warns.length} warning{warns.length === 1 ? '' : 's'} for this week</summary><div className="mt-2 space-y-1.5">{warns.slice(0, 12).map(([tone, w], i) => <Warn key={i} tone={tone}>{w}</Warn>)}{warns.length > 12 && <p className={muted}>and {warns.length - 12} more in Week settings.</p>}</div></details>}
    <div>
      <div className="grid min-w-0 grid-cols-1 gap-3 2xl:grid-cols-2 2xl:items-start">
        {<div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSecondary} onClick={() => go({ v: 'projects' })} title="Add or open a project in the Projects tab">+ Project</button>
          <label className={`${muted} flex items-center gap-1`}>Week label<select aria-label="Week label" className={`${inputCls} !py-1`} value={p.label ?? ''} disabled={locked} onChange={(e) => { const v = (e.target.value || undefined) as Label | undefined; api.update((d) => { const x = d.plans.find((y) => y.id === p.id); if (!x) return; const old = x.label; x.label = v; d.tasks.forEach((t) => { if (x.tids.includes(t.id) && (!t.label || t.label === old)) t.label = v; }); }); }}><option value="">No label (Regular)</option>{LABELS.map((k) => <option key={k.key} value={k.key}>{k.name}</option>)}</select></label>
          {!locked && <button type="button" className={btnSecondary} aria-expanded={room} onClick={() => setRoom(!room)} title="Keep every person within their weekly hours: Important first, started work stays, the rest moves to later weeks">Make room (40h)</button>}
          {!locked && <button type="button" className={btnSecondary} onClick={() => go({ v: 'weekpaste', plan: p.id })} title="Paste a whole weekly note: several projects with their tasks, added to this week">Paste weekly plan</button>}
          {!locked && <><button type="button" className={btnSecondary} onClick={() => { const all = [...pids, adhocId ?? -1]; setShut(shut.length >= all.length ? [] : all); }}>{shut.length >= pids.length + 1 ? 'Expand all' : 'Collapse all'}</button>
          <button type="button" className={btnSecondary} onClick={() => setPull(!pull)} aria-expanded={pull}>{pull ? 'Hide backlog' : `Pull from backlog (${backlog.length})`}</button>
          {(addable.length > 0 || freeTm.length > 0) && <select aria-label="Add a project to this week" className={inputCls} value="" onChange={(e) => { const v = e.target.value; if (!v) return; if (v.startsWith('tm:')) addTmProject(v.slice(3)); else setExtra([...extra, +v]); }}><option value="">+ Add a project to this week…</option>
            {addable.length > 0 && <optgroup label="In Plan manager">{addable.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
            {freeTm.length > 0 && <optgroup label="From Taskmandu (added automatically)">{freeTm.map((x) => <option key={x._id} value={`tm:${x._id}`}>{x.name}</option>)}</optgroup>}</select>}</>}</div>}
        {pull && <Card><p className={`${muted} mb-2`}>Tasks waiting in project backlogs. Add puts them in this week with their full estimate; change the hours after.</p>
          {backlog.length ? backlog.map((t) => <div key={t.id} className="flex flex-wrap items-center gap-2 border-t border-slate-100 py-1.5 text-sm"><span className="min-w-0 flex-1 truncate">{t.title || 'Untitled'} <span className={muted}>· {doc.projects.find((x) => x.id === t.pid)?.name} · {hr(hours(t))}</span></span><button type="button" className={btnSecondary} onClick={() => { include(t.id); if (!pids.includes(t.pid)) setExtra([...extra, t.pid]); }}>Add</button></div>) : <p className="text-sm text-slate-500">The backlog is empty.</p>}</Card>}
        {group === 'team' ? teamView() : <>
        {pids.map((pid) => card(pid, doc.projects.find((x) => x.id === pid)?.name ?? 'Project', false, extByPid[pid] ?? []))}
        {!pids.length && !extOnly.length && <Card><p className="text-sm text-slate-600">No project work in this week yet. Pull tasks from the backlog or add a project above.</p></Card>}
        {card(adhocId ?? -1, ADHOC, true)}
        {extOnly.map((g) => card(g.pid, g.title, false, g.rows))}</>}
      </div>
    </div>
    {closing && <CarryoverReview ctx={ctx} plan={closing} onCancel={() => setClosing(null)} onConfirm={(items, dues) => { const ids = closePlan(api, ctx, closing, items, dues); setClosing(null); if (ids.length) void send(ids, true); }} />}
  </div>;
}
