import { useState } from 'react';
import { btnPrimary } from '../ui/kit';
import { baseRate, blankStaff, money, num, rate, sameName } from '../../../lib/pmPlan';
import { Card, ConfirmButton, H2, NumField, inputCls, muted, type Props } from './shared';

export default function StaffView({ api, ctx }: Props) {
  const { doc, people } = ctx;
  const [name, setName] = useState('');
  const save = (id: string, patch: Partial<ReturnType<typeof blankStaff>>) => api.update((d) => {
    const i = d.staff.findIndex((s) => s.id === id);
    if (i >= 0) Object.assign(d.staff[i], patch);
    else { const p = people.find((s) => s.id === id); if (p) d.staff.push({ ...p, ...patch }); }
  });
  const addOutside = () => {
    const n = name.trim(); if (!n) return;
    if (people.some((s) => sameName(s.name, n))) { setName(''); return; }
    api.update((d) => { d.staff.push(blankStaff({ id: `c:${d.nid++}`, name: n })); }); setName('');
  };
  return <div className="space-y-4">
    <div><h2 className="text-base font-semibold text-slate-900">Staff rates</h2>
      <p className={muted}>Private. Taskmandu staff load automatically. The team works Sunday to Friday (6 days a week). Cost per paid hour = monthly cost ÷ paid hours (hours a day × 6 days × 52 ÷ 12 a month). Task rate = that ÷ utilization, because only part of paid time goes to tasks. Plans use the task rate.</p></div>
    <Card className="overflow-x-auto">
      <div className="grid min-w-[760px] grid-cols-[1.6fr_1fr_.8fr_.8fr_.9fr_.9fr_90px] items-center gap-2 pb-1 text-xs font-semibold text-slate-600"><span>Name</span><span>Monthly cost</span><span>Hours a day</span><span>Utilization %</span><span>Per paid hour</span><span>Task rate</span><span /></div>
      {people.map((s) => <div key={s.id} className="grid min-w-[760px] grid-cols-[1.6fr_1fr_.8fr_.8fr_.9fr_.9fr_90px] items-center gap-2 border-t border-slate-100 py-1.5">
        <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{s.name}</span><span className={muted}>{s.employee_id ? 'In Taskmandu' : 'Outside person · saved here only'}</span></span>
        <NumField aria-label={`${s.name} monthly cost`} value={s.monthly} onCommit={(n) => save(s.id, { monthly: n })} />
        <NumField aria-label={`${s.name} hours a day`} step="0.5" value={s.hpd} onCommit={(n) => save(s.id, { hpd: Math.min(24, n || 6) })} />
        <NumField aria-label={`${s.name} utilization`} value={s.util} onCommit={(n) => save(s.id, { util: Math.min(100, n || 70) })} />
        <b className="text-sm">{s.monthly ? money(baseRate(s)) : '–'}</b><b className="text-sm">{s.monthly ? money(rate(s)) : '–'}</b>
        {s.employee_id ? <span /> : <ConfirmButton label="Remove" sure="Sure?" onConfirm={() => api.update((d) => { d.staff = d.staff.filter((x) => x.id !== s.id); d.tasks.forEach((t) => { if (t.who === s.id) t.who = ''; }); })} />}
      </div>)}
      {!people.length && <p className="text-sm text-slate-500">No staff loaded yet. Check the Taskmandu connection.</p>}
    </Card>
    <Card><H2>Add an outside person</H2><p className={muted}>For someone not in Taskmandu. They are saved here only and never added to Taskmandu. Their tasks stay in this planner.</p>
      <div className="mt-2 flex flex-wrap gap-2"><input className={`${inputCls} w-64`} placeholder="Name" aria-label="Outside person name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addOutside()} /><button type="button" className={btnPrimary} onClick={addOutside}>Add person</button></div></Card>
    <Card><H2>Plan settings</H2>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="block text-[11px] font-medium text-slate-500">Quote margin %<NumField className="w-28" value={doc.margin} onCommit={(n) => api.update((d) => { d.margin = Math.min(90, n); })} /></label>
        <span className={`${muted} ml-2`}>Standard phase add-ons, % of Build hours:</span>
        {['Planning', 'Requirements', 'Test', 'QA', 'Rework'].map((p) => <label key={p} className="block text-[11px] font-medium text-slate-500">{p}<NumField className="w-20" value={doc.addon[p] ?? 0} onCommit={(n) => api.update((d) => { d.addon[p] = n; })} /></label>)}
      </div></Card>
  </div>;
}
