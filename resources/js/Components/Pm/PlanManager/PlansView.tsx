import ImportExisting from './ImportExisting';
import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { PHASES, PHASE_COLOR, calcPlan, capacityOverloads, cost, dn, hours, hr, isDone, loadStatus, money, person, planCost, planHours, quote, rate, shown, state, track, type Plan } from '../../../lib/pmPlan';
import { setState as setTaskState, toBacklog } from './actions';
import { Bar, Card, ConfirmButton, H2, SentPill, Stat, StatePill, Table, Warn, dueText, inputCls, lbl, muted, td, th, type Props } from './shared';

const STATUS: Record<Plan['status'], [string, string]> = { draft: ['Draft', 'bg-slate-100 text-slate-700'], approved: ['Approved', 'bg-indigo-50 text-indigo-700'], closed: ['Closed', 'bg-slate-100 text-slate-500'] };
const Status = ({ p }: { p: Plan }) => <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>;
const iso = (d: Date) => d.toISOString().slice(0, 10);
function nextWeek(): { start: string; end: string } { const s = new Date(); s.setUTCDate(s.getUTCDate() + ((7 - s.getUTCDay()) % 7)); const e = new Date(s); e.setUTCDate(e.getUTCDate() + 5); return { start: iso(s), end: iso(e) }; }


type CarryItem = { task_id: number; remaining_hours: number; allocated_hours: number };
function CarryoverReview({ ctx, plan, onCancel, onConfirm }: { ctx: Props['ctx']; plan: Plan; onCancel: () => void; onConfirm: (items: CarryItem[]) => void }) {
  const candidates = plan.base.map((id) => ctx.doc.tasks.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t && state(ctx, t) === 'progress');
  const [values, setValues] = useState<Record<string, { selected: boolean; remaining: string; allocation: string }>>({});
  const [error, setError] = useState('');
  const set = (id: number, patch: Partial<{ selected: boolean; remaining: string; allocation: string }>) => setValues((old) => ({ ...old, [String(id)]: { selected: old[String(id)]?.selected ?? false, remaining: old[String(id)]?.remaining ?? '', allocation: old[String(id)]?.allocation ?? '', ...patch } }));
  const confirm = () => {
    const chosen = candidates.filter((t) => values[String(t.id)]?.selected);
    const invalid = chosen.find((t) => { const v = values[String(t.id)]; const remaining = Number(v.remaining), allocation = Number(v.allocation); return !v.remaining || !v.allocation || !Number.isFinite(remaining) || !Number.isFinite(allocation) || remaining <= 0 || allocation <= 0 || allocation > remaining; });
    if (invalid) { setError(`Enter valid remaining effort and next-week hours for "${invalid.title}". Weekly allocation must be positive and no greater than remaining effort.`); return; }
    onConfirm(chosen.map((t) => ({ task_id: t.id, remaining_hours: Number(values[String(t.id)].remaining), allocated_hours: Number(values[String(t.id)].allocation) })));
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-label="Review weekly carry-over">
    <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Close {plan.name} · Review carry-over</h2><p className={muted}>Only In Progress, In Review and Blocked tasks are candidates. Completed/Cancelled tasks are excluded. Backlog tasks stay in backlog unless added deliberately to a new plan.</p></div><button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button></div>
      {candidates.length ? <div className="mt-4 space-y-3">{candidates.map((t) => { const v = values[String(t.id)] ?? { selected: false, remaining: '', allocation: '' }; return <div key={t.id} className="rounded-xl border border-slate-200 p-3">
        <label className="flex items-start gap-2 text-sm font-semibold"><input type="checkbox" checked={v.selected} onChange={(e) => set(t.id, { selected: e.target.checked })} /><span>{t.title || 'Untitled'} <span className="font-normal text-slate-500">· {ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned'} · {state(ctx, t)}</span></span></label>
        <div className="mt-3 flex flex-wrap gap-3 pl-6"><label className={lbl}>Confirmed remaining effort (hours)<input type="number" min="0.5" step="0.5" className={`${inputCls} mt-1 block w-40`} value={v.remaining} placeholder="Re-estimate" onChange={(e) => set(t.id, { remaining: e.target.value, allocation: v.allocation || e.target.value })} /></label>
          <label className={lbl}>Allocate next week (hours)<input type="number" min="0.5" step="0.5" className={`${inputCls} mt-1 block w-40`} value={v.allocation} placeholder="Weekly hours" onChange={(e) => set(t.id, { allocation: e.target.value })} /></label>
          <p className={`${muted} max-w-xs self-end`}>Previous week allocation: {hr(plan.allocations?.[String(t.id)] ?? hours(t))}. This value is not copied into the new week.</p></div>
      </div>; })}</div> : <Card className="mt-4"><p className="text-sm text-slate-600">No active tasks qualify for carry-over. Closing this plan will not create a new plan.</p></Card>}
      {error && <Warn tone="r">{error}</Warn>}
      <div className="mt-4 flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button><button type="button" className={btnPrimary} onClick={confirm}>Close plan{candidates.length ? ' & create next-week draft' : ''}</button></div>
    </div>
  </div>;
}

export function PlansView({ api, ctx, go }: Props) {
  const { doc } = ctx; const [err, setErr] = useState<string | null>(null);
  const approve = (p: Plan) => { if (!p.tids.length) { setErr(`Tick at least one task in "${p.name}" before approving it.`); return; } const overloads = capacityOverloads(ctx, p); if (overloads.length) { setErr(`Cannot approve: ${overloads.map((x) => `${x.staff.name}: task load ${hr(x.hours)}/${hr(x.target)} productive hours; operational reservations ${hr(x.overhead)}/${hr(x.overheadAllowance)} hours`).join('; ')}. Reduce allocations or move work to another week.`); return; } setErr(null); api.update((d) => { const x = d.plans.find((y) => y.id === p.id)!; x.base = [...x.tids]; x.baseAllocations = { ...(x.allocations ?? {}) }; x.status = 'approved'; x.changes = []; }); };
  const [closing, setClosing] = useState<Plan | null>(null);
  const close = (p: Plan, carry: { task_id: number; remaining_hours: number; allocated_hours: number }[]) => { const sum = { ...track(ctx, p), carry: carry.length };
    api.update((d) => { const x = d.plans.find((y) => y.id === p.id)!; x.sum = sum; x.status = 'closed'; x.tids.forEach((id) => { const t = d.tasks.find((y) => y.id === id); if (!t) return; if (state(ctx, t) === 'done') t.st = 'archived'; else if (state(ctx, t) === 'progress' && !t.tmid) t.st = 'todo'; });
      if (carry.length) { const start = new Date(`${p.end}T00:00:00Z`); start.setUTCDate(start.getUTCDate() + 1); const end = new Date(start); end.setUTCDate(end.getUTCDate() + 6); const id = d.nid++; const allocations: Record<string, number> = {}; const remaining: Record<string, number> = {}; carry.forEach((v) => { allocations[String(v.task_id)] = v.allocated_hours; remaining[String(v.task_id)] = v.remaining_hours; });
        d.plans.push({ id, name: `Carry-over: ${p.name}`, start: start.toISOString().slice(0,10), end: end.toISOString().slice(0,10), notes: `Created from closed plan ${p.name}. Only confirmed remaining effort and next-week allocations are included.`, tids: carry.map((v) => v.task_id), base: [], status: 'draft', allocations, carryovers: carry.map((v) => ({ ...v, source_plan_id: p.id, source_actual_hours: p.actuals?.[String(v.task_id)] ?? null })) }); }
    }); setClosing(null); };
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Plans</h2><p className={muted}>A plan is the commitment for a period. Tasks live in their project, so unticking one only returns it to the backlog. Approve a plan to lock the baseline, then close it when the period ends.</p></div>
      <button type="button" className={btnPrimary} onClick={() => { const w = nextWeek(); const id = doc.nid; api.update((d) => { d.plans.push({ id: d.nid++, name: 'New plan', start: w.start, end: w.end, notes: '', tids: [], base: [], status: 'draft' }); }); go({ v: 'edit', id }); }}>+ New plan</button></div>
    {err && <Warn tone="r">{err}</Warn>}
    {doc.plans.map((p) => { const R = calcPlan(ctx, p), k = track(ctx, p);
      return <Card key={p.id}><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><b className="text-base">{p.name}</b> <Status p={p} />
        <p className={muted}>{dn(p.start)} – {dn(p.end)} · {R.tasks.length} tasks · {hr(R.h)} · {money(R.c)}{R.warnings.length ? ` · ${R.warnings.length} warnings` : ''}{p.status !== 'draft' ? ` · ${k.d} of ${k.c} done` : ''}{p.status === 'closed' ? ` · carry-over ${k.carry}` : ''}</p>
        {p.status !== 'draft' && k.c > 0 && <div className="mt-1.5 w-64"><Bar pct={k.d / k.c * 100} color="#16a34a" /></div>}</div>
        <div className="flex flex-wrap gap-2">{p.status === 'draft' && <button type="button" className={btnPrimary} onClick={() => approve(p)}>Approve plan</button>}
          {p.status === 'approved' && <button type="button" className={btnSecondary} onClick={() => setClosing(p)}>Close & review carry-over</button>}
          <button type="button" className={btnSecondary} onClick={() => go({ v: 'report', id: p.id })}>View report</button><button type="button" className={btnSecondary} onClick={() => go({ v: 'edit', id: p.id })}>Edit</button>
          <ConfirmButton label="Delete" onConfirm={() => api.update((d) => { d.plans = d.plans.filter((x) => x.id !== p.id); })} /></div></div></Card>; })}
    {closing && <CarryoverReview ctx={ctx} plan={closing} onCancel={() => setClosing(null)} onConfirm={(items) => close(closing, items)} />}
    {!doc.plans.length && <Card><p className="text-sm text-slate-500">No plans yet.</p></Card>}
  </div>;
}

export function PlanEdit({ api, ctx, go, id }: Props & { id: number }) {
  const p = ctx.doc.plans.find((x) => x.id === id); const [nb, setNb] = useState(true);
  if (!p) return <Warn>This plan no longer exists.</Warn>;
  const edit = (fn: (x: Plan) => void) => api.update((d) => { const x = d.plans.find((y) => y.id === id); if (!x) return; const beforeIds = [...x.tids], beforeHours = { ...(x.allocations ?? {}) }, beforeActuals = { ...(x.actuals ?? {}) }, beforeOverhead = JSON.parse(JSON.stringify(x.overhead ?? {})); fn(x); if (x.status !== 'approved') return; x.changes ??= []; const stamp = new Date().toISOString(); const all = new Set([...beforeIds, ...x.tids]); all.forEach((taskId) => { const was = beforeIds.includes(taskId), now = x.tids.includes(taskId), task = d.tasks.find((t) => t.id === taskId), estimate = task ? hours(task) : 0; if (was !== now) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'included', from: was, to: now, reason: 'Approved weekly plan scope changed' }); const from = beforeHours[String(taskId)] ?? (was ? estimate : 0); const to = x.allocations?.[String(taskId)] ?? (now ? estimate : 0); if (from !== to && (was || now)) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'hours', from, to, reason: 'Approved weekly allocation changed' }); const oldActual = beforeActuals[String(taskId)] ?? 0, newActual = x.actuals?.[String(taskId)] ?? 0; if (oldActual !== newActual) x.changes!.push({ id: d.nid++, at: stamp, task_id: taskId, field: 'actual', from: oldActual, to: newActual, reason: 'Weekly actual hours updated' }); }); const staffIds = new Set([...Object.keys(beforeOverhead), ...Object.keys(x.overhead ?? {})]); staffIds.forEach((staffId) => { const oldRow = beforeOverhead[staffId] ?? {}, newRow = x.overhead?.[staffId] ?? {}; (['meetings','qa','coordination','other'] as const).forEach((key) => { const from = Number(oldRow[key] ?? 0), to = Number(newRow[key] ?? 0); if (from !== to) x.changes!.push({ id: d.nid++, at: stamp, task_id: 0, staff_id: staffId, field: 'overhead', from, to, reason: `Operational ${key} reservation changed` }); }); }); });
  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-2"><h2 className="text-base font-semibold text-slate-900">Edit plan <Status p={p} /></h2><button type="button" className={btnSecondary} onClick={() => go({ v: 'plans' })}>‹ Plans</button></div>
    {p.status === 'closed' && <Warn>This plan is closed, so its tasks are locked. Start a new plan to pick from the backlog.</Warn>}
    {p.status === 'approved' && <Warn>This plan is approved. Adding or removing tasks now counts as a scope change.</Warn>}
    <Card><div className="flex flex-wrap gap-3"><label className={lbl}>Name<input className={`${inputCls} mt-1 block w-64`} value={p.name} onChange={(e) => edit((x) => { x.name = e.target.value; })} /></label>
      <label className={lbl}>Start<input type="date" className={`${inputCls} mt-1 block`} value={p.start} onChange={(e) => edit((x) => { x.start = e.target.value; })} /></label>
      <label className={lbl}>End<input type="date" className={`${inputCls} mt-1 block`} value={p.end} onChange={(e) => edit((x) => { x.end = e.target.value; })} /></label></div>
      <label className={`${lbl} mt-3`}>Notes<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={p.notes} onChange={(e) => edit((x) => { x.notes = e.target.value; })} /></label></Card>
    <Card><H2>Operational reservations</H2><p className={`${muted} mb-3`}>Record meetings, QA, coordination and other non-task work separately. These hours use the non-delivery portion of each person's paid capacity; they are not copied into task estimates or weekly task allocations.</p>
      <div className="space-y-3">{ctx.people.map((staff) => { const row = p.overhead?.[staff.id] ?? { meetings: 0, qa: 0, coordination: 0, other: 0 }; return <div key={staff.id} className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2"><b className="w-36 text-sm">{staff.name}</b>{([['meetings','Meetings'],['qa','QA'],['coordination','Coordination'],['other','Other']] as const).map(([key,label]) => <label key={key} className={`${muted} flex items-center gap-1`}>{label}<input aria-label={`${staff.name} ${label} hours`} type="number" min="0" step="0.5" className={`${inputCls} w-20 !py-1`} value={row[key]} onChange={(e) => edit((x) => { x.overhead ??= {}; x.overhead[staff.id] ??= { meetings: 0, qa: 0, coordination: 0, other: 0 }; x.overhead[staff.id][key] = Math.max(0, Number(e.target.value) || 0); })} /></label>)}</div>; })}</div></Card>
    <Card><div className="flex items-center justify-between"><H2>Tasks in this plan</H2><label className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={nb} onChange={(e) => setNb(e.target.checked)} />Backlog</label></div>
      <p className={`${muted} mb-2`}>Unticking only removes a task from this plan. It stays in its project as backlog.</p>
      {ctx.doc.projects.map((pr) => <div key={pr.id} className="mb-3"><b className="text-sm">{pr.name}</b>{p.status !== 'closed' && <ImportExisting api={api} ctx={ctx} pid={pr.id} planId={p.id} />}
        {ctx.doc.tasks.filter((t) => t.pid === pr.id && (p.tids.includes(t.id) || (nb ? shown(ctx, t) === 'backlog' : false) || ['planned', 'progress'].includes(shown(ctx, t)))).map((t) => {
          const off = p.status === 'closed' || ((isDone(ctx, t) || ['cancelled', 'archived'].includes(state(ctx, t))) && !p.tids.includes(t.id));
          return <div key={t.id} className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-1.5 text-sm"><input type="checkbox" disabled={off} checked={p.tids.includes(t.id)} onChange={(e) => edit((x) => { x.tids = x.tids.filter((i) => i !== t.id); if (e.target.checked) { x.tids.push(t.id); x.allocations ??= {}; x.allocations[String(t.id)] ??= hours(t); } })} />
            <span className="min-w-0">{t.title || 'Untitled'}</span> <StatePill ctx={ctx} t={t} /><span className={muted}>· {ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned'} · project estimate {hr(hours(t))} · due {dn(t.due)}</span>{p.tids.includes(t.id) && <label className={`${muted} ml-auto flex items-center gap-1`}>This week <input aria-label={`Weekly hours for ${t.title}`} type="number" min="0" step="0.5" className={`${inputCls} w-20 !py-1`} value={p.allocations?.[String(t.id)] ?? hours(t)} onChange={(e) => edit((x) => { x.allocations ??= {}; x.allocations[String(t.id)] = Math.max(0, Number(e.target.value) || 0); })} /></label>}{p.status !== 'draft' && p.tids.includes(t.id) && <label className={`${muted} flex items-center gap-1`}>Actual <input aria-label={`Actual hours for ${t.title}`} type="number" min="0" step="0.5" className={`${inputCls} w-20 !py-1`} value={p.actuals?.[String(t.id)] ?? ''} onChange={(e) => edit((x) => { x.actuals ??= {}; x.actuals[String(t.id)] = Math.max(0, Number(e.target.value) || 0); })} /></label>}</div>; })}
        {!ctx.doc.tasks.some((t) => t.pid === pr.id) && <p className={muted}>No tasks yet</p>}</div>)}
      {!ctx.doc.projects.length && <p className={muted}>Add a project first.</p>}</Card>
  </div>;
}

export function PlanReport({ api, ctx, go, id }: Props & { id: number }) {
  const p = ctx.doc.plans.find((x) => x.id === id); if (!p) return <Warn>This plan no longer exists.</Warn>;
  const R = calcPlan(ctx, p), k = track(ctx, p), m = ctx.doc.margin, dr = p.status === 'draft', lock = p.status === 'closed';
  const ids = [...new Set([...(dr ? [] : p.base), ...p.tids])], rows = ids.map((i) => ctx.doc.tasks.find((t) => t.id === i)).filter((t): t is NonNullable<typeof t> => !!t && shown(ctx, t) !== 'backlog');
  const Hd = ({ n, t }: { n: number; t: string }) => <h2 className="mb-2 mt-6 text-base font-semibold text-slate-900">{n}. {t}</h2>;
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2 print:hidden"><button type="button" className={btnSecondary} onClick={() => go({ v: 'plans' })}>‹ Plans</button><button type="button" className={btnSecondary} onClick={() => go({ v: 'edit', id })}>Edit plan</button><button type="button" className={btnPrimary} onClick={() => window.print()}>Print or save as PDF</button></div>
    <Card><p className="text-xs font-bold uppercase tracking-widest text-indigo-600">Plan review · {STATUS[p.status][0]}</p><h1 className="text-2xl font-semibold text-slate-900">{p.name}</h1>
      <p className={muted}>{dn(p.start)} – {dn(p.end)} · {R.days} working day{R.days > 1 ? 's' : ''}</p>
      <Hd n={1} t="Summary" /><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Tasks" value={R.tasks.length} /><Stat label="Hours" value={hr(R.h)} /><Stat label="Labor cost" value={money(R.c)} /><Stat label={`Quote at ${m}% margin`} value={money(quote(ctx, R.c))} /></div>
      <Hd n={2} t="Work breakdown" /><Table min={620}><thead><tr><th className={th}>Item</th><th className={th}>Person</th><th className={th}>Due</th><th className={`${th} text-right`}>Hours</th><th className={`${th} text-right`}>Cost</th></tr></thead><tbody>
        {ctx.doc.projects.filter((pr) => R.tasks.some((t) => t.pid === pr.id)).flatMap((pr) => { const ts = R.tasks.filter((t) => t.pid === pr.id);
          return [<tr key={`p${pr.id}`} className="bg-indigo-50 font-bold"><td className={td} colSpan={3}>{pr.name}</td><td className={`${td} text-right`}>{hr(ts.reduce((a, t) => a + planHours(p, t), 0))}</td><td className={`${td} text-right`}>{money(ts.reduce((a, t) => a + planCost(ctx, p, t), 0))}</td></tr>,
            ...ts.flatMap((t) => [<tr key={`t${t.id}`} className="font-semibold"><td className={td}>{t.title}{t.desc && <div className="text-xs font-normal text-slate-500">{t.desc}</div>}</td><td className={td}>{ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned'}</td><td className={td}>{dn(t.due)}</td><td className={`${td} text-right`}>{hr(planHours(p, t))}</td><td className={`${td} text-right`}>{money(planCost(ctx, p, t))}</td></tr>,
              ...t.subs.map((u) => <tr key={`s${u.id}`} className="text-xs text-slate-500"><td className={`${td} pl-7`}>{u.phase}: {u.title}</td><td className={td} /><td className={td} /><td className={`${td} text-right`}>{hr(hours(t) ? u.hrs * planHours(p, t) / hours(t) : 0)}</td><td className={`${td} text-right`}>{money((hours(t) ? u.hrs * planHours(p, t) / hours(t) : 0) * rate(person(ctx, t.who)))}</td></tr>)])]; })}
        <tr className="font-bold"><td className={td} colSpan={3}>Total</td><td className={`${td} text-right`}>{hr(R.h)}</td><td className={`${td} text-right`}>{money(R.c)}</td></tr></tbody></Table>
      <Hd n={3} t="Cost by phase" />{PHASES.filter((x) => R.phases[x]).map((x) => <div key={x} className="grid grid-cols-[1fr_80px_120px_1fr] items-center gap-2 border-t border-slate-100 py-1.5 text-sm"><span><i className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: PHASE_COLOR[x] }} />{x}</span><span>{hr(R.phases[x].h)}</span><span>{money(R.phases[x].c)}</span><Bar pct={R.c ? R.phases[x].c / R.c * 100 : 0} color={PHASE_COLOR[x]} /></div>)}
      <Hd n={4} t="Staff load" />{ctx.people.filter((s) => R.staff[s.id]).map((s) => { const h = R.staff[s.id].h, ox = R.ext[s.id]?.h ?? 0, [l, tone] = loadStatus(s, h + ox, R.days); return <div key={s.id} className="grid grid-cols-[1.2fr_80px_140px_1fr] items-center gap-2 border-t border-slate-100 py-1.5 text-sm"><b>{s.name}</b><span>{hr(h)}</span><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone === 'r' ? 'bg-red-50 text-red-700' : tone === 'w' ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-700'}`}>{l}</span><span className={muted}>Target {hr(s.hpd * s.util / 100 * R.days)} · paid {hr(s.hpd * R.days)}{ox ? ` · plus ${hr(ox)} already in Taskmandu` : ''}</span></div>; })}
      <Hd n={5} t="Plan tracking" />
      {dr ? <Warn tone="i">Approve this plan to lock the baseline. Completion, on-time rate and scope changes are measured against it.</Warn> : p.status === 'approved' ? <Warn tone="i">Run the daily work in Taskmandu. Sent tasks follow their Taskmandu status. At the end of the period, close the plan.</Warn> : null}
      <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-3"><Stat label="Committed" value={k.c} note={dr ? 'ticked so far' : 'tasks at approval'} /><Stat label="Completion" value={dr || !k.c ? '–' : `${Math.round(k.d / k.c * 100)}%`} note={`${k.d} of ${k.c} done`} />
        <Stat label="On time" value={k.d ? `${Math.round(k.ot / k.d * 100)}%` : '–'} note={`${k.ot} of ${k.d} by due date`} /><Stat label="Scope changes" value={k.add + k.drop} note={`${k.add} added, ${k.drop} dropped`} />{lock && <Stat label="Carry-over" value={k.carry ?? 0} note="back to backlog" />}
        <Stat label="Hours" value={k.n ? `${hr(k.pa)} actual` : '–'} note={k.n ? `vs ${hr(k.ph)} planned (${k.n} subtasks)` : 'add actual hours on subtasks'} /></div>
      <div className="mt-3 overflow-x-auto">{rows.map((t) => { const fin = isDone(ctx, t), late = !fin && state(ctx, t) !== 'cancelled' && t.due < ctx.today;
        return <div key={t.id} className="grid min-w-[620px] grid-cols-[2fr_1fr_1fr_1.6fr] items-center gap-2 border-t border-slate-100 py-2 text-sm"><span className="font-semibold">{t.title || 'Untitled'}{!dr && !p.base.includes(t.id) && <span className={`${muted} font-normal`}> · added mid-plan</span>}{!dr && !p.tids.includes(t.id) && <span className={`${muted} font-normal`}> · dropped</span>}</span>
          <span>{ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned'}</span><span>{dueText(ctx, t)}{fin && t.doneOn && <div className={muted}>done {dn(t.doneOn)}{t.doneOn <= t.due ? '' : ' (late)'}</div>}</span>
          <span className="flex flex-wrap items-center gap-1.5"><StatePill ctx={ctx} t={t} /><SentPill ctx={ctx} t={t} />{late && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">Overdue</span>}
            {!lock && !fin && state(ctx, t) !== 'cancelled' && <button type="button" className="text-xs text-indigo-700 underline print:hidden" onClick={() => toBacklog(api, t.id)}>To backlog</button>}
            {!lock && !t.tmid && <select aria-label="Status" className={`${inputCls} !py-1 text-xs print:hidden`} value={t.st === 'archived' ? 'done' : t.st} onChange={(e) => setTaskState(api, t.id, e.target.value as typeof t.st)}>{[['todo', 'To do'], ['progress', 'In progress'], ['done', 'Done'], ['cancelled', 'Cancelled']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</span></div>; })}</div>
      <Hd n={6} t="Notes and warnings" />{p.notes && <p className="mb-2 text-sm">{p.notes}</p>}
      <div className="space-y-1.5">{R.warnings.map(([tone, w], i) => <Warn key={i} tone={tone}>{w}</Warn>)}{!R.warnings.length && <p className={muted}>No warnings. The plan fits the staff hours.</p>}</div></Card>
  </div>;
}
