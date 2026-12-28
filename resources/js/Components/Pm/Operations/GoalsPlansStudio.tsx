import { useMemo, useState } from 'react';
import type { PmBusiness, PmOperationGoal, PmOperationPlan } from '../../../types/pm';
import PlanDiscoveryPanel from './PlanDiscoveryPanel';
import { Pill, primary, secondary } from './shared';

type Props = {
  businesses: PmBusiness[];
  goals: PmOperationGoal[];
  plans: PmOperationPlan[];
  onNewGoal: (businessId: number | null) => void;
  onEditGoal: (goal: PmOperationGoal) => void;
  onDeleteGoal: (goal: PmOperationGoal) => void;
  onNewPlan: (goal: PmOperationGoal | null, businessId: number | null) => void;
  onEditPlan: (plan: PmOperationPlan) => void;
  onDeletePlan: (plan: PmOperationPlan) => void;
  onPlanUpdated: (plan: PmOperationPlan) => void;
  onError: (message: string) => void;
};

const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500';
const section = 'rounded-xl border border-slate-200 bg-white p-4';

export default function GoalsPlansStudio(props: Props) {
  const [query, setQuery] = useState('');
  const [business, setBusiness] = useState('all');
  const [expanded, setExpanded] = useState<number | null>(null);
  const [showDelivery, setShowDelivery] = useState(false);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return props.goals.filter(g => (business === 'all' || String(g.business_id ?? '') === business)
      && (!q || [g.title, g.description, g.business?.name].join(' ').toLowerCase().includes(q)));
  }, [props.goals, query, business]);

  return <div className="space-y-4">
    <header className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Planning workspace</p>
          <h2 className="mt-1 text-xl font-semibold text-slate-950">What needs to be built?</h2>
          <p className="mt-1 text-sm text-slate-600">Describe the system, its navigation and what each section must do. Once the requirements are clear, turn the agreed work into developer tasks.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} onClick={() => props.onNewGoal(null)}>+ New goal</button>
          <button type="button" className={primary} onClick={() => props.onNewPlan(null, null)}>+ New system brief</button>
        </div>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-sm font-semibold text-slate-900">Admin dashboard</div>
          <p className="mt-1 text-xs text-slate-600">Plan internal navigation: sidebar items, screens, data, actions, roles and reports.</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-sm font-semibold text-slate-900">Website</div>
          <p className="mt-1 text-xs text-slate-600">Plan customer-facing pages: sections, content, images, calls to action, forms and integrations.</p>
        </div>
      </div>
    </header>

    <section className={section}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-base font-semibold text-slate-900">Goals and system briefs</h3><p className="text-xs text-slate-500">Choose a goal to see the systems being planned under it.</p></div>
        <span className="text-xs text-slate-500">{visible.length} goal(s) · {props.plans.length} brief(s)</span>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_220px]">
        <input className={input} placeholder="Search goals…" value={query} onChange={e => setQuery(e.target.value)} />
        <select className={input} value={business} onChange={e => setBusiness(e.target.value)}><option value="all">All businesses</option>{props.businesses.map(b => <option key={b.id} value={String(b.id)}>{b.name}</option>)}</select>
      </div>
      <div className="mt-3 divide-y divide-slate-100">
        {visible.map(goal => {
          const plans = props.plans.filter(p => p.goal_id === goal.id);
          const open = expanded === goal.id;
          return <article key={goal.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setExpanded(open ? null : goal.id)}>
                <span className="block text-sm font-semibold text-slate-900">{goal.title}</span>
                <span className="mt-1 block text-xs text-slate-500">{goal.business?.name ?? 'No business'} · {plans.length} system brief(s) · {goal.target_date || 'No target date'}</span>
              </button>
              <div className="flex items-center gap-2"><Pill value={goal.status}/><button className={secondary} onClick={() => props.onEditGoal(goal)}>Edit goal</button><button className="text-xs text-rose-600" onClick={() => props.onDeleteGoal(goal)}>Delete</button></div>
            </div>
            {open && <div className="mt-3 space-y-2 border-l-2 border-indigo-100 pl-3">
              {plans.map(plan => <div key={plan.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0"><div className="text-sm font-semibold text-slate-900">{plan.title}</div><div className="mt-1 text-xs text-slate-500">{plan.proposed_tasks.length} proposed deliverable(s) · {plan.updated_at?.slice(0,10) || ''}</div></div>
                  <div className="flex items-center gap-2"><Pill value={plan.status}/><button className={secondary} onClick={() => props.onEditPlan(plan)}>Edit brief</button><button className="text-xs text-rose-600" onClick={() => props.onDeletePlan(plan)}>Delete</button></div>
                </div>
                {expanded === -plan.id && null}
                <div className="mt-3"><PlanDiscoveryPanel plan={plan} onPlanUpdated={props.onPlanUpdated} onError={props.onError}/></div>
                {plan.proposed_tasks.length > 0 && <div className="mt-2 space-y-2">{plan.proposed_tasks.map((task, i) => <div key={i} className="rounded-lg bg-slate-50 p-3"><div className="text-sm font-medium text-slate-800">{task.title}</div>{task.description && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{task.description}</p>}{(task.task_links ?? []).length > 0 && <div className="mt-2 space-y-1">{(task.task_links ?? []).map(link => <div key={link.task_id} className="flex flex-wrap items-center gap-2 text-xs"><span className="font-medium">{link.title}</span><Pill value={link.status || 'Unknown'}/>{link.url && <a className="text-indigo-700 underline" href={link.url} target="_blank" rel="noreferrer">Open Taskmandu task</a>}</div>)}</div>}</div>)}</div>}
              </div>)}
              <button type="button" className={primary} onClick={() => props.onNewPlan(goal, goal.business_id)}>+ Add system brief</button>
            </div>}
          </article>;
        })}
        {visible.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No matching goals. Create a goal to start documenting a system.</p>}
      </div>
    </section>

    <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-slate-900">Developer delivery</h3><p className="mt-1 text-xs text-slate-600">Taskmandu remains the source of truth for assignments, development status and QA.</p></div><button type="button" className={secondary} onClick={() => setShowDelivery(v => !v)}>{showDelivery ? 'Hide delivery tools' : 'Open delivery tools'}</button></div>
      {showDelivery && <p className="mt-2 text-xs text-slate-600">Use the existing delivery controls below the planning workspace to dispatch approved work and review linked Taskmandu tasks.</p>}
    </section>
  </div>;
}
