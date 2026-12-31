import { useState } from 'react';
import { capLabel, freeText, useCapacity } from '../../../lib/pmCapacity';
import { dn, hr } from '../../../lib/pmPlan';
import { Card, inputCls, muted, Stat, type Props } from './shared';

export default function UtilView({ ctx }: Props) {
  const plans = ctx.doc.plans; const [pid, setPid] = useState(ctx.doc.uplan ?? plans[0]?.id ?? 0);
  const p = plans.find((x) => x.id === pid) ?? plans[0];
  const { cap, error } = useCapacity(p ? ctx : null, p?.start, p?.end);
  if (!p) return <Card><p className="text-sm text-slate-500">Create a plan first.</p></Card>;
  const rows = Object.values(cap?.people ?? {}).filter((x) => x.used_hours > 0 || x.overhead_hours > 0 || ctx.people.some((s) => s.id === x.id && s.monthly > 0));
  const sum = (f: (x: NonNullable<typeof cap>['people'][string]) => number) => rows.reduce((a, x) => a + f(x), 0);
  const free = sum((x) => x.free_hours);
  return <div className="min-w-0 space-y-5"><div><h2 className="text-base font-semibold text-slate-900">Utilization</h2><p className={muted}>Each person's load for the plan period against their target (paid hours × utilization %). Grey is other open Taskmandu work due by the period end or already In Progress/In Review/Blocked (even if due later); indigo is this plan's task hours and amber is meetings/QA/coordination. Tasks with no estimate count as {hr(cap?.default_task_hours ?? 2)} and are marked assumed. Plan only into the free hours. These numbers come from the server, so they match Team &gt; Capacity.</p></div>
    {error && <p className="text-sm text-red-700">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Stat label="Paid capacity" value={hr(sum((x) => x.paid_hours))} note="Paid hours for this period, after leave" /><Stat label="Target task capacity" value={hr(sum((x) => x.target_hours))} note="After utilisation setting" /><Stat label="Task work committed" value={hr(sum((x) => x.used_hours))} note="Plan allocations + existing Taskmandu work" /><Stat label="Operational reservations" value={hr(sum((x) => x.overhead_hours))} note={`${hr(sum((x) => x.overhead_allowance - x.overhead_hours))} of non-task allowance remains`} /></div>
    <Card><label className="block text-[11px] font-medium text-slate-500">Plan<select className={`${inputCls} mt-1 block w-full sm:w-80`} value={p.id} onChange={(e) => setPid(+e.target.value)}>{plans.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <p className={`${muted} my-2`}>{dn(p.start)} – {dn(p.end)} · {cap?.days ?? '…'} working days (Sunday to Friday) · task capacity remaining: <b className={free < 0 ? 'text-red-700' : 'text-slate-700'}>{free < 0 ? `${hr(-free)} over` : hr(free)}</b></p>
      {!cap && !error && <p className={muted}>Calculating…</p>}
      {rows.map((x) => { const [l, k] = capLabel(x), pd = x.paid_hours, pct = (h: number) => pd > 0 ? Math.min(100, h / pd * 100) : 0;
        return <div key={x.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 md:grid-cols-[1.2fr_70px_130px_1fr] border-t border-slate-100 py-2 text-sm"><b>{x.name}</b><span>{hr(x.used_hours + x.overhead_hours)}</span>
          <span className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${k === 'r' ? 'bg-red-50 text-red-700' : k === 'w' ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-700'}`}>{l}</span>
          <div className="col-span-3 md:col-span-1"><div className="flex h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2 bg-slate-400" style={{ width: `${pct(x.taskmandu_hours)}%` }} /><div className="h-2 bg-indigo-500" style={{ width: `${Math.min(100 - pct(x.taskmandu_hours), pct(x.plan_hours))}%` }} /><div className="h-2 bg-amber-400" style={{ width: `${pct(x.overhead_hours)}%` }} /></div>
            <span className={muted}>Free to plan: <b className={x.free_hours < 0 ? 'text-red-700' : 'text-slate-700'}>{freeText(x)}</b> · target {hr(x.target_hours)} · already in Taskmandu {hr(x.taskmandu_hours)} ({x.items.filter((i) => i.source === 'taskmandu').length} tasks{x.assumed_count ? `, ${x.assumed_count} assumed at ${hr(cap?.default_task_hours ?? 2)}` : ''}) · this plan {hr(x.plan_hours)} · operational {hr(x.overhead_hours)} / {hr(x.overhead_allowance)} allowance</span></div></div>; })}</Card></div>;
}
