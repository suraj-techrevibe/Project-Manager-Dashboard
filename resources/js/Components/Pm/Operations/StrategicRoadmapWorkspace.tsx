import { useEffect, useMemo, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import type { PmBusiness, PmOperationGoal, PmOperationGoalInput, PmOperationPlan, PmRoadmapItem } from '../../../types/pm';

type GoalForm = {
  title: string; business_id: string; description: string; goal_type: PmOperationGoalInput['goal_type'];
  start_date: string; target_date: string; priority: PmOperationGoalInput['priority'];
  status: PmOperationGoalInput['status']; source_notes: string;
};
type PlanForm = {
  title: string; business_id: string; goal_id: string; goal_ids: string[]; start_date: string; target_date: string;
  priority: PmOperationPlan['priority']; objective: string; background: string; proposed_approach: string;
  expected_outcomes: string; risks: string;
};
const emptyGoal = (): GoalForm => ({ title: '', business_id: '', description: '', goal_type: 'business_goal', start_date: '', target_date: '', priority: 'high', status: 'active', source_notes: '' });
const emptyPlan = (): PlanForm => ({ title: '', business_id: '', goal_id: '', goal_ids: [], start_date: '', target_date: '', priority: 'high', objective: '', background: '', proposed_approach: '', expected_outcomes: '', risks: '' });
const inputClass = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900';
const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50';
const primaryClass = 'rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700';

export default function StrategicRoadmapWorkspace() {
  const [goals, setGoals] = useState<PmOperationGoal[]>([]);
  const [plans, setPlans] = useState<PmOperationPlan[]>([]);
  const [businesses, setBusinesses] = useState<PmBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [businessFilter, setBusinessFilter] = useState('all');
  const [goalForm, setGoalForm] = useState<GoalForm | null>(null);
  const [editingGoal, setEditingGoal] = useState<number | null>(null);
  const [planForm, setPlanForm] = useState<PlanForm | null>(null);
  const [editingPlan, setEditingPlan] = useState<number | null>(null);
  const [milestoneDrafts, setMilestoneDrafts] = useState<Record<number, string>>({});
  const [editingMilestones, setEditingMilestones] = useState<Record<number, PmRoadmapItem[]>>({});

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [g, p, b] = await Promise.all([pmApi.operationGoals(), pmApi.operationPlans(), pmApi.businesses()]);
      setGoals(g.data.goals); setPlans(p.data.plans); setBusinesses(b.data.businesses);
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to load strategic roadmap records.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const visibleGoals = useMemo(() => businessFilter === 'all' ? goals : goals.filter(g => String(g.business_id ?? 'none') === businessFilter), [goals, businessFilter]);
  const visiblePlans = useMemo(() => businessFilter === 'all' ? plans : plans.filter(p => String(p.business_id ?? 'none') === businessFilter || goals.some(g => g.business_id === Number(businessFilter) && ((p.goal_id === g.id) || (p.goal_ids || []).includes(g.id)))), [plans, goals, businessFilter]);
  const businessName = (id: number | null) => id === null ? 'No business linked' : businesses.find(b => b.id === id)?.name || 'Business';

  const saveGoal = async () => {
    if (!goalForm?.title.trim()) return setError('Enter a goal title.');
    setSaving(true); setError('');
    const payload: PmOperationGoalInput = { ...goalForm, title: goalForm.title.trim(), business_id: goalForm.business_id ? Number(goalForm.business_id) : null, start_date: goalForm.start_date || null, target_date: goalForm.target_date || null };
    try {
      if (editingGoal) await pmApi.updateOperationGoal(editingGoal, payload);
      else await pmApi.createOperationGoal(payload);
      setGoalForm(null); setEditingGoal(null); await load();
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to save goal.'); }
    finally { setSaving(false); }
  };
  const editGoal = (g: PmOperationGoal) => {
    setEditingGoal(g.id); setGoalForm({ title:g.title, business_id:g.business_id ? String(g.business_id) : '', description:g.description || '', goal_type:g.goal_type, start_date:g.start_date || '', target_date:g.target_date || '', priority:g.priority, status:g.status, source_notes:g.source_notes || '' });
  };
  const removeGoal = async (g: PmOperationGoal) => {
    if (!window.confirm(`Delete goal "${g.title}"? Linked goals may be protected by the server.`)) return;
    setError('');
    try { await pmApi.deleteOperationGoal(g.id); await load(); } catch (e: any) { setError(e?.response?.data?.message || 'Unable to delete goal.'); }
  };

  const savePlan = async () => {
    if (!planForm?.title.trim()) return setError('Enter a plan title.');
    setSaving(true); setError('');
    const existing = editingPlan ? plans.find(p => p.id === editingPlan) : undefined;
    const payload = { ...planForm, title: planForm.title.trim(), business_id: planForm.business_id ? Number(planForm.business_id) : null, goal_id: planForm.goal_id ? Number(planForm.goal_id) : null, goal_ids: planForm.goal_ids.map(Number), start_date: planForm.start_date || null, target_date: planForm.target_date || null, proposed_tasks: existing?.proposed_tasks || [], timeline: existing?.timeline || [], resource_requirements: existing?.resource_requirements || null, additional_notes: existing?.additional_notes || null } as any;
    try {
      if (editingPlan) await pmApi.updateOperationPlan(editingPlan, payload);
      else await pmApi.createOperationPlan(payload);
      setPlanForm(null); setEditingPlan(null); await load();
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to save plan.'); }
    finally { setSaving(false); }
  };
  const editPlan = (p: PmOperationPlan) => {
    setEditingPlan(p.id); setPlanForm({ title:p.title, business_id:p.business_id ? String(p.business_id) : '', goal_id:p.goal_id ? String(p.goal_id) : '', goal_ids:(p.goal_ids || []).map(String), start_date:p.start_date || '', target_date:p.target_date || '', priority:p.priority, objective:p.objective || '', background:p.background || '', proposed_approach:p.proposed_approach || '', expected_outcomes:p.expected_outcomes || '', risks:p.risks || '' });
  };
  const removePlan = async (p: PmOperationPlan) => {
    if (!window.confirm(`Delete plan "${p.title}" and its roadmap milestones?`)) return;
    try { await pmApi.deleteOperationPlan(p.id); await load(); } catch (e: any) { setError(e?.response?.data?.message || 'Unable to delete plan.'); }
  };
  const saveMilestones = async (p: PmOperationPlan) => {
    const edited = editingMilestones[p.id] || [];
    const original = p.roadmap_items || [];
    try {
      await Promise.all(original.filter(item => !edited.some(next => next.id === item.id)).map(item => pmApi.deleteRoadmapItem(p.id, item.id)));
      await Promise.all(edited.map(item => pmApi.updateRoadmapItem(p.id, item.id, {
        title: item.title, target_date: item.target_date, status: item.status,
        description: item.description, success_measure: item.success_measure, task_card_id: item.task_card_id,
      })));
      setEditingMilestones(current => { const next = { ...current }; delete next[p.id]; return next; });
      await load();
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to save milestones.'); }
  };
  const addMilestone = async (p: PmOperationPlan) => {
    const title = (milestoneDrafts[p.id] || '').trim();
    if (!title) return;
    try {
      await pmApi.createRoadmapItem(p.id, { title, item_type: 'milestone', status: 'planned', sequence: p.roadmap_items?.length || 0 });
      setMilestoneDrafts(v => ({ ...v, [p.id]: '' })); await load();
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to add milestone.'); }
  };

  const goalEditor = goalForm && <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
    <h3 className="font-semibold">{editingGoal ? 'Edit strategic goal' : 'Create strategic goal'}</h3>
    <div className="mt-3 grid gap-3 md:grid-cols-2">
      <input className={inputClass} placeholder="Goal title" value={goalForm.title} onChange={e=>setGoalForm({...goalForm,title:e.target.value})}/>
      <select className={inputClass} value={goalForm.business_id} onChange={e=>setGoalForm({...goalForm,business_id:e.target.value})}><option value="">No business linked</option>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <select className={inputClass} value={goalForm.goal_type} onChange={e=>setGoalForm({...goalForm,goal_type:e.target.value as GoalForm['goal_type']})}><option value="business_goal">Business goal</option><option value="marketing">Marketing</option><option value="launch">Launch</option><option value="event">Event</option><option value="deadline">Deadline</option><option value="opportunity">Opportunity</option><option value="decision">Decision</option><option value="other">Other</option></select>
      <select className={inputClass} value={goalForm.priority} onChange={e=>setGoalForm({...goalForm,priority:e.target.value as GoalForm['priority']})}><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="auto">Automatic</option></select>
      <label className="text-xs text-slate-600">Start date<input type="date" className={inputClass} value={goalForm.start_date} onChange={e=>setGoalForm({...goalForm,start_date:e.target.value})}/></label>
      <label className="text-xs text-slate-600">Target date<input type="date" className={inputClass} value={goalForm.target_date} onChange={e=>setGoalForm({...goalForm,target_date:e.target.value})}/></label>
      <select className={inputClass} value={goalForm.status} onChange={e=>setGoalForm({...goalForm,status:e.target.value as GoalForm['status']})}><option value="active">Active</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>
      <textarea className={inputClass+' md:col-span-2'} rows={3} placeholder="Description / intended business outcome" value={goalForm.description} onChange={e=>setGoalForm({...goalForm,description:e.target.value})}/>
      <textarea className={inputClass+' md:col-span-2'} rows={2} placeholder="Research notes / success measures" value={goalForm.source_notes} onChange={e=>setGoalForm({...goalForm,source_notes:e.target.value})}/>
    </div>
    <div className="mt-3 flex gap-2"><button className={primaryClass} disabled={saving} onClick={saveGoal}>{saving?'Saving…':'Save goal'}</button><button className={buttonClass} onClick={()=>{setGoalForm(null);setEditingGoal(null);}}>Cancel</button></div>
  </section>;

  const planEditor = planForm && <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
    <h3 className="font-semibold">{editingPlan ? 'Edit roadmap plan' : 'Create roadmap plan'}</h3>
    <div className="mt-3 grid gap-3 md:grid-cols-2">
      <input className={inputClass} placeholder="Plan title (e.g. NOW – Foundations)" value={planForm.title} onChange={e=>setPlanForm({...planForm,title:e.target.value})}/>
      <select className={inputClass} value={planForm.business_id} onChange={e=>setPlanForm({...planForm,business_id:e.target.value})}><option value="">Group-wide / no business</option>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <select className={inputClass} value={planForm.goal_id} onChange={e=>setPlanForm({...planForm,goal_id:e.target.value})}><option value="">No primary goal</option>{goals.filter(g=>!planForm.business_id || g.business_id===Number(planForm.business_id)).map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>\n      <label className="text-xs text-slate-600 md:col-span-2">Goals covered by this plan (select multiple)<select multiple className={inputClass+" min-h-28"} value={planForm.goal_ids} onChange={e=>setPlanForm({...planForm,goal_ids:Array.from(e.target.selectedOptions).map(o=>o.value)})}>{goals.filter(g=>!planForm.business_id || g.business_id===Number(planForm.business_id) || g.business_id===null).map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
      <select className={inputClass} value={planForm.priority} onChange={e=>setPlanForm({...planForm,priority:e.target.value as PlanForm['priority']})}><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="auto">Automatic</option></select>
      <label className="text-xs text-slate-600">Start date<input type="date" className={inputClass} value={planForm.start_date} onChange={e=>setPlanForm({...planForm,start_date:e.target.value})}/></label>
      <label className="text-xs text-slate-600">Target date<input type="date" className={inputClass} value={planForm.target_date} onChange={e=>setPlanForm({...planForm,target_date:e.target.value})}/></label>
      <textarea className={inputClass+' md:col-span-2'} rows={2} placeholder="Objective" value={planForm.objective} onChange={e=>setPlanForm({...planForm,objective:e.target.value})}/>
      <textarea className={inputClass+' md:col-span-2'} rows={2} placeholder="Background / research context" value={planForm.background} onChange={e=>setPlanForm({...planForm,background:e.target.value})}/>
      <textarea className={inputClass+' md:col-span-2'} rows={3} placeholder="Proposed approach" value={planForm.proposed_approach} onChange={e=>setPlanForm({...planForm,proposed_approach:e.target.value})}/>
      <textarea className={inputClass+' md:col-span-2'} rows={2} placeholder="Expected outcomes" value={planForm.expected_outcomes} onChange={e=>setPlanForm({...planForm,expected_outcomes:e.target.value})}/>
      <textarea className={inputClass+' md:col-span-2'} rows={2} placeholder="Risks and dependencies" value={planForm.risks} onChange={e=>setPlanForm({...planForm,risks:e.target.value})}/>
    </div>
    <div className="mt-3 flex gap-2"><button className={primaryClass} disabled={saving} onClick={savePlan}>{saving?'Saving…':'Save plan'}</button><button className={buttonClass} onClick={()=>{setPlanForm(null);setEditingPlan(null);}}>Cancel</button></div>
  </section>;

  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-indigo-700">Strategic direction</p><h2 className="mt-1 text-2xl font-semibold text-slate-950">Business roadmaps</h2><p className="mt-2 max-w-3xl text-sm text-slate-600">Create and manage goals, plans and milestones for every business. Use existing Taskmandu projects and tasks for delivery; roadmap records describe outcomes and phases.</p></div><select aria-label="Filter roadmap by business" className={inputClass+' max-w-xs'} value={businessFilter} onChange={e=>setBusinessFilter(e.target.value)}><option value="all">All businesses</option><option value="none">Group-wide / no business</option>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
      <div className="mt-4 flex flex-wrap gap-2"><button className={primaryClass} onClick={()=>{setEditingGoal(null);setGoalForm(emptyGoal());}}>+ New goal</button><button className={buttonClass} onClick={()=>{setEditingPlan(null);setPlanForm(emptyPlan());}}>+ New plan</button></div>
    </section>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {goalEditor}{planEditor}
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading roadmap…</p> : <>
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between"><div><h3 className="text-lg font-semibold">Strategic goals</h3><p className="text-xs text-slate-500">Business outcomes and measurable targets</p></div><span className="text-xs text-slate-500">{visibleGoals.length} goals</span></div>
        {visibleGoals.length===0 ? <p className="py-5 text-sm text-slate-500">No goals yet. Create the first strategic goal.</p> : <div className="grid gap-3 md:grid-cols-2">{visibleGoals.map(g=><article key={g.id} className="rounded-xl border border-slate-200 p-3"><div className="flex items-start justify-between gap-2"><h4 className="text-sm font-semibold">{g.title}</h4><span className="text-xs text-slate-500">{g.status}</span></div><p className="mt-1 text-xs text-slate-500">{businessName(g.business_id)} · {g.effective_priority} priority</p>{g.description&&<p className="mt-2 text-sm text-slate-700">{g.description}</p>}{g.source_notes&&<p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">{g.source_notes}</p>}<p className="mt-2 text-xs text-slate-500">{g.start_date||'Start TBD'} → {g.target_date||'Target TBD'}</p><div className="mt-3 flex gap-2 border-t border-slate-100 pt-2"><button className={buttonClass} onClick={()=>editGoal(g)}>Edit</button><button className={buttonClass} onClick={()=>void removeGoal(g)}>Delete</button></div></article>)}</div>}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between"><div><h3 className="text-lg font-semibold">Roadmap plans and milestones</h3><p className="text-xs text-slate-500">Plans can use any title, dates and business association.</p></div><span className="text-xs text-slate-500">{visiblePlans.length} plans</span></div>
        {visiblePlans.length===0 ? <p className="py-5 text-sm text-slate-500">No plans yet. Create a roadmap plan.</p> : <div className="space-y-3">{visiblePlans.map(p=>{const milestones=editingMilestones[p.id]||p.roadmap_items||[];return <article key={p.id} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-semibold">{p.title}</h4><p className="mt-1 text-xs text-slate-500">{businessName(p.business_id)} · {p.start_date||'Start TBD'} → {p.target_date||'Target TBD'} · {p.status}</p>{p.linked_goals?.length ? <p className="mt-1 text-xs text-indigo-700">Goals: {p.linked_goals.map(g=>g.title).join(' · ')}</p> : null}{p.objective&&<p className="mt-2 text-sm text-slate-700">{p.objective}</p>}</div><div className="flex gap-2"><button className={buttonClass} onClick={()=>editPlan(p)}>Edit</button><button className={buttonClass} onClick={()=>void removePlan(p)}>Delete</button></div></div>
          <div className="mt-3 border-t border-slate-100 pt-3"><h5 className="text-sm font-semibold">Milestones ({milestones.length})</h5>{milestones.map((m,i)=><div key={i} className="mt-2 grid gap-2 sm:grid-cols-[1fr_150px_auto]"><div className="flex gap-2"><input type="checkbox" aria-label="Milestone complete" checked={m.status==='completed'} onChange={e=>setEditingMilestones(v=>({...v,[p.id]:milestones.map((x,j)=>j===i?{...x,status:e.target.checked?'completed':'planned'}:x)}))}/><input className={inputClass} value={m.title} onChange={e=>setEditingMilestones(v=>({...v,[p.id]:milestones.map((x,j)=>j===i?{...x,title:e.target.value}:x)}))}/></div><input type="date" className={inputClass} value={m.target_date||''} onChange={e=>setEditingMilestones(v=>({...v,[p.id]:milestones.map((x,j)=>j===i?{...x,target_date:e.target.value||null}:x)}))}/><button className={buttonClass} onClick={()=>setEditingMilestones(v=>({...v,[p.id]:milestones.filter((_,j)=>j!==i)}))}>Remove</button></div>)}<div className="mt-2 flex flex-wrap gap-2"><input className={inputClass+' max-w-lg'} placeholder="New milestone" value={milestoneDrafts[p.id]||''} onChange={e=>setMilestoneDrafts(v=>({...v,[p.id]:e.target.value}))}/><button className={buttonClass} onClick={()=>void addMilestone(p)}>Add milestone</button>{editingMilestones[p.id]&&<button className={primaryClass} onClick={()=>void saveMilestones(p)}>Save milestone changes</button>}</div></div>
        </article>})}</div>}
      </section>
    </>}
    <p className="text-xs text-slate-500">Deleting a goal linked to an existing plan is blocked by the server. Plan edits retain the existing approval workflow. Developer delivery and QA remain in their existing Taskmandu workflows.</p>
  </div>;
}
