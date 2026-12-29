import { useEffect, useMemo, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { HealthPill, ProgressBar, checklistOf, roadmapGoalSummary, roadmapPlanSummary, shortDate, type Summary } from './progress';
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

  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (key: string) => setOpen(v => ({ ...v, [key]: !v[key] }));

  const load = async (silent = false) => {
    if (!silent) setLoading(true); setError('');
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
  const tickMilestone = async (p: PmOperationPlan, m: PmRoadmapItem, done: boolean) => {
    try { await pmApi.updateRoadmapItem(p.id, m.id, { status: done ? 'completed' : 'planned' }); await load(true); }
    catch (e: any) { setError(e?.response?.data?.message || 'Unable to update milestone.'); }
  };
  const tickTask = async (p: PmOperationPlan, index: number, item: number, text: string, done: boolean) => {
    try { await pmApi.tickOperationPlan(p.id, { kind: 'task', index, item, text, done }); await load(true); }
    catch (e: any) { setError(e?.response?.data?.message || 'Unable to tick item.'); await load(true); }
  };
  const saveMilestones = async (p: PmOperationPlan) => {
    const edited = editingMilestones[p.id] || [];
    const original = p.roadmap_items || [];
    try {
      await Promise.all(original.filter(item => !edited.some(next => next.id === item.id)).map(item => pmApi.deleteRoadmapItem(p.id, item.id)));
      await Promise.all(edited.map(item => pmApi.updateRoadmapItem(p.id, item.id, {
        title: item.title, target_date: item.target_date, status: item.status,
        goal_id: item.goal_id, description: item.description, success_measure: item.success_measure, task_card_id: item.task_card_id,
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

  const patchDraft = (p: PmOperationPlan, list: PmRoadmapItem[]) => setEditingMilestones(v => ({ ...v, [p.id]: list }));
  const stopEditing = (id: number) => setEditingMilestones(v => { const next = { ...v }; delete next[id]; return next; });

  const goalRows = visibleGoals.map(g => ({ g, summary: roadmapGoalSummary(g, plans) }));
  const planRows = visiblePlans.map(p => ({ p, summary: roadmapPlanSummary(p) }));

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <select aria-label="Filter roadmap by business" className={inputClass+' max-w-xs'} value={businessFilter} onChange={e=>setBusinessFilter(e.target.value)}><option value="all">All businesses</option><option value="none">Group-wide / no business</option>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <div className="flex gap-2"><button className={primaryClass} onClick={()=>{setEditingGoal(null);setGoalForm(emptyGoal());}}>+ New goal</button><button className={buttonClass} onClick={()=>{setEditingPlan(null);setPlanForm(emptyPlan());}}>+ New plan</button></div>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {goalEditor}{planEditor}
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading roadmap…</p> : <>
      <HealthTracker plans={visiblePlans} goals={goalRows.map(r => r.summary)} summaries={planRows.map(r => r.summary)}/>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <h3 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Goals ({goalRows.length})</h3>
        {!goalRows.length && <p className="px-4 py-5 text-sm text-slate-500">No goals yet.</p>}
        <ul className="divide-y divide-slate-100">{goalRows.map(({ g, summary }) => <li key={g.id} className="px-4 py-2.5">
          <Row open={!!open['g'+g.id]} onToggle={()=>toggle('g'+g.id)} title={g.title} meta={`${businessName(g.business_id)}${g.target_date ? ' · due ' + shortDate(g.target_date) : ''}`} summary={summary}/>
          {open['g'+g.id] && <div className="mt-2 space-y-2 pl-5 text-sm text-slate-700">
            {g.description && <p>{g.description}</p>}
            {g.source_notes && <p className="whitespace-pre-wrap text-xs text-slate-500">{g.source_notes}</p>}
            <p className="text-xs text-slate-500">{g.start_date||'Start TBD'} → {g.target_date||'Target TBD'} · {g.effective_priority} priority · {g.status}</p>
            <div className="flex gap-2"><button className={smallClass} onClick={()=>editGoal(g)}>Edit</button><button className={smallClass} onClick={()=>void removeGoal(g)}>Delete</button></div>
          </div>}
        </li>)}</ul>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <h3 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Plans ({planRows.length})</h3>
        {!planRows.length && <p className="px-4 py-5 text-sm text-slate-500">No plans yet.</p>}
        <ul className="divide-y divide-slate-100">{[...planRows].sort((a,b)=>(a.p.start_date||'9999').localeCompare(b.p.start_date||'9999')).map(({ p, summary }) => {
          const editing = editingMilestones[p.id];
          const milestones = editing || [...(p.roadmap_items || [])].sort((a,b)=>a.sequence-b.sequence);
          const linked = p.linked_goals || [];
          return <li key={p.id} className="px-4 py-2.5">
            <Row open={!!open['p'+p.id]} onToggle={()=>toggle('p'+p.id)} title={p.title} meta={`${businessName(p.business_id)}${p.target_date ? ' · due ' + shortDate(p.target_date) : ''}`} summary={summary}/>
            {open['p'+p.id] && <div className="mt-2 space-y-2 pl-5">
              {p.objective && <p className="text-sm text-slate-700">{p.objective}</p>}
              {linked.length > 0 && <p className="text-xs text-slate-500" title={linked.map(g=>g.title).join('\n')}>Covers {linked.length} goal{linked.length>1?'s':''} · {p.status.replaceAll('_',' ')}</p>}
              {!editing && milestones.map(m => <label key={m.id} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={m.status==='completed'} onChange={e=>void tickMilestone(p, m, e.target.checked)}/>
                <span className={`min-w-0 flex-1 ${m.status==='completed'||m.status==='cancelled' ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{m.title}</span>
                {m.target_date && <span className={`shrink-0 text-xs ${m.status!=='completed' && m.status!=='cancelled' && m.target_date < new Date().toLocaleDateString('en-CA') ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>{shortDate(m.target_date)}</span>}
              </label>)}
              {!editing && p.proposed_tasks.map((t, ti) => <div key={ti}>
                <p className="text-xs font-semibold text-slate-600">{t.title}</p>
                {checklistOf(t).map((c, ci) => <label key={ci} className="mt-1 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={c.done} onChange={e=>void tickTask(p, ti, ci, c.text, e.target.checked)}/><span className={c.done?'text-slate-400 line-through':'text-slate-800'}>{c.text}</span></label>)}
              </div>)}
              {editing && editing.map((m,i) => <div key={m.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px_150px_auto]">
                <input aria-label="Milestone title" className={inputClass} value={m.title} onChange={e=>patchDraft(p, editing.map((x,j)=>j===i?{...x,title:e.target.value}:x))}/>
                <select aria-label="Milestone goal" className={inputClass} value={m.goal_id ?? ''} onChange={e=>patchDraft(p, editing.map((x,j)=>j===i?{...x,goal_id:e.target.value?Number(e.target.value):null}:x))}><option value="">No goal</option>{goals.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>
                <input aria-label="Milestone date" type="date" className={inputClass} value={m.target_date||''} onChange={e=>patchDraft(p, editing.map((x,j)=>j===i?{...x,target_date:e.target.value||null}:x))}/>
                <button className={smallClass} onClick={()=>patchDraft(p, editing.filter((_,j)=>j!==i))}>Remove</button>
              </div>)}
              {editing && <div className="flex flex-wrap gap-2"><button className={primaryClass} onClick={()=>void saveMilestones(p)}>Save milestones</button><button className={buttonClass} onClick={()=>stopEditing(p.id)}>Cancel</button></div>}
              {!editing && <div className="flex flex-wrap items-center gap-2 pt-1">
                <input className={inputClass+' max-w-sm'} placeholder="New milestone" value={milestoneDrafts[p.id]||''} onChange={e=>setMilestoneDrafts(v=>({...v,[p.id]:e.target.value}))} onKeyDown={e=>{ if (e.key==='Enter') void addMilestone(p); }}/>
                <button className={smallClass} onClick={()=>void addMilestone(p)}>Add</button>
                {milestones.length > 0 && <button className={smallClass} onClick={()=>patchDraft(p, milestones)}>Edit milestones</button>}
                <button className={smallClass} onClick={()=>editPlan(p)}>Edit plan</button>
                <button className={smallClass} onClick={()=>void removePlan(p)}>Delete plan</button>
              </div>}
            </div>}
          </li>;
        })}</ul>
      </section>
    </>}
  </div>;
}

const smallClass = 'rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50';

function Row({ open, onToggle, title, meta, summary }: { open: boolean; onToggle: () => void; title: string; meta: string; summary: Summary }) {
  return <button type="button" aria-expanded={open} onClick={onToggle} className="grid w-full items-center gap-x-3 gap-y-1 text-left sm:grid-cols-[minmax(0,1fr)_180px_130px]">
    <span className="min-w-0"><span className="text-sm font-medium text-slate-900"><span className="mr-2 inline-block w-3 text-slate-400">{open ? '▾' : '▸'}</span>{title}</span><span className="block pl-5 text-xs text-slate-500">{meta}</span></span>
    <span className="flex items-center gap-2 pl-5 sm:pl-0">
      <span role="progressbar" aria-valuenow={summary.percent} aria-valuemin={0} aria-valuemax={100} className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200"><span className={`block h-full rounded-full ${summary.health==='off_track'?'bg-rose-500':summary.health==='at_risk'?'bg-amber-500':'bg-emerald-500'}`} style={{ width: `${summary.percent}%` }}/></span>
      <span className="w-9 text-right text-xs font-semibold text-slate-700">{summary.total ? `${summary.percent}%` : '–'}</span>
    </span>
    <span className="pl-5 sm:pl-0 sm:text-right"><HealthPill summary={summary}/></span>
  </button>;
}

/** One bar for everything in view, plus how many plans and goals need attention. */
function HealthTracker({ plans, goals, summaries }: { plans: PmOperationPlan[]; goals: Summary[]; summaries: Summary[] }) {
  const done = summaries.reduce((n, s) => n + s.done, 0);
  const total = summaries.reduce((n, s) => n + s.total, 0);
  const all = [...summaries, ...goals];
  const count = (h: Summary['health']) => all.filter(s => s.health === h).length;
  const health: Summary['health'] = !total ? null : count('off_track') ? 'off_track' : count('at_risk') ? 'at_risk' : done === total ? 'done' : count('on_track') ? 'on_track' : null;
  const today = new Date().toLocaleDateString('en-CA');
  const next = plans.flatMap(p => p.roadmap_items || []).filter(m => m.target_date && m.target_date >= today && m.status !== 'completed' && m.status !== 'cancelled').sort((a,b)=>a.target_date!.localeCompare(b.target_date!))[0];
  const chips: [string, number, string][] = [['Off track', count('off_track'), 'bg-rose-100 text-rose-700'], ['At risk', count('at_risk'), 'bg-amber-100 text-amber-800'], ['On track', count('on_track') + count('done'), 'bg-emerald-50 text-emerald-700'], ['Not started / not tracked', count(null), 'bg-slate-100 text-slate-600']];
  return <section aria-label="Health tracker" className="rounded-2xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Overall progress</h3><div className="flex flex-wrap gap-1.5">{chips.map(([name, n, tone]) => <span key={name} className={`rounded-full px-2 py-1 text-[11px] font-semibold ${tone}`}>{n} {name.toLowerCase()}</span>)}</div></div>
    <div className="mt-2"><ProgressBar summary={{ done, total, percent: total ? Math.round(done / total * 100) : 0, health, reason: '' }}/></div>
    {next && <p className="mt-2 text-xs text-slate-500">Next milestone: <span className="font-medium text-slate-700">{next.title}</span> · {shortDate(next.target_date!)}</p>}
  </section>;
}
