import { useEffect, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import type { PmBusiness, PmOperationGoal, PmOperationPlan } from '../../../types/pm';

const phases = [
  { prefix: 'NOW', range: '3–31 Jan 2027', detail: 'Security, payments, backups, staging and measurement.' },
  { prefix: 'NEXT', range: '1 Feb–7 Mar 2027', detail: 'Customer journeys, confirmations, emails and conversion improvements.' },
  { prefix: 'LATER', range: '8–31 Mar 2027', detail: 'Growth pages, SEO, organiser onboarding and community expansion.' },
];

export default function StrategicRoadmapWorkspace() {
  const [goals, setGoals] = useState<PmOperationGoal[]>([]);
  const [plans, setPlans] = useState<PmOperationPlan[]>([]);
  const [businesses, setBusinesses] = useState<PmBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([pmApi.operationGoals(), pmApi.operationPlans(), pmApi.businesses()])
      .then(([g, p, b]) => {
        if (!live) return;
        setGoals(g.data.goals);
        setPlans(p.data.plans.filter(x => x.title.startsWith('NOW') || x.title.startsWith('NEXT') || x.title.startsWith('LATER')));
        setBusinesses(b.data.businesses);
      })
      .catch((e: any) => { if (live) setError(e?.response?.data?.message || 'Unable to load the strategic roadmap.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  const businessName = (id: number | null) => id === null ? 'No business / project link' : businesses.find(b => b.id === id)?.name || 'Business';
  const planFor = (prefix: string) => plans.find(p => p.title.startsWith(prefix));

  return <div className="space-y-4">
    <section className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-5">
      <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">ADXPS · Strategic direction</p>
      <h2 className="mt-1 text-2xl font-semibold text-slate-950">90-day growth roadmap</h2>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">Track business outcomes and strategic phases here. Use the existing Taskmandu projects and tasks for developer delivery; do not duplicate delivery tasks in the roadmap.</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">{phases.map(phase => {
        const plan = planFor(phase.prefix);
        return <div key={phase.prefix} className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between"><b className="text-sm">{phase.prefix}</b><span className="text-xs text-slate-500">{phase.range}</span></div>
          <p className="mt-2 text-sm font-medium text-slate-800">{plan?.title || phase.prefix}</p>
          <p className="mt-1 text-xs text-slate-500">{plan?.objective || phase.detail}</p>
          <span className="mt-2 inline-block rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{plan?.status || 'Not loaded'}</span>
          {plan?.timeline?.length ? <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3">{plan.timeline.map((m,i) => <li key={i} className="flex gap-2 text-xs"><span className={m.done ? 'text-emerald-600' : 'text-slate-400'}>{m.done ? '✓' : '○'}</span><span><b>{m.date || 'Date TBD'}</b> · {m.milestone}</span></li>)}</ul> : null}
        </div>;
      })}</div>
    </section>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading roadmap…</p> : <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2"><div><h3 className="text-lg font-semibold">Strategic goals</h3><p className="text-xs text-slate-500">Business outcomes · target 31 March 2027</p></div><span className="text-xs text-slate-500">{goals.filter(g => g.target_date === '2027-03-31').length} roadmap goals</span></div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">{goals.filter(g => g.target_date === '2027-03-31').map(goal => <article key={goal.id} className="rounded-xl border border-slate-200 p-3">
        <div className="flex items-start justify-between gap-2"><h4 className="text-sm font-semibold text-slate-900">{goal.title}</h4><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{goal.status}</span></div>
        <p className="mt-1 text-xs text-slate-500">{businessName(goal.business_id)}</p>
        {goal.description && <p className="mt-2 text-sm text-slate-700">{goal.description}</p>}
        {goal.source_notes && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">{goal.source_notes}</p>}
        <div className="mt-3 flex justify-between border-t border-slate-100 pt-2 text-xs text-slate-500"><span>Target: {goal.target_date}</span><span>{goal.effective_priority} priority</span></div>
      </article>)}</div>
    </section>}
    <p className="text-xs text-slate-500">System specifications remain below. Taskmandu task assignment, QA and delivery status continue to use their existing workflows.</p>
  </div>;
}
