import { useEffect, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { calcPlan, dn, hr, loadStatus, sameName } from '../../../lib/pmPlan';
import type { WorkloadRow } from '../../../types/pm';
import { Bar, Card, inputCls, muted, type Props } from './shared';

export default function UtilView({ ctx }: Props) {
  const plans = ctx.doc.plans; const [pid, setPid] = useState(ctx.doc.uplan ?? plans[0]?.id ?? 0); const [load, setLoad] = useState<WorkloadRow[]>([]);
  useEffect(() => { pmApi.workload().then(({ data }) => setLoad(data.workload ?? [])).catch(() => undefined); }, []);
  const p = plans.find((x) => x.id === pid) ?? plans[0];
  if (!p) return <Card><p className="text-sm text-slate-500">Create a plan first.</p></Card>;
  const R = calcPlan(ctx, p);
  return <div className="space-y-4"><div><h2 className="text-base font-semibold text-slate-900">Utilization</h2><p className={muted}>Planned hours per person against their target (paid hours × utilization %) for the plan period. Taskmandu hours are what is already due this week outside this plan.</p></div>
    <Card><label className="block text-[11px] font-medium text-slate-500">Plan<select className={`${inputCls} mt-1 block w-80`} value={p.id} onChange={(e) => setPid(+e.target.value)}>{plans.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <p className={`${muted} my-2`}>{dn(p.start)} – {dn(p.end)} · {R.days} working days (Sunday to Friday)</p>
      {ctx.people.map((s) => { const q = R.staff[s.id] ?? { h: 0, t: [] }, tg = s.hpd * s.util / 100 * R.days, pd = s.hpd * R.days, [l, k] = loadStatus(s, q.h, R.days); const tm = load.find((w) => sameName(w.name, s.name))?.week_hours ?? 0;
        if (!q.t.length && !s.monthly && !tm) return null;
        return <div key={s.id} className="grid grid-cols-[1.2fr_70px_130px_1fr] items-center gap-2 border-t border-slate-100 py-2 text-sm"><b>{s.name}</b><span>{hr(q.h)}</span>
          <span className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${k === 'r' ? 'bg-red-50 text-red-700' : k === 'w' ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-700'}`}>{l}</span>
          <div><Bar pct={q.h / pd * 100} color={k === 'r' ? '#dc2626' : k === 'w' ? '#f59e0b' : '#16a34a'} /><span className={muted}>Target {hr(tg)} · paid {hr(pd)}{tm ? ` · ${hr(tm)} due in Taskmandu this week` : ''}{q.t.length ? ` · ${q.t.map((t) => `${t.title} (due ${dn(t.due)})`).join(', ')}` : ''}</span></div></div>; })}</Card></div>;
}
