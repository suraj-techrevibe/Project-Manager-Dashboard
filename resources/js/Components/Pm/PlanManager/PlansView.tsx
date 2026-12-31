import { approvePlan, carryPeriod, carryTarget, closePlan, deletePlan, untouchedTasks, editPlan, reopenPlan, restoredDueIds, type CarryItem } from './planOps';
import { scheduleCarryDueDates } from '../../../lib/carryDueDates';
import ImportExisting from './ImportExisting';
import TaskEditor, { AddTask, useSend } from './TaskEditor';
import { useMemo, useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { fetchCapacity, useCapacity } from '../../../lib/pmCapacity';
import { calcPlan, localToday, nextOpenWeekStart, nextWeekStartAfter, weekEnd, dn, hours, hr, isDone, leaveIn, money, planHours, shown, stage, STAGES, state, track, type Plan } from '../../../lib/pmPlan';
import { Bar, Card, ConfirmButton, H2, StatePill, Warn, inputCls, lbl, muted, type Props } from './shared';

const STATUS: Record<Plan['status'], [string, string]> = { draft: ['Draft', 'bg-slate-100 text-slate-700'], approved: ['Approved', 'bg-indigo-50 text-indigo-700'], closed: ['Closed', 'bg-slate-100 text-slate-500'] };
export const Status = ({ p }: { p: Plan }) => <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>;
const iso = (d: Date) => d.toISOString().slice(0, 10);
export function nextWeek(plans: { start: string }[] = []): { start: string; end: string } { const start = nextOpenWeekStart(plans); return { start, end: weekEnd(start) }; }


type Row = { selected: boolean; remaining: string; allocation: string };
export function CarryoverReview({ ctx, plan, onCancel, onConfirm }: { ctx: Props['ctx']; plan: Plan; onCancel: () => void; onConfirm: (items: CarryItem[], dues: Record<number, string>) => void }) {
  const tasks = plan.tids.map((id) => ctx.doc.tasks.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t);
  const done = tasks.filter((t) => state(ctx, t) === 'done'), dropped = tasks.filter((t) => state(ctx, t) === 'cancelled'), archivedAlready = tasks.filter((t) => state(ctx, t) === 'archived');
  // Already planned in another open week: not carried again, so nothing is duplicated.
  const elsewhere = (id: number) => ctx.doc.plans.find((y) => y.id !== plan.id && y.status !== 'closed' && y.tids.includes(id));
  const finished = [...done, ...dropped, ...archivedAlready];
  const alreadyPlanned = tasks.filter((t) => !finished.includes(t) && !!elsewhere(t.id));
  const open = tasks.filter((t) => !finished.includes(t) && !alreadyPlanned.includes(t));
  const isReview = (t: (typeof tasks)[number]) => stage(ctx, t) === 'review';
  const init = (t: (typeof tasks)[number]): Row => { const prev = plan.allocations?.[String(t.id)] ?? hours(t); const actual = plan.actuals?.[String(t.id)] ?? 0; const rem = t.remaining_hours ?? Math.max(prev - actual, hours(t) - actual, 0.5); return isReview(t) ? { selected: true, remaining: '0', allocation: '0' } : { selected: true, remaining: String(Math.max(rem, 0.5)), allocation: String(Math.min(prev, Math.max(rem, 0.5))) }; };
  const [values, setValues] = useState<Record<string, Row>>(() => Object.fromEntries(open.map((t) => [String(t.id), init(t)])));
  const [error, setError] = useState('');
  const [auto, setAuto] = useState(true); const [edited, setEdited] = useState<Record<number, string>>({});
  const target = carryTarget(ctx.doc.plans, plan);
  const period = target ? { start: target.start, end: target.end } : carryPeriod(plan);
  const set = (id: number, patch: Partial<Row>) => setValues((old) => ({ ...old, [String(id)]: { ...old[String(id)], ...patch } }));
  const chosen = open.filter((t) => values[String(t.id)]?.selected);
  const items = (): CarryItem[] => chosen.map((t) => { const v = values[String(t.id)]; return isReview(t) ? { task_id: t.id, remaining_hours: 0, allocated_hours: 0, review: true } : { task_id: t.id, remaining_hours: Number(v.remaining) || 0, allocated_hours: Number(v.allocation) || 0 }; });
  const closedDays = useMemo(() => (ctx.cal?.days_off ?? []).filter((x) => x.office_closed), [ctx.cal]);
  const sched = useMemo(() => !auto ? {} : scheduleCarryDueDates({ carry: items(), tasks: ctx.doc.tasks, staff: ctx.people, planStart: period.start, planEnd: period.end, leave: (who, day) => closedDays.some((x) => x.start <= day && x.end >= day) || leaveIn(ctx, ctx.people.find((s) => s.id === who), day).length > 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [auto, values, ctx.doc.tasks, ctx.people, ctx.cal, period.start, period.end]);
  const finalDue = (id: number) => (edited[id] ?? sched[id]?.newDue ?? '');
  const confirm = () => {
    const bad = chosen.find((t) => { if (isReview(t)) return false; const v = values[String(t.id)]; const r = Number(v.remaining), a = Number(v.allocation); return !Number.isFinite(r) || !Number.isFinite(a) || r <= 0 || a <= 0 || a > r; });
    if (bad) { setError(`Check the hours for "${bad.title}": next-week hours must be above 0 and not more than the remaining effort.`); return; }
    onConfirm(items(), auto ? Object.fromEntries(chosen.filter((t) => sched[t.id] || edited[t.id]).map((t) => [t.id, finalDue(t.id)]).filter(([, due]) => due)) : {});
  };
  const who = (t: (typeof tasks)[number]) => ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned';
  const pill = (t: (typeof tasks)[number]) => { const k = STAGES.find((s) => s.key === stage(ctx, t)); return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${k?.cls ?? ''}`}>{k?.label ?? state(ctx, t)}</span>; };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-label="Close week">
    <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Close {plan.name}</h2><p className={muted}>{target ? `Everything not finished is added to "${target.name}" (${dn(target.start)} – ${dn(target.end)}), the week you already made, with new due dates.` : 'Everything not finished moves to a new carry-over week automatically.'} Untick anything that should go back to the backlog instead. You can reopen this week afterwards.</p></div><button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button></div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-800">{done.length} done, will be archived</span><span className="rounded-full bg-indigo-50 px-2 py-1 text-indigo-800">{chosen.length} carried to {target ? target.name : 'next week'}</span>{archivedAlready.length > 0 && <span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-800">{archivedAlready.length} already archived</span>}{dropped.length > 0 && <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-600">{dropped.length} cancelled in Taskmandu, left out</span>}{alreadyPlanned.length > 0 && <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-800" title={alreadyPlanned.map((t) => `${t.title || 'Untitled'} → ${elsewhere(t.id)?.name}`).join('\n')}>{alreadyPlanned.length} already in another week, not duplicated</span>}</div>
      {open.length ? <div className="mt-4 space-y-2">{open.map((t) => { const v = values[String(t.id)]; const rv = isReview(t); return <div key={t.id} className={`rounded-xl border p-3 ${v.selected ? 'border-slate-200' : 'border-dashed border-slate-200 opacity-60'}`}>
        <label className="flex items-start gap-2 text-sm font-semibold"><input type="checkbox" checked={v.selected} onChange={(e) => set(t.id, { selected: e.target.checked })} /><span>{t.title || 'Untitled'} <span className="font-normal text-slate-500">· {who(t)}</span> {pill(t)}</span></label>
        {v.selected && (rv ? <p className={`${muted} pl-6`}>Waiting for verification. Carried with 0 hours and drops out once it is completed.</p> : <div className="mt-2 flex flex-wrap gap-3 pl-6"><label className={lbl}>Remaining (h)<input type="number" min="0.5" step="0.5" className={`${inputCls} mt-1 block w-28`} value={v.remaining} onChange={(e) => set(t.id, { remaining: e.target.value })} /></label><label className={lbl}>Next week (h)<input type="number" min="0.5" step="0.5" className={`${inputCls} mt-1 block w-28`} value={v.allocation} onChange={(e) => set(t.id, { allocation: e.target.value })} /></label><p className={`${muted} self-end`}>This week: {hr(plan.allocations?.[String(t.id)] ?? hours(t))}{plan.actuals?.[String(t.id)] != null ? ` · actual ${hr(plan.actuals[String(t.id)])}` : ''}</p></div>)}
      </div>; })}</div> : <Card className="mt-4"><p className="text-sm text-slate-600">Nothing left to carry over.</p></Card>}
      {open.length > 0 && <div className="mt-4 rounded-xl border border-slate-200 p-3">
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Set new due dates automatically</label>
        {auto && (() => { const rows = chosen.filter((t) => sched[t.id]); return rows.length ? <><p className={`${muted} mt-1`}>{target ? target.name : 'New week'} {dn(period.start)} – {dn(period.end)}. Overdue and undated tasks are lined up by priority and each owner's free hours (Saturdays, leave and closed days skipped). Tasks already due in the new week keep their date. Change any date below.</p>
          <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="text-slate-500"><th className="py-1 pr-2 font-medium">Task</th><th className="pr-2 font-medium">Owner</th><th className="pr-2 font-medium">Old due</th><th className="font-medium">New due</th></tr></thead><tbody>{rows.map((t) => { const r = sched[t.id]!; const due = finalDue(t.id); const fits = edited[t.id] ? due >= period.start && due <= period.end : r.fits; return <tr key={t.id} className={`border-t border-slate-100 ${fits ? '' : 'bg-amber-50'}`}><td className="py-1.5 pr-2 font-medium text-slate-800">{t.title || 'Untitled'}</td><td className="pr-2 text-slate-600">{who(t)}</td><td className="whitespace-nowrap pr-2 text-slate-500">{r.oldDue ? dn(r.oldDue) : 'No date'}</td><td className="whitespace-nowrap"><input type="date" aria-label={`New due date for ${t.title || 'task'}`} className={`${inputCls} w-36`} value={due} min={period.start} onChange={(e) => setEdited((old) => ({ ...old, [t.id]: e.target.value }))} />{!fits && <span className="ml-2 font-semibold text-amber-800">doesn't fit this week</span>}</td></tr>; })}</tbody></table></div></> : <p className={`${muted} mt-1`}>None of the carried tasks are overdue or undated, so every date stays as it is.</p>; })()}
      </div>}
      <p className={`${muted} mt-3`}>Review rule: In Review and Awaiting Review count as not finished until it is Completed in Taskmandu. Completed means done, even if QA is still open; QA has its own list on the Check-in page.</p>
      {error && <Warn tone="r">{error}</Warn>}
      <div className="mt-4 flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button><button type="button" className={btnPrimary} onClick={confirm}>Close week{chosen.length ? ` & carry over ${chosen.length}` : ''}</button></div>
    </div>
  </div>;
}

export function PlansView({ api, ctx, go }: Props) {
  const { doc } = ctx; const [err, setErr] = useState<string | null>(null);
  const { send, busy, msg } = useSend(api);
  const [showClosed, setShowClosed] = useState(false); const closedCount = doc.plans.filter((p) => p.status === 'closed').length;
  /** Tasks of a plan that are not in Taskmandu yet. */
  const unsentOf = (p: Plan) => ctx.doc.tasks.filter((t) => p.tids.includes(t.id) && !t.tmid && !t.imported && !['cancelled', 'archived'].includes(t.st) && stage(ctx, t) === 'unpushed');
  const approve = (p: Plan) => approvePlan(api, ctx, p, setErr);
  const [closing, setClosing] = useState<Plan | null>(null);
  const close = (p: Plan, carry: CarryItem[], dues: Record<number, string>) => { const ids = closePlan(api, ctx, p, carry, dues); setClosing(null); if (ids.length) void send(ids, true); };
  return <div className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">All weeks</h2><p className={muted}>A plan is the commitment for a period. Tasks live in their project, so unticking one only returns it to the backlog. Approve a plan to lock the baseline, then close it when the period ends.</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={btnSecondary} onClick={() => go({ v: 'requests' })}>+ Capture incoming work</button><button type="button" className={btnPrimary} onClick={() => { const w = nextWeek(doc.plans); const id = doc.nid; api.update((d) => { d.plans.push({ id, name: 'New plan', start: w.start, end: w.end, notes: '', tids: [], base: [], status: 'draft' }); }); go({ v: 'edit', id }); }}>+ New plan</button></div></div>
    {msg && <Warn tone="i">{msg}</Warn>}
    {err && <Warn tone={err.startsWith('Approved') ? 'w' : 'r'}>{err}</Warn>}
    {closedCount > 0 && <button type="button" className="text-xs font-medium text-indigo-700 underline" onClick={() => setShowClosed(!showClosed)}>{showClosed ? 'Hide' : 'Show'} {closedCount} closed week{closedCount === 1 ? '' : 's'}</button>}
    {doc.plans.filter((p) => showClosed || p.status !== 'closed').map((p) => { const R = calcPlan(ctx, p), k = track(ctx, p);
      return <Card key={p.id}><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><b className="text-base">{p.name}</b> <Status p={p} />
        <p className={muted}>{dn(p.start)} – {dn(p.end)} · {R.tasks.length} tasks · {hr(R.h)} · {money(R.c)}{R.warnings.length ? ` · ${R.warnings.length} warnings` : ''}{p.status !== 'draft' ? ` · ${k.d} of ${k.c} done` : ''}{p.status === 'closed' ? ` · carry-over ${k.carry}` : ''}</p>
        {p.status !== 'draft' && k.c > 0 && <div className="mt-1.5 w-64"><Bar pct={k.d / k.c * 100} color="#16a34a" /></div>}
        <div className="mt-1.5 flex flex-wrap gap-1.5">{STAGES.map((s) => { const n = R.tasks.filter((t) => stage(ctx, t) === s.key).length; return n ? <span key={s.key} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>{s.label} {n}</span> : null; })}</div></div>
        <div className="flex flex-wrap gap-2">{p.status === 'draft' && <button type="button" className={btnSecondary} onClick={() => approve(p)}>Approve plan</button>}
          {p.status === 'approved' && (() => { const n = unsentOf(p).length; return <button type="button" className={btnPrimary} disabled={busy || !n} title="Creates every task of this plan, with its subtasks, in Taskmandu" onClick={() => void send(unsentOf(p).map((t) => t.id), false)}>{busy ? 'Sending…' : n ? `Send ${n} to Taskmandu` : 'All sent to Taskmandu'}</button>; })()}
          {p.status === 'approved' && <button type="button" className={btnSecondary} onClick={() => setClosing(p)}>Close week</button>}
          {p.status === 'closed' && p.closeUndo && <ConfirmButton label="Reopen week" onConfirm={() => { const ids = restoredDueIds(ctx, p); setErr(`Approved: ${reopenPlan(api, ctx, p)}`); if (ids.length) void send(ids, true); }} />}
          <button type="button" className={btnPrimary} onClick={() => go({ v: 'edit', id: p.id })}>{p.status === 'closed' ? 'View' : '+ Add / edit tasks'}</button>
          {untouchedTasks(ctx.doc, p).length > 0 && <ConfirmButton label={`Delete week + ${untouchedTasks(ctx.doc, p).length} tasks`} sure={`Sure? Deletes ${untouchedTasks(ctx.doc, p).length} untouched tasks too`} onConfirm={() => deletePlan(api, p, true)} />}
          <ConfirmButton label={untouchedTasks(ctx.doc, p).length > 0 ? 'Delete week only' : 'Delete'} onConfirm={() => deletePlan(api, p, false)} /></div></div></Card>; })}
    {closing && <CarryoverReview ctx={ctx} plan={closing} onCancel={() => setClosing(null)} onConfirm={(items, dues) => close(closing, items, dues)} />}
    {!doc.plans.length && <Card><p className="text-sm text-slate-500">No plans yet.</p></Card>}
  </div>;
}

export function PlanEdit({ api, ctx, go, id }: Props & { id: number }) {
  const p = ctx.doc.plans.find((x) => x.id === id); const [nb, setNb] = useState(true); const [open, setOpen] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<number[]>([]); const onDraft = (taskId: number, on: boolean) => setDrafts((l) => (on ? [...l, taskId] : l.filter((x) => x !== taskId)));
  const { send, busy, msg } = useSend(api);
  const { cap: reqCap } = useCapacity(ctx, p?.start, p?.end);
  if (!p) return <Warn>This plan no longer exists.</Warn>;
  const hasAdj = Object.values(p.availabilityAdjustments ?? {}).some((v) => v) || Object.values(p.overhead ?? {}).some((r) => Object.values(r).some((v) => v));
  const reqItems = Object.values(reqCap?.people ?? {}).flatMap((c) => c.items.filter((i) => i.source === 'request').map((i) => ({ ...i, who: c.name })));
  const edit = (fn: (x: Plan) => void) => editPlan(api, id, fn);
  const R = calcPlan(ctx, p);
  const include = (taskId: number) => edit((x) => { if (!x.tids.includes(taskId)) x.tids.push(taskId); x.allocations ??= {}; const t = ctx.doc.tasks.find((y) => y.id === taskId); if (t) x.allocations[String(taskId)] ??= hours(t); });
  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-2"><h2 className="text-base font-semibold text-slate-900">Edit plan <Status p={p} /></h2><button type="button" className={btnSecondary} onClick={() => go({ v: 'week', id })}>‹ Back to the week</button></div>
    {p.status === 'closed' && <Warn>This plan is closed, so its tasks are locked. Start a new plan to pick from the backlog.</Warn>}
    {p.status === 'approved' && <Warn>This plan is approved. Changes to task membership, weekly allocations, actual hours and operational reservations are recorded against the original approved baseline.</Warn>}
    <Card><div className="flex flex-wrap gap-3"><label className={lbl}>Name<input className={`${inputCls} mt-1 block w-64`} value={p.name} disabled={p.status === 'closed'} onChange={(e) => edit((x) => { x.name = e.target.value; })} /></label>
      <label className={lbl}>Start<input type="date" className={`${inputCls} mt-1 block`} value={p.start} disabled={p.status !== 'draft'} onChange={(e) => edit((x) => { x.start = e.target.value; })} /></label>
      <label className={lbl}>End<input type="date" className={`${inputCls} mt-1 block`} value={p.end} disabled={p.status !== 'draft'} onChange={(e) => edit((x) => { x.end = e.target.value; })} /></label></div>
      <label className={`${lbl} mt-3`}>Notes<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={p.notes} disabled={p.status === 'closed'} onChange={(e) => edit((x) => { x.notes = e.target.value; })} /></label></Card>
    {reqItems.length > 0 && <Card><H2>Approved requests in these dates</H2><p className={`${muted} mb-3`}>Work already approved under Requests. These hours are reserved and counted in everyone's free time, so don't add them again here. Change them under Requests.</p>
      <div className="space-y-1 text-sm">{reqItems.map((i) => <div key={i.id + i.who} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1"><span><b>{i.title}</b> · {i.who}</span><span className={muted}>{i.hours}h{i.due ? ` · due ${i.due}` : ''}</span></div>)}</div>
      <button type="button" className={`${btnSecondary} mt-2`} onClick={() => go({ v: 'requests' })}>Open Requests</button></Card>}
    <Card><div className="flex items-center justify-between"><H2>Tasks in this plan</H2><label className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={nb} onChange={(e) => setNb(e.target.checked)} />Backlog</label></div>
      <p className={`${muted} mb-2`}>{R.tasks.length} tasks · {hr(R.h)} · {money(R.c)}. Unticking only removes a task from this plan. It stays in its project as backlog.</p>
      {p.status !== 'closed' && <div className="mb-3"><AddTask api={api} ctx={ctx} plan={p} onPlanned={include} onDraft={onDraft} /></div>}
      {msg && <div className="mb-2"><Warn tone="i">{msg}</Warn></div>}
      {ctx.doc.projects.map((pr) => <div key={pr.id} className="mb-3"><b className="text-sm">{pr.name}</b>{p.status !== 'closed' && <span className="ml-2 inline-block"><ImportExisting api={api} ctx={ctx} pid={pr.id} planId={p.id} /></span>}{p.status !== 'closed' && <div className="my-2"><AddTask api={api} ctx={ctx} pid={pr.id} plan={p} onPlanned={include} onDraft={onDraft} /></div>}
        {ctx.doc.tasks.filter((t) => t.pid === pr.id && !drafts.includes(t.id) && (p.tids.includes(t.id) || (nb ? shown(ctx, t) === 'backlog' : false) || ['planned', 'progress'].includes(shown(ctx, t)))).map((t) => {
          const off = p.status === 'closed' || ((isDone(ctx, t) || ['cancelled', 'archived'].includes(state(ctx, t))) && !p.tids.includes(t.id));
          return <div key={t.id}><div className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-1.5 text-sm"><input type="checkbox" disabled={off} checked={p.tids.includes(t.id)} onChange={(e) => edit((x) => { x.tids = x.tids.filter((i) => i !== t.id); if (e.target.checked) { x.tids.push(t.id); x.allocations ??= {}; x.allocations[String(t.id)] ??= hours(t); } })} />
            <span className="min-w-0">{t.title || 'Untitled'}</span> <StatePill ctx={ctx} t={t} /><span className={muted}>· {ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned'} · project estimate {hr(hours(t))} · remaining {t.remaining_hours == null ? 'not confirmed' : hr(t.remaining_hours)} · due {dn(t.due)}</span>{p.tids.includes(t.id) && <label className={`${muted} ml-auto flex items-center gap-1`}>This week <input aria-label={`Weekly hours for ${t.title}`} type="number" min="0" step="0.5" className={`${inputCls} w-20 !py-1`} value={p.allocations?.[String(t.id)] ?? hours(t)} disabled={p.status === 'closed'} onChange={(e) => edit((x) => { x.allocations ??= {}; x.allocations[String(t.id)] = Math.max(0, Number(e.target.value) || 0); })} /></label>}{p.status !== 'draft' && p.tids.includes(t.id) && <label className={`${muted} flex items-center gap-1`}>Actual <input aria-label={`Actual hours for ${t.title}`} type="number" min="0" step="0.5" className={`${inputCls} w-20 !py-1`} value={p.actuals?.[String(t.id)] ?? ''} disabled={p.status === 'closed'} onChange={(e) => edit((x) => { x.actuals ??= {}; x.actuals[String(t.id)] = Math.max(0, Number(e.target.value) || 0); })} /></label>}{p.status !== 'closed' && <button type="button" className={`text-xs text-indigo-700 underline ${p.tids.includes(t.id) ? '' : 'ml-auto'}`} aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Close' : 'Edit task'}</button>}</div>
            {open === t.id && p.status !== 'closed' && <TaskEditor api={api} ctx={ctx} task={t} send={send} busy={busy} />}</div>; })}
        {!ctx.doc.tasks.some((t) => t.pid === pr.id) && <p className={muted}>No tasks yet</p>}</div>)}
      {!ctx.doc.projects.length && <p className={muted}>Add a project first.</p>}</Card>
    {R.warnings.length > 0 && <details className="rounded-xl border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-slate-700">{R.warnings.length} warnings</summary><div className="mt-2 space-y-1.5">{R.warnings.map(([tone, w], i) => <Warn key={i} tone={tone}>{w}</Warn>)}</div></details>}
    <details className="rounded-xl border border-slate-200 bg-white p-3" open={hasAdj}>
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">Leave, holidays and non-task hours (optional)</summary>
      <p className={`${muted} mt-2`}>Skip this unless someone is away or spends time on meetings and QA this week. It only changes how much free time each person has for this plan.</p>
      <div className="mt-3 space-y-4">
    <Card><H2>Availability adjustments</H2><p className={`${muted} mb-3`}>Adjust a person's capacity for this plan only: positive hours reduce availability for leave/public holidays; negative hours add confirmed extra capacity or overtime.</p>
      <div className="space-y-2">{ctx.people.map((staff) => <div key={staff.id} className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2"><b className="w-36 text-sm">{staff.name}</b><label className={`${muted} flex items-center gap-2`}>Capacity adjustment (+ unavailable / − extra)<input aria-label={`${staff.name} capacity adjustment hours`} type="number" min="-200" step="0.5" className={`${inputCls} w-24 !py-1`} value={p.availabilityAdjustments?.[staff.id] ?? 0} disabled={p.status === 'closed'} onChange={(e) => edit((x) => { x.availabilityAdjustments ??= {}; x.availabilityAdjustments[staff.id] = Number(e.target.value) || 0; })} /></label></div>)}</div></Card>
    <Card><H2>Operational reservations</H2><p className={`${muted} mb-3`}>Record meetings, QA, coordination and other non-task work separately. These hours use the non-delivery portion of each person's paid capacity; they are not copied into task estimates or weekly task allocations.</p>
      <div className="space-y-3">{ctx.people.map((staff) => { const row = p.overhead?.[staff.id] ?? { meetings: 0, qa: 0, coordination: 0, other: 0 }; return <div key={staff.id} className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2"><b className="w-36 text-sm">{staff.name}</b>{([['meetings','Meetings'],['qa','QA'],['coordination','Coordination'],['other','Other']] as const).map(([key,label]) => <label key={key} className={`${muted} flex items-center gap-1`}>{label}<input aria-label={`${staff.name} ${label} hours`} type="number" min="0" step="0.5" className={`${inputCls} w-20 !py-1`} value={row[key]} disabled={p.status === 'closed'} onChange={(e) => edit((x) => { x.overhead ??= {}; x.overhead[staff.id] ??= { meetings: 0, qa: 0, coordination: 0, other: 0 }; x.overhead[staff.id][key] = Math.max(0, Number(e.target.value) || 0); })} /></label>)}</div>; })}</div></Card>
      </div>
    </details>
  </div>;
}
