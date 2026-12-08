import { approvePlan, closePlan, editPlan } from './planOps';
import ImportExisting from './ImportExisting';
import TaskEditor, { AddTask, useSend } from './TaskEditor';
import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { fetchCapacity, useCapacity } from '../../../lib/pmCapacity';
import { calcPlan, dn, hours, hr, isDone, money, planHours, shown, stage, STAGES, state, track, type Plan } from '../../../lib/pmPlan';
import { Bar, Card, ConfirmButton, H2, StatePill, Warn, inputCls, lbl, muted, type Props } from './shared';

const STATUS: Record<Plan['status'], [string, string]> = { draft: ['Draft', 'bg-slate-100 text-slate-700'], approved: ['Approved', 'bg-indigo-50 text-indigo-700'], closed: ['Closed', 'bg-slate-100 text-slate-500'] };
export const Status = ({ p }: { p: Plan }) => <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>;
const iso = (d: Date) => d.toISOString().slice(0, 10);
export function nextWeek(): { start: string; end: string } { const s = new Date(); s.setUTCDate(s.getUTCDate() + ((7 - s.getUTCDay()) % 7)); const e = new Date(s); e.setUTCDate(e.getUTCDate() + 5); return { start: iso(s), end: iso(e) }; }


type CarryItem = { task_id: number; remaining_hours: number; allocated_hours: number };
export function CarryoverReview({ ctx, plan, onCancel, onConfirm }: { ctx: Props['ctx']; plan: Plan; onCancel: () => void; onConfirm: (items: CarryItem[]) => void }) {
  const candidates = plan.tids.map((id) => ctx.doc.tasks.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t && state(ctx, t) === 'progress');
  const [values, setValues] = useState<Record<string, { selected: boolean; remaining: string; allocation: string }>>({});
  const [error, setError] = useState('');
  const set = (id: number, patch: Partial<{ selected: boolean; remaining: string; allocation: string }>) => setValues((old) => { const task = candidates.find((t) => t.id === id); const current = old[String(id)] ?? { selected: false, remaining: task?.remaining_hours ? String(task.remaining_hours) : '', allocation: '' }; return { ...old, [String(id)]: { ...current, ...patch } }; });
  const confirm = () => {
    const chosen = candidates.filter((t) => values[String(t.id)]?.selected);
    const invalid = chosen.find((t) => { const v = values[String(t.id)]; const remaining = Number(v.remaining), allocation = Number(v.allocation); return !v.remaining || !v.allocation || !Number.isFinite(remaining) || !Number.isFinite(allocation) || remaining <= 0 || allocation <= 0 || allocation > remaining; });
    if (invalid) { setError(`Enter valid remaining effort and next-week hours for "${invalid.title}". Weekly allocation must be positive and no greater than remaining effort.`); return; }
    onConfirm(chosen.map((t) => ({ task_id: t.id, remaining_hours: Number(values[String(t.id)].remaining), allocated_hours: Number(values[String(t.id)].allocation) })));
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-label="Review weekly carry-over">
    <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Close {plan.name} · Review carry-over</h2><p className={muted}>Only In Progress, In Review and Blocked tasks are candidates. Completed/Cancelled tasks are excluded. Backlog tasks stay in backlog unless added deliberately to a new plan.</p></div><button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button></div>
      {candidates.length ? <div className="mt-4 space-y-3">{candidates.map((t) => { const v = values[String(t.id)] ?? { selected: false, remaining: t.remaining_hours ? String(t.remaining_hours) : '', allocation: '' }; return <div key={t.id} className="rounded-xl border border-slate-200 p-3">
        <label className="flex items-start gap-2 text-sm font-semibold"><input type="checkbox" checked={v.selected} onChange={(e) => set(t.id, { selected: e.target.checked })} /><span>{t.title || 'Untitled'} <span className="font-normal text-slate-500">· {ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned'} · {state(ctx, t)}</span></span></label>
        <div className="mt-3 flex flex-wrap gap-3 pl-6"><label className={lbl}>Confirmed remaining effort (hours)<input type="number" min="0.5" step="0.5" className={`${inputCls} mt-1 block w-40`} value={v.remaining} placeholder="Re-estimate" onChange={(e) => set(t.id, { remaining: e.target.value, allocation: v.allocation || e.target.value })} /></label>
          <label className={lbl}>Allocate next week (hours)<input type="number" min="0.5" step="0.5" className={`${inputCls} mt-1 block w-40`} value={v.allocation} placeholder="Weekly hours" onChange={(e) => set(t.id, { allocation: e.target.value })} /></label>
          <p className={`${muted} max-w-xs self-end`}>Previous week allocation: {hr(plan.allocations?.[String(t.id)] ?? hours(t))}. Current remaining estimate: {t.remaining_hours ? hr(t.remaining_hours) : 'not confirmed'}. Previous allocation is not copied into the new week.</p></div>
      </div>; })}</div> : <Card className="mt-4"><p className="text-sm text-slate-600">No active tasks qualify for carry-over. Closing this plan will not create a new plan.</p></Card>}
      {error && <Warn tone="r">{error}</Warn>}
      <div className="mt-4 flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button><button type="button" className={btnPrimary} onClick={confirm}>Close plan{candidates.length ? ' & create next-week draft' : ''}</button></div>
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
  const close = (p: Plan, carry: { task_id: number; remaining_hours: number; allocated_hours: number }[]) => { closePlan(api, ctx, p, carry); setClosing(null); };
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">All weeks</h2><p className={muted}>A plan is the commitment for a period. Tasks live in their project, so unticking one only returns it to the backlog. Approve a plan to lock the baseline, then close it when the period ends.</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={btnSecondary} onClick={() => go({ v: 'requests' })}>+ Capture incoming work</button><button type="button" className={btnPrimary} onClick={() => { const w = nextWeek(); const id = doc.nid; api.update((d) => { d.plans.push({ id, name: 'New plan', start: w.start, end: w.end, notes: '', tids: [], base: [], status: 'draft' }); }); go({ v: 'edit', id }); }}>+ New plan</button></div></div>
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
          {p.status === 'approved' && <button type="button" className={btnSecondary} onClick={() => setClosing(p)}>Close & review carry-over</button>}
          <button type="button" className={btnPrimary} onClick={() => go({ v: 'edit', id: p.id })}>{p.status === 'closed' ? 'Open' : '+ Add / edit tasks'}</button>
          <ConfirmButton label="Delete" onConfirm={() => api.update((d) => { d.plans = d.plans.filter((x) => x.id !== p.id); })} /></div></div></Card>; })}
    {closing && <CarryoverReview ctx={ctx} plan={closing} onCancel={() => setClosing(null)} onConfirm={(items) => close(closing, items)} />}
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
