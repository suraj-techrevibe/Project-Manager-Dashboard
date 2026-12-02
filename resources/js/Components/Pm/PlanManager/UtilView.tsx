import { useState } from 'react';
import { calcPlan, dn, hr, loadStatus } from '../../../lib/pmPlan';
import { Card, inputCls, muted, type Props } from './shared';

export default function UtilView({ ctx }: Props) {
  const plans = ctx.doc.plans; const [pid, setPid] = useState(ctx.doc.uplan ?? plans[0]?.id ?? 0);
  const p = plans.find((x) => x.id === pid) ?? plans[0];
  if (!p) return <Card><p className="text-sm text-slate-500">Create a plan first.</p></Card>;
  const R = calcPlan(ctx, p);
  return <div className="space-y-4"><div><h2 className="text-base font-semibold text-slate-900">Utilization</h2><p className={muted}>Each person's load for the plan period against their target (paid hours × utilization %). Grey is work already open in Taskmandu and due by the end of the period (overdue included); colour is this plan's hours. Plan only into the free hours.</p></div>
    <Card><label className="block text-[11px] font-medium text-slate-500">Plan<select className={`${inputCls} mt-1 block w-80`} value={p.id} onChange={(e) => setPid(+e.target.value)}>{plans.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <p className={`${muted} my-2`}>{dn(p.start)} – {dn(p.end)} · {R.days} working days (Sunday to Friday)</p>
      {ctx.people.map((s) => { const q = R.staff[s.id] ?? { h: 0, t: [] }, o = R.ext[s.id], tg = s.hpd * s.util / 100 * R.days, pd = s.hpd * R.days, tot = q.h + o.h, [l, k] = loadStatus(s, tot, R.days), free = tg - tot;
        if (!q.t.length && !s.monthly && !o.n) return null;
        return <div key={s.id} className="grid grid-cols-[1.2fr_70px_130px_1fr] items-center gap-2 border-t border-slate-100 py-2 text-sm"><b>{s.name}</b><span>{hr(tot)}</span>
          <span className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${k === 'r' ? 'bg-red-50 text-red-700' : k === 'w' ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-700'}`}>{l}</span>
          <div><div className="flex h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2 bg-slate-400" style={{ width: `${Math.min(100, o.h / pd * 100)}%` }} /><div className="h-2" style={{ width: `${Math.min(100 - Math.min(100, o.h / pd * 100), q.h / pd * 100)}%`, background: k === 'r' ? '#dc2626' : k === 'w' ? '#f59e0b' : '#16a34a' }} /></div>
            <span className={muted}>Free to plan: <b className={free < 0 ? 'text-red-700' : 'text-slate-700'}>{free < 0 ? `${hr(-free)} over` : hr(free)}</b> · target {hr(tg)} · already in Taskmandu {hr(o.h)} ({o.n} task{o.n === 1 ? '' : 's'}{o.noEst ? `, ${o.noEst} with no estimate` : ''}) · this plan {hr(q.h)}{q.t.length ? ` · ${q.t.map((t) => `${t.title} (due ${dn(t.due)})`).join(', ')}` : ''}</span></div></div>; })}</Card></div>;
}
