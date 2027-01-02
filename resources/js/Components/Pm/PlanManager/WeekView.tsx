import { useEffect, useState } from 'react';
import { Icon, btnPrimary, btnSecondary } from '../ui/kit';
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
import MasterDetail, { type Entry } from './MasterDetail';
import Menu from '../Operations/Menu';
import { Bar, Card, HealthBar, LabelBadge, NumField, StagePill, Warn, inputCls, muted, type Props, qaMenuItems } from './shared';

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
  /** The project or person being looked at; null shows the list on a phone. */
  const [pickP, setPickP] = useState<string | null>(null); const [pickT, setPickT] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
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
    const actions = [...qaMenuItems(t.tmid || ctx.matches?.[String(t.id)]?.task_id, stage(ctx, t) === 'review'), ...(locked ? [] : [{ label: 'Move to next week →', onSelect: () => move(t, 1) }, { label: '← Move to previous week', onSelect: () => move(t, -1) }, { label: 'Remove from this week', onSelect: () => remove(t.id) }])];
    return <div key={t.id} className="pm-taskcard mt-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm sm:p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <button type="button" className="block w-full break-words text-left text-sm font-medium text-slate-900 hover:text-indigo-700" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id}>{t.title || 'Untitled'}</button>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <StagePill ctx={ctx} t={t} /><LabelBadge t={t} plan={p} />
            {showProject && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{doc.projects.find((x) => x.id === t.pid)?.name ?? 'Project'}</span>}
            {!who && <span className="text-xs text-amber-700">No owner yet</span>}
          </div>
        </div>
        {actions.length > 0 && <Menu label={`Actions for ${t.title || 'task'}`} items={actions} />}
      </div>
      <div className="mt-2 flex items-center gap-1.5 sm:flex-wrap sm:gap-2">
        <div className="min-w-0 flex-1 sm:w-52 sm:flex-none [&_input]:min-w-0 [&_select]:w-full [&_select]:min-w-0"><PersonPicker api={api} ctx={ctx} value={t.who} label={`Owner of ${t.title}`} from={t.due} strict onChange={(v) => patchTask(t.id, (x) => { x.who = v; })} /></div>
        <label className={`${muted} flex shrink-0 items-center gap-1.5`}><span className="sr-only sm:not-sr-only">Hours</span><NumField aria-label={`Hours this week for ${t.title}`} placeholder="Hrs" step="0.5" className="!w-14 !py-1.5 max-sm:!px-1.5 max-sm:text-center sm:!w-20" disabled={locked} value={planHours(p, t)} onCommit={(n) => edit((x) => { x.allocations ??= {}; x.allocations[String(t.id)] = n; })} /></label>
        <input type="date" aria-label={`Due date of ${t.title}`} className={`${inputCls} min-w-0 !py-1.5 max-sm:w-[8.5rem] max-sm:shrink-0 max-sm:!px-1.5`} value={t.due} onChange={(e) => patchTask(t.id, (x) => { x.due = e.target.value; })} />
      </div>
      {open === t.id && <TaskEditor api={api} ctx={ctx} task={t} send={send} busy={busy} />}
    </div>;
  };

  const extRow = (x: ExtCard) => { const s = STAGES.find((y) => y.key === extStage(x))!; const who = (x.assignee ?? '').split(',')[0]?.trim() || 'Unassigned';
    const local = doc.tasks.find((t) => t.tmid === x.task_id); const isOpen = !!local && open === local.id;
    const toggleExt = () => { if (local) { setOpen(isOpen ? null : local.id); return; } const id = linkExternal(api, ctx, x); if (id !== undefined) setOpen(id); };
    return <div key={x.task_id} className="pm-taskcard mt-2 rounded-xl border border-dashed border-sky-300 bg-sky-50/60 p-2.5 sm:p-3">
      <div className="flex items-start gap-2">
        <button type="button" className="block min-w-0 flex-1 break-words text-left text-sm font-medium text-slate-900 hover:text-indigo-700" onClick={toggleExt} aria-expanded={isOpen} title="Open to view and edit">{x.title}</button>
        {extStage(x) === 'review' && <Menu label={`Actions for ${x.title}`} items={qaMenuItems(x.task_id, true)} />}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800" title="Open in Taskmandu, not part of this plan yet">In Taskmandu, not in plan</span>
        <span className={muted}>{who} · {x.hours ? hr(x.hours) : 'no estimate'}{x.due ? ` · ${dn(x.due)}` : ''}</span>
        {!locked && <button type="button" className="ml-auto text-xs font-semibold text-indigo-700 underline" title="Link it into this week's plan (never created again)" onClick={() => addExternal(api, ctx, p, [x])}>+ Add to plan</button>}
      </div>
      {isOpen && local && <div>{x.url && <p className={`${muted} mt-1`}><a href={x.url} target="_blank" rel="noreferrer" className="underline hover:text-indigo-700">Open in Taskmandu ↗</a></p>}<TaskEditor api={api} ctx={ctx} task={local} send={send} busy={busy} /></div>}</div>; };

  const healthOf = (ts: Task[], ex: ExtCard[]) => { const h: Record<string, number> = {}; ts.forEach((t) => { const k = stage(ctx, t); const kk = k === 'cancelled' ? 'unpushed' : k; h[kk] = (h[kk] || 0) + planHours(p, t); }); ex.forEach((x) => { h.ext = (h.ext || 0) + (x.hours || 0); }); return h; };
  // --- Team view: every person with what they carry this week and the hours it adds up to ---
  const nameKey = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
  const staffOfExt = (x: ExtCard) => { const names = (x.assignee ?? '').split(',').map(nameKey).filter(Boolean); return ctx.people.find((st) => names.includes(nameKey(st.name))); };
  const teamCard = (key: string, title: string, mine: Task[], theirExt: ExtCard[], capRow?: (typeof people)[number], full = true) => {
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
      {full && key !== 'none' && <PersonMoney collapsible ctx={ctx} staffId={key} plan={p} ym={weekMonth(p)} targetHours={target > 0 ? target : undefined} />}
      {capRow && capRow.leave_hours > 0 && <p className="mt-1 text-xs text-amber-700">On leave: {Math.round(capRow.leave_hours / 6 * 10) / 10} day(s), {hr(capRow.leave_hours)} off. Capacity {hr(capRow.weekly_hours)} → {hr(capRow.paid_hours)}.</p>}
      {visible.map((t) => row(t, true))}
      {visibleExt.map(extRow)}
      {count === 0 && <p className={`${muted} mt-2`}>Nothing planned this week.</p>}
      {count > 0 && !visible.length && !visibleExt.length && <p className={`${muted} mt-2`}>{hidden} task{hidden === 1 ? ' is' : 's are'} hidden by the status filter.</p>}
      {(visible.length > 0 || visibleExt.length > 0) && hidden > 0 && <p className={`${muted} mt-2 border-t border-slate-100 pt-2`}>{hidden} more hidden by the status filter.</p>}
    </Card>;
  };
  // Searching or filtering looks across everything, so it replaces the list and detail with one column.
  const across = !!needle || selected.length > 0;
  const hoursOf = (mine: Task[], ex: ExtCard[]) => mine.reduce((n, t) => n + planHours(p, t), 0) + ex.reduce((n, x) => n + (x.hours || 0), 0);
  const teamRows = () => {
    const live = inWeek.filter((t) => t.pid !== undefined);
    const rows = ctx.people.map((st) => ({ key: st.id, name: st.name, mine: live.filter((t) => t.who === st.id), ext: weekExt.filter((x) => staffOfExt(x)?.id === st.id), cap: people.find((c) => c.id === st.id) }))
      .filter((r) => r.mine.length || r.ext.length || (r.cap && r.cap.weekly_hours > 0))
      .sort((a, b) => hoursOf(b.mine, b.ext) - hoursOf(a.mine, a.ext));
    const none = live.filter((t) => !ctx.people.some((st) => st.id === t.who)); const noneExt = weekExt.filter((x) => !staffOfExt(x));
    if (none.length || noneExt.length) rows.push({ key: 'none', name: 'Unassigned', mine: none, ext: noneExt, cap: undefined });
    return rows;
  };
  const teamView = () => {
    const rows = teamRows();
    const cp = rows.map((r) => r.cap).filter(Boolean) as typeof people; const tw = cp.reduce((a, c) => a + c.weekly_hours, 0); const tl = cp.reduce((a, c) => a + c.leave_hours, 0); const tp = cp.reduce((a, c) => a + c.paid_hours, 0);
    const total = tw > 0 && <p className="text-sm"><b>Team capacity this week: {hr(tp)}</b> <span className={muted}>({hr(tw)} standard{tl > 0 ? `, minus ${hr(tl)} leave` : ''})</span></p>;
    if (!rows.length) return <Card><p className="text-sm text-slate-600">No tasks in this week yet.</p></Card>;
    if (across) return <div className="space-y-3">{rows.filter((r) => r.mine.some(planOk) || r.ext.some(extOk)).map((r) => teamCard(r.key, r.name, r.mine, r.ext, r.cap, false))}</div>;
    return <>{total}<MasterDetail heading="People" noun="people" value={pickT} onChange={setPickT}
      entries={rows.map((r) => { const h = hoursOf(r.mine, r.ext); const target = r.cap?.target_hours ?? 0; const n = r.mine.length + r.ext.length;
        return { key: r.key, title: r.name, meta: <span className={target > 0 && h > target + 0.001 ? 'font-semibold text-amber-700' : ''}>{hr(h)}{target > 0 ? ` / ${hr(target)}` : ''} · {n} task{n === 1 ? '' : 's'}</span>, extra: <HealthBar compact hours={healthOf(r.mine, r.ext)} cap={target > 0 ? target : undefined} /> }; })}
      detail={(key) => { const r = rows.find((x) => x.key === key)!; return teamCard(r.key, r.name, r.mine, r.ext, r.cap); }} /></>;
  };

  const card = (pid: number, title: string, adhoc = false, extRows: ExtCard[] = [], full = true) => {
    const all = inWeek.filter((t) => t.pid === pid); const ts = all.filter((t) => planOk(t) && !isArchived(ctx, t)); const h = all.reduce((a, t) => a + planHours(p, t), 0);
    const done = all.filter((t) => stage(ctx, t) === 'done').length; const hidden = all.length - ts.length; const todo = all.filter((t) => stage(ctx, t) === 'unpushed').map((t) => t.id);
    return <Card key={pid}>
      <h3 className="break-words text-base font-semibold text-slate-900">{title}</h3>
      <p className={muted}>{all.length} task{all.length === 1 ? '' : 's'} · {hr(h)} this week{done > 0 ? ` · ${done} completed` : ''}{extRows.length > 0 ? ` · ${extRows.length} more in Taskmandu, not planned` : ''}{todo.length < all.length - done && all.length > 0 ? ` · ${all.length - done - todo.length} in Taskmandu` : ''}{all.length > 0 && done === all.length && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">All done ✓</span>}</p>
      <HealthBar hours={healthOf(all, extRows)} />
      {full && !adhoc && pid > 0 && <ProjectMoney collapsible api={api} ctx={ctx} pid={pid} plan={p} ym={weekMonth(p)} />}
      <div className="mt-2 flex flex-wrap items-center gap-2 empty:hidden">
        {!locked && !adhoc && pid > 0 && <AddTask api={api} ctx={ctx} pid={pid} plan={p} onPlanned={include} onDraft={onDraft} />}
        {p.status === 'approved' && todo.length > 0 && <button type="button" className={btnSecondary} disabled={busy} title="Only tasks not yet in Taskmandu" onClick={() => void send(todo, false)}>Send {todo.length} to Taskmandu</button>}
      </div>
      <div className="mt-2">
        {ts.map((t) => row(t))}
        {extRows.filter(extOk).map(extRow)}
      </div>
      {!ts.length && !extRows.length && <p className={muted}>{all.length === 0 ? (adhoc ? 'Nothing ad-hoc this week.' : 'No tasks from this project yet. Add one, or pull from the backlog.') : `${hidden} task${hidden === 1 ? ' is' : 's are'} hidden by the status filter.`}</p>}
      {ts.length > 0 && hidden > 0 && <p className={`${muted} mt-2 border-t border-slate-100 pt-2`}>{hidden} more hidden by the status filter.</p>}
      {adhoc && !locked && <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:flex sm:flex-wrap sm:items-center">
        <input aria-label="Ad-hoc task title" className={`${inputCls} col-span-2 min-w-0 sm:min-w-[14rem] sm:flex-1`} placeholder="Quick task: what is it? (Enter to add)" value={qa.title} onChange={(e) => setQa({ ...qa, title: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') quickAdd(); }} />
        <div className="col-span-2 min-w-0 sm:w-48 [&_input]:min-w-0 [&_select]:w-full"><PersonPicker api={api} ctx={ctx} value={qa.who} label="Who" from={p.start} to={p.end} strict onChange={(v) => setQa({ ...qa, who: v })} /></div>
        <label className={`${muted} flex items-center gap-1.5`}>Hours<NumField aria-label="Ad-hoc hours" step="0.5" className="w-full !py-1.5 sm:w-20" value={qa.h} onCommit={(n) => setQa((q) => ({ ...q, h: n }))} /></label>
        <button type="button" className={btnSecondary} disabled={!qa.title.trim()} onClick={quickAdd}>Add</button></div>}
    </Card>;
  };

  const projects = [
    ...pids.map((pid) => ({ pid, title: projName(pid) || 'Project', adhoc: false, ext: extByPid[pid] ?? [] })),
    { pid: adhocId ?? -1, title: ADHOC, adhoc: true, ext: [] as ExtCard[] },
    ...extOnly.map((g) => ({ pid: g.pid, title: g.title, adhoc: false, ext: g.rows })),
  ];
  const entries: Entry[] = projects.map((pr) => { const all = inWeek.filter((t) => t.pid === pr.pid); const n = all.length + pr.ext.length;
    return { key: `p${pr.pid}`, title: pr.title, meta: `${n} task${n === 1 ? '' : 's'} · ${hr(hoursOf(all, pr.ext))}`, extra: <HealthBar compact hours={healthOf(all, pr.ext)} /> }; });
  const footer = !locked && <>
    {(addable.length > 0 || freeTm.length > 0) && <select aria-label="Add a project to this week" className={`${inputCls} w-full`} value="" onChange={(e) => { const v = e.target.value; if (!v) return; if (v.startsWith('tm:')) { const nid = doc.nid; addTmProject(v.slice(3)); setPickP(`p${nid}`); } else { setExtra([...extra, +v]); setPickP(`p${v}`); } }}><option value="">+ Add a project to this week…</option>
      {addable.length > 0 && <optgroup label="In Plan manager">{addable.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
      {freeTm.length > 0 && <optgroup label="From Taskmandu (added automatically)">{freeTm.map((x) => <option key={x._id} value={`tm:${x._id}`}>{x.name}</option>)}</optgroup>}</select>}
    <button type="button" className={`${btnSecondary} w-full`} onClick={() => setPull(!pull)} aria-expanded={pull}>{pull ? 'Hide backlog' : `Pull from backlog (${backlog.length})`}</button>
    {pull && <div>{backlog.length ? backlog.map((t) => <div key={t.id} className="flex items-center gap-2 border-t border-slate-100 py-1.5 text-sm"><span className="min-w-0 flex-1 break-words">{t.title || 'Untitled'} <span className={muted}>· {projName(t.pid)} · {hr(hours(t))}</span></span><button type="button" className={btnSecondary} onClick={() => { include(t.id); if (!pids.includes(t.pid)) setExtra([...extra, t.pid]); }}>Add</button></div>) : <p className="text-sm text-slate-500">The backlog is empty.</p>}</div>}
  </>;
  const projectView = () => {
    if (!across) return <MasterDetail heading="Projects" noun="projects" entries={entries} value={pickP} onChange={setPickP} footer={footer}
      detail={(key) => { const pr = projects.find((x) => `p${x.pid}` === key)!; return card(pr.pid, pr.title, pr.adhoc, pr.ext); }} />;
    const hit = projects.filter((pr) => inWeek.some((t) => t.pid === pr.pid && planOk(t)) || pr.ext.some(extOk));
    return <div className="space-y-3">{hit.map((pr) => card(pr.pid, pr.title, pr.adhoc, pr.ext, false))}{!hit.length && <Card><p className="text-sm text-slate-600">No task in this week matches.</p></Card>}</div>;
  };

  // A phone or tablet gives an opened project or person the whole screen: the week's totals and tools stay with the list.
  const inside = !across && (group === 'project' ? entries.some((e) => e.key === pickP) : teamRows().some((r) => r.key === pickT));
  const away = inside ? 'hidden lg:block' : '';
  const done = R.tasks.filter((t) => stage(ctx, t) === 'done').length;
  const menu = [
    { label: '+ New week', onSelect: newWeek },
    { label: 'Week settings', onSelect: () => go({ v: 'edit', id: p.id }) },
    { label: 'All weeks', onSelect: () => go({ v: 'plans' }) },
    { label: 'New or open project', onSelect: () => go({ v: 'projects' }) },
    ...(!locked ? [{ label: 'Paste weekly plan', onSelect: () => go({ v: 'weekpaste', plan: p.id }) }, { label: room ? 'Close "Make room"' : 'Make room (40h)', onSelect: () => setRoom(!room) }] : []),
    ...(p.status === 'approved' ? [{ label: 'Close week', onSelect: () => setClosing(p) }] : []),
  ];

  return <div className="space-y-3">
    <div className={`${inside ? 'hidden lg:flex' : 'flex'} flex-wrap items-center gap-2`}>
      <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
        <button type="button" className={btnSecondary} disabled={idx <= 0} onClick={() => go({ v: 'week', id: plans[idx - 1].id })} aria-label="Previous week">‹</button>
        <select aria-label="Week" className={`${inputCls} min-w-0 flex-1 truncate font-semibold`} value={p.id} onChange={(e) => go({ v: 'week', id: +e.target.value })}>{plans.map((x) => <option key={x.id} value={x.id}>{x.name} · {dn(x.start)} – {dn(x.end)}</option>)}</select>
        <button type="button" className={btnSecondary} disabled={idx >= plans.length - 1} onClick={() => go({ v: 'week', id: plans[idx + 1].id })} aria-label="Next week">›</button>
      </div>
      <span className="hidden flex-1 sm:block" />
      {p.status === 'draft' && <button type="button" className={`${btnPrimary} flex-1 sm:flex-none`} onClick={() => void approvePlan(api, ctx, p, setErr)}>Approve week</button>}
      {p.status === 'approved' && <button type="button" className={`${btnPrimary} flex-1 sm:flex-none`} disabled={busy || !unsent.length} onClick={() => void send(unsent.map((t) => t.id), false)}>{busy ? 'Sending…' : unsent.length ? `Send ${unsent.length} to Taskmandu` : 'All sent to Taskmandu'}</button>}
      {p.status === 'closed' && <span className="flex-1 sm:flex-none" />}
      <Menu label="Week actions" items={menu} />
    </div>
    <div className={`pm-week ${away}`}><Card>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Status p={p} /><span className={muted}>{R.tasks.length} tasks · {hr(R.h)} · {money(R.c)}{p.status !== 'draft' ? ` · ${k.d} of ${k.c} done` : ''}{weekExt.length ? ` · +${weekExt.length} in Taskmandu, not planned` : ''}</span>
        <label className={`${muted} flex items-center gap-1.5 sm:ml-auto`}>Week label<select aria-label="Week label" className={`${inputCls} !py-1 text-xs`} value={p.label ?? ''} disabled={locked} onChange={(e) => { const v = (e.target.value || undefined) as Label | undefined; api.update((d) => { const x = d.plans.find((y) => y.id === p.id); if (!x) return; const old = x.label; x.label = v; d.tasks.forEach((t) => { if (x.tids.includes(t.id) && (!t.label || t.label === old)) t.label = v; }); }); }}><option value="">No label (Regular)</option>{LABELS.map((k) => <option key={k.key} value={k.key}>{k.name}</option>)}</select></label>
      </div>
      {R.tasks.length > 0 && <div className="mt-2"><Bar pct={done / R.tasks.length * 100} color="#059669" /></div>}
      <div className="mt-2 empty:hidden"><GoalBudgetLines people={ctx.people} /></div>
    </Card></div>
    <div className={`${inside ? 'hidden lg:flex' : 'flex'} flex-wrap items-center gap-2`}>
      <input type="search" aria-label="Search this week's tasks" placeholder="Search tasks, people, projects…" className={`${inputCls} w-full min-w-0 sm:w-auto sm:flex-1`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 sm:flex-none" role="group" aria-label="Group this week by">
        {([['project', 'By project'], ['team', 'By person']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}
          className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${group === k ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{label}</button>)}
      </div>
      {(() => { const n = selected.length + (sortBy !== 'plan' ? 1 : 0); return <button type="button" className={`${btnSecondary} ml-auto shrink-0 sm:ml-0`} aria-expanded={filtersOpen} aria-label={n ? `Filters (${n} on)` : 'Filters'} title="Filters" onClick={() => setFiltersOpen(!filtersOpen)}><Icon name="filter" className="h-4 w-4" />{n > 0 && <span className="text-xs font-bold tabular-nums">{n}</span>}</button>; })()}
    </div>
    {filtersOpen && <div className={away}><Card>
      <label className="mb-2 flex items-center gap-1.5 text-xs text-slate-500">Sort<select aria-label="Sort tasks" className={`${inputCls} !py-1.5`} value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
        <option value="plan">Plan order</option><option value="due">Due date</option><option value="priority">Priority</option><option value="hours">Hours (most first)</option><option value="status">Status</option><option value="person">Person</option><option value="title">Title A–Z</option></select></label>
      <FilterChips
        chips={[...STAGES.map((st) => ({ key: st.key, label: st.label, cls: st.cls, on: st.on, count: inWeek.filter((t) => stage(ctx, t) === st.key).length })),
          { key: 'returned', label: 'Failed QA', cls: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200', on: 'bg-rose-600 text-white', count: inWeek.filter(isReturned).length + weekExt.filter((x) => x.review === 'CHANGES_REQUESTED').length },
          { key: 'ext', label: 'In Taskmandu only', cls: 'bg-sky-50 text-sky-800 ring-1 ring-sky-300', on: 'bg-sky-600 text-white', count: weekExt.length }]}
        selected={selected} onToggle={toggleSel} onReset={resetSel}
        hint="Showing all tasks. Pick a badge to filter." />
    </Card></div>}
    {(needle || selected.length > 0) && <p className="text-xs text-amber-700">{needle ? 'Search is on: hours and counts cover matching tasks only. ' : 'A status filter is on. '}<button type="button" className="font-semibold underline" onClick={() => { setQ(''); setSortBy('plan'); resetSel(); }}>Clear</button></p>}
    {matched.length > 0 && !locked && <Warn tone="i">{matched.length} task{matched.length === 1 ? ' in this week already exists' : 's in this week already exist'} in Taskmandu (same title). They are not counted as unsent and will never be created twice. <button type="button" className="ml-1 font-semibold underline" disabled={busy} onClick={() => void send(matched.map((t) => t.id), false)}>Link {matched.length === 1 ? 'it' : 'them'} now</button></Warn>}
    {locked && <Warn>This week is closed and locked. Use the arrows to open another week.</Warn>}
    {msg && <Warn tone="i">{msg}</Warn>}
    {room && !locked && <RebalancePanel api={api} ctx={ctx} plan={p} onClose={() => setRoom(false)} setMsg={setRoomMsg} />}
    {roomMsg && <Warn tone="i">{roomMsg}</Warn>}
    {err && <Warn tone={err.startsWith('Approved') ? 'w' : 'r'}>{err}</Warn>}
    {warns.length > 0 && <details className={`rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 ${away}`}><summary className="cursor-pointer text-sm font-semibold text-amber-900">{warns.length} warning{warns.length === 1 ? '' : 's'} for this week</summary><div className="mt-2 space-y-1.5">{warns.slice(0, 12).map(([tone, w], i) => <Warn key={i} tone={tone}>{w}</Warn>)}{warns.length > 12 && <p className={muted}>and {warns.length - 12} more in Week settings.</p>}</div></details>}
    {group === 'team' ? teamView() : projectView()}
    {closing && <CarryoverReview ctx={ctx} plan={closing} onCancel={() => setClosing(null)} onConfirm={(items, dues) => { const ids = closePlan(api, ctx, closing, items, dues); setClosing(null); if (ids.length) void send(ids, true); }} />}
  </div>;
}
