import { Icon } from '../ui/kit';
import { useEffect, useMemo, useRef, useState } from 'react';
import AttachFile from '@/Components/Pm/AttachFile';
import Linkify from '../Linkify';
import { pmApi, type RoadmapWeek } from '../../../lib/pmApi';
import PopupForm from './PopupForm';
import PasteFill from './PasteFill';
import PlanImportModal from './PlanImportModal';
import { GOAL_TEMPLATE, PLAN_TEMPLATE, fillGoalForm, fillPlanForm } from '../../../lib/planImport';
import { TaskComposerModal, useTaskContext } from '../TaskComposer';
import PlanTaskEditor from './PlanTaskEditor';
import { useArchived } from './useArchived';
import GoalBudget from './GoalBudget';
import HoursPlanner from './HoursPlanner';
import { DEFAULT_NPR_PER_AUD, aud, goalMoney, goalTasks, hoursShort, taskHours } from '../../../lib/goalBudget';
import { mergePeople, type Staff } from '../../../lib/pmPlan';
import { blankSubtask } from '../../../lib/briefHeuristics';
import { matchByName } from '../../../lib/planImport';
import MilestoneList, { NO_FILTERS, applyFilters, dueOf, isClosed, isFiltering, type MilestoneSort } from './MilestoneList';
import RoadmapSortableList from './RoadmapSortableList';
import { applyOrder } from './applyOrder';
import Menu from './Menu';
import { qaMenuItems } from '../PlanManager/shared';
import { nextOpenWeekStart } from '../../../lib/pmPlan';
import { HealthPill, ProgressBar, awaitingQa, itemFinished, roadmapGoalSummary, roadmapPlanSummary, shortDate, type Summary } from './progress';
import type { PmBusiness, PmOperationGoal, PmOperationGoalInput, PmMilestoneTask, PmOperationPlan, PmRoadmapItem } from '../../../types/pm';

type GoalForm = {
  title: string; business_id: string; description: string; goal_type: PmOperationGoalInput['goal_type'];
  start_date: string; target_date: string; priority: PmOperationGoalInput['priority'];
  status: PmOperationGoalInput['status']; source_notes: string;
  price: string; gst_included: boolean; margin_pct: string; other_costs: string; npr_per_aud: string;
};
type PlanForm = {
  title: string; business_id: string; goal_id: string; goal_ids: string[]; start_date: string; target_date: string;
  priority: PmOperationPlan['priority']; objective: string; background: string; proposed_approach: string;
  expected_outcomes: string; risks: string; resource_requirements: string;
};
const emptyGoal = (): GoalForm => ({ title: '', business_id: '', description: '', goal_type: 'business_goal', start_date: '', target_date: '', priority: 'high', status: 'active', source_notes: '', price: '', gst_included: true, margin_pct: '', other_costs: '', npr_per_aud: String(DEFAULT_NPR_PER_AUD) });
const emptyPlan = (): PlanForm => ({ title: '', business_id: '', goal_id: '', goal_ids: [], start_date: '', target_date: '', priority: 'high', objective: '', background: '', proposed_approach: '', expected_outcomes: '', risks: '', resource_requirements: '' });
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
  const { employees, projects: taskProjects, ready: staffReady } = useTaskContext();
  const [formError, setFormError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importNote, setImportNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [taskFor, setTaskFor] = useState<{ plan: PmOperationPlan; milestone: PmRoadmapItem; goal: PmOperationGoal | null } | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const archive = useArchived(filters.q);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [savedStaff, setSavedStaff] = useState<Staff[]>([]);
  const people = useMemo(() => mergePeople(savedStaff, employees), [savedStaff, employees]);
  const [planning, setPlanning] = useState<number | null>(null);
  const [week, setWeek] = useState<RoadmapWeek>({ weeks: [], starts: [], items: {} });
  const [weekPick, setWeekPick] = useState('new');
  const [bulk, setBulk] = useState<number[] | null>(null);
  const [pushing, setPushing] = useState(false);
  const initialForm = useRef('');
  /** Opens a popup and remembers what it started with, so closing only asks when something changed. */
  const openForm = <T,>(set: (form: T) => void, form: T) => { initialForm.current = JSON.stringify(form); setFormError(''); set(form); };
  const dirty = (form: unknown) => JSON.stringify(form) !== initialForm.current;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  /** While a plan is dragged, tall rows are collapsed so the drop target is easy to hit. */
  const [dragging, setDragging] = useState(false);
  /** The goal being looked at. Nothing picked shows the goal list on a phone, the first goal on a wide screen. */
  const [selected, setSelected] = useState<number | 'loose' | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  /** Below the two-column breakpoint the list and the goal replace each other, so start each at its top. */
  const show = (id: number | 'loose' | null) => {
    setSelected(id);
    if (window.innerWidth < 1024) requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start' }));
  };
  const toggle = (key: string) => setOpen(v => ({ ...v, [key]: !v[key] }));

  const load = async (silent = false) => {
    if (!silent) setLoading(true); setError('');
    archive.reset();
    try {
      // The weekly plan is extra information; the roadmap still works if it cannot be read.
      const weekReq = pmApi.roadmapWeek().then(({ data }) => setWeek(data)).catch(() => {});
      const [g, p, b] = await Promise.all([pmApi.operationGoals(), pmApi.operationPlans(), pmApi.businesses()]);
      setGoals(g.data.goals); setPlans(p.data.plans); setBusinesses(b.data.businesses);
      await weekReq;
      // Staff costs live in the Plan manager; only goal budgets need them.
      await pmApi.planManager().then(({ data }) => setSavedStaff(data.doc?.staff ?? [])).catch(() => { if (g.data.goals.some(x => x.budget)) setError('Unable to load staff costs, so budget figures are incomplete.'); });
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to load strategic roadmap records.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const refresh = () => { void load(true); };
    window.addEventListener('pm:operations-imported', refresh);
    return () => window.removeEventListener('pm:operations-imported', refresh);
  }, []);

  const visibleGoals = useMemo(() => businessFilter === 'all' ? goals : goals.filter(g => String(g.business_id ?? 'none') === businessFilter), [goals, businessFilter]);
  const visiblePlans = useMemo(() => businessFilter === 'all' ? plans : plans.filter(p => String(p.business_id ?? 'none') === businessFilter || goals.some(g => g.business_id === Number(businessFilter) && ((p.goal_id === g.id) || (p.goal_ids || []).includes(g.id)))), [plans, goals, businessFilter]);
  const businessName = (id: number | null) => id === null ? 'No business linked' : businesses.find(b => b.id === id)?.name || 'Business';

  const saveGoal = async () => {
    if (!goalForm?.title.trim()) return setFormError('Enter a goal title.');
    const { price, gst_included, margin_pct, other_costs, npr_per_aud, ...fields } = goalForm;
    if (price !== '' && (margin_pct === '' || !(Number(npr_per_aud) > 0))) return setFormError('To save a budget, enter the target margin and the exchange rate.');
    setSaving(true); setFormError('');
    const budget = price === '' ? null : { price: Number(price), gst_included, margin_pct: Number(margin_pct), other_costs: other_costs === '' ? null : Number(other_costs), npr_per_aud: Number(npr_per_aud) };
    const payload: PmOperationGoalInput = { ...fields, budget, title: goalForm.title.trim(), business_id: goalForm.business_id ? Number(goalForm.business_id) : null, start_date: goalForm.start_date || null, target_date: goalForm.target_date || null };
    try {
      if (editingGoal) await pmApi.updateOperationGoal(editingGoal, payload);
      else await pmApi.createOperationGoal(payload);
      setGoalForm(null); setEditingGoal(null); await load(true);
    } catch (e: any) { setFormError(e?.response?.data?.message || 'Unable to save goal.'); }
    finally { setSaving(false); }
  };
  const editGoal = (g: PmOperationGoal) => {
    setEditingGoal(g.id); openForm(setGoalForm, { title:g.title, business_id:g.business_id ? String(g.business_id) : '', description:g.description || '', goal_type:g.goal_type, start_date:g.start_date || '', target_date:g.target_date || '', priority:g.priority, status:g.status, source_notes:g.source_notes || '', price:g.budget ? String(g.budget.price) : '', gst_included:g.budget?.gst_included ?? true, margin_pct:g.budget ? String(g.budget.margin_pct) : '', other_costs:g.budget?.other_costs != null ? String(g.budget.other_costs) : '', npr_per_aud:String(g.budget?.npr_per_aud ?? DEFAULT_NPR_PER_AUD) });
  };
  const removeGoal = async (g: PmOperationGoal) => {
    if (!window.confirm(`Delete goal "${g.title}"? Linked goals may be protected by the server.`)) return;
    setError('');
    try { await pmApi.deleteOperationGoal(g.id); await load(); } catch (e: any) { setError(e?.response?.data?.message || 'Unable to delete goal.'); }
  };

  const createPlanForGoal = (g: PmOperationGoal) => {
    setEditingPlan(null);
    openForm(setPlanForm, {
      ...emptyPlan(),
      business_id: g.business_id ? String(g.business_id) : '',
      goal_id: String(g.id),
      goal_ids: [String(g.id)],
      start_date: g.start_date || '',
      target_date: g.target_date || '',
      priority: g.priority,
    });
  };

  const reorderGoals = async (ids: number[]) => {
    setGoals(applyOrder([...goals].sort((a, b) => a.sequence - b.sequence || a.id - b.id), ids));
    try { await pmApi.reorderOperationGoals(ids); }
    catch (e: any) { await load(true); setError(e?.response?.data?.message || 'Unable to save goal order.'); }
  };

  const savePlan = async () => {
    if (!planForm?.title.trim()) return setFormError('Enter a plan title.');
    setSaving(true); setFormError('');
    const existing = editingPlan ? plans.find(p => p.id === editingPlan) : undefined;
    const payload = { ...planForm, title: planForm.title.trim(), business_id: planForm.business_id ? Number(planForm.business_id) : null, goal_id: planForm.goal_id ? Number(planForm.goal_id) : null, goal_ids: planForm.goal_ids.map(Number), start_date: planForm.start_date || null, target_date: planForm.target_date || null, proposed_tasks: existing?.proposed_tasks || [], timeline: existing?.timeline || [], resource_requirements: planForm.resource_requirements.trim() || null, additional_notes: existing?.additional_notes || null } as any;
    try {
      if (editingPlan) await pmApi.updateOperationPlan(editingPlan, payload);
      else await pmApi.createOperationPlan(payload);
      setPlanForm(null); setEditingPlan(null); await load(true);
    } catch (e: any) { setFormError(e?.response?.data?.message || 'Unable to save plan.'); }
    finally { setSaving(false); }
  };
  const editPlan = (p: PmOperationPlan) => {
    setEditingPlan(p.id); openForm(setPlanForm, { title:p.title, business_id:p.business_id ? String(p.business_id) : '', goal_id:p.goal_id ? String(p.goal_id) : '', goal_ids:(p.goal_ids || []).map(String), start_date:p.start_date || '', target_date:p.target_date || '', priority:p.priority, objective:p.objective || '', background:p.background || '', proposed_approach:p.proposed_approach || '', expected_outcomes:p.expected_outcomes || '', risks:p.risks || '', resource_requirements:p.resource_requirements || '' });
  };
  const removePlan = async (p: PmOperationPlan) => {
    const count = p.roadmap_items?.length ?? 0;
    const goalCount = new Set((p.roadmap_items ?? []).map(m => m.goal_id).filter(Boolean)).size;
    if (!window.confirm(`Delete plan "${p.title}" and all ${count} of its tasks${goalCount > 1 ? `, across ${goalCount} goals` : ''}?`)) return;
    try { await pmApi.deleteOperationPlan(p.id); await load(); } catch (e: any) { setError(e?.response?.data?.message || 'Unable to delete plan.'); }
  };
  const NEXT: Record<string, { to: string; label: string }[]> = {
    draft: [{ to: 'submitted_for_approval', label: 'Submit for boss review' }],
    submitted_for_approval: [{ to: 'approved', label: 'Record approval' }, { to: 'changes_requested', label: 'Request changes' }, { to: 'rejected', label: 'Record rejection' }],
    changes_requested: [{ to: 'submitted_for_approval', label: 'Re-submit for review' }],
    approved: [{ to: 'in_progress', label: 'Start execution' }],
    in_progress: [{ to: 'completed', label: 'Mark completed' }],
  };
  const changeStatus = async (p: PmOperationPlan, status: string, label: string) => {
    let feedback: string | null = null;
    if (['changes_requested', 'rejected'].includes(status)) { feedback = window.prompt(`${label}: note for the team (optional)`, p.boss_comments ?? ''); if (feedback === null) return; }
    try { await pmApi.transitionOperationPlan(p.id, { status, ...(feedback ? { boss_feedback: feedback } : {}) }); await load(true); if (status === 'submitted_for_approval') window.dispatchEvent(new CustomEvent('pm:plan-submitted', { detail: p.id })); }
    catch (e: any) { setError(e?.response?.data?.message || 'Unable to change the plan status.'); }
  };
  const move = async (kind: 'plans' | 'goals', id: number, to: 'archive' | 'restore') => {
    try { await (to === 'archive' ? pmApi.archiveOperation(kind, id) : pmApi.restoreOperation(kind, id)); await load(true); }
    catch (e: any) { setError(e?.response?.data?.message || `Unable to ${to}.`); }
  };
  const copyPlan = async (p: PmOperationPlan) => {
    try { await pmApi.duplicateOperationPlan(p.id); await load(true); }
    catch (e: any) { setError(e?.response?.data?.message || 'Unable to duplicate the plan.'); }
  };

  const reorderPlans = async (ids: number[]) => {
    setPlans(applyOrder([...plans].sort((a, b) => a.sequence - b.sequence || a.id - b.id), ids));
    try { await pmApi.reorderOperationPlans(ids); }
    catch (e: any) { await load(true); setError(e?.response?.data?.message || 'Unable to save plan order.'); }
  };
  const tickMilestone = async (p: PmOperationPlan, m: PmRoadmapItem, done: boolean) => {
    try { await pmApi.updateRoadmapItem(p.id, m.id, { status: done ? 'completed' : 'planned' }); await load(true); }
    catch (e: any) { setError(e?.response?.data?.message || 'Unable to update task.'); }
  };
  const [editingTask, setEditingTask] = useState<{ plan: PmOperationPlan; milestone?: PmRoadmapItem; goalId?: number } | null>(null);
  const editMilestone = (plan: PmOperationPlan, milestone?: PmRoadmapItem, goalId?: number) => setEditingTask({ plan, milestone, goalId });

  const goalEditor = goalForm && <PopupForm title={editingGoal ? 'Edit goal' : 'New goal'} dirty={dirty(goalForm)} saving={saving} saveLabel="Save goal" error={formError} onSave={() => void saveGoal()} onClose={() => { setGoalForm(null); setEditingGoal(null); }}>
    <PasteFill template={GOAL_TEMPLATE} onFill={t => { const r = fillGoalForm(t, businesses); setGoalForm(f => f && ({ ...f, ...r.patch } as GoalForm)); return r; }}/>
    <div className="grid gap-3 md:grid-cols-2">
      <input className={inputClass} placeholder="Goal title" value={goalForm.title} onChange={e=>setGoalForm({...goalForm,title:e.target.value})}/>
      <select className={inputClass} value={goalForm.business_id} onChange={e=>setGoalForm({...goalForm,business_id:e.target.value})}><option value="">No business linked</option>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <select className={inputClass} value={goalForm.goal_type} onChange={e=>setGoalForm({...goalForm,goal_type:e.target.value as GoalForm['goal_type']})}><option value="business_goal">Business goal</option><option value="marketing">Marketing</option><option value="launch">Launch</option><option value="event">Event</option><option value="deadline">Deadline</option><option value="opportunity">Opportunity</option><option value="decision">Decision</option><option value="other">Other</option></select>
      <select className={inputClass} value={goalForm.priority} onChange={e=>setGoalForm({...goalForm,priority:e.target.value as GoalForm['priority']})}><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="auto">Automatic</option></select>
      <label className="text-xs text-slate-600">Start date<input type="date" className={inputClass} value={goalForm.start_date} onChange={e=>setGoalForm({...goalForm,start_date:e.target.value})}/></label>
      <label className="text-xs text-slate-600">Target date<input type="date" className={inputClass} value={goalForm.target_date} onChange={e=>setGoalForm({...goalForm,target_date:e.target.value})}/></label>
      <select className={inputClass} value={goalForm.status} onChange={e=>setGoalForm({...goalForm,status:e.target.value as GoalForm['status']})}><option value="active">Active</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={3} placeholder="Description / intended business outcome" value={goalForm.description} onChange={e=>setGoalForm({...goalForm,description:e.target.value})}/><AttachFile/></div>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={2} placeholder="Research notes / success measures" value={goalForm.source_notes} onChange={e=>setGoalForm({...goalForm,source_notes:e.target.value})}/><AttachFile/></div>
      <fieldset className="grid gap-3 rounded-lg border border-slate-200 p-3 md:col-span-2 md:grid-cols-2">
        <legend className="px-1 text-xs font-semibold text-slate-700">Budget (optional)</legend>
        <label className="text-xs text-slate-600">Price (A$)<input type="number" min={0} step="0.01" className={inputClass} value={goalForm.price} onChange={e=>setGoalForm({...goalForm,price:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Target margin (%)<input type="number" min={0} max={100} step="0.1" placeholder="e.g. 40" className={inputClass} value={goalForm.margin_pct} onChange={e=>setGoalForm({...goalForm,margin_pct:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Other costs (A$): resources, office, tax<input type="number" min={0} step="0.01" className={inputClass} value={goalForm.other_costs} onChange={e=>setGoalForm({...goalForm,other_costs:e.target.value})}/></label>
        <label className="text-xs text-slate-600">NPR per A$1 (97.4 on 30 Dec 2026)<input type="number" min={0} step="0.01" className={inputClass} value={goalForm.npr_per_aud} onChange={e=>setGoalForm({...goalForm,npr_per_aud:e.target.value})}/></label>
        <label className="flex items-center gap-2 text-xs text-slate-600 md:col-span-2"><input type="checkbox" checked={goalForm.gst_included} onChange={e=>setGoalForm({...goalForm,gst_included:e.target.checked})}/>Price includes GST</label>
      </fieldset>
    </div>
  </PopupForm>;

  const planEditor = planForm && <PopupForm title={editingPlan ? 'Edit plan' : 'New plan'} dirty={dirty(planForm)} saving={saving} saveLabel="Save plan" error={formError} onSave={() => void savePlan()} onClose={() => { setPlanForm(null); setEditingPlan(null); }}>
    <PasteFill template={PLAN_TEMPLATE} onFill={t => { const r = fillPlanForm(t, businesses, goals); setPlanForm(f => f && ({ ...f, ...r.patch } as PlanForm)); return r; }}/>
    <div className="grid gap-3 md:grid-cols-2">
      <input className={inputClass} placeholder="Plan title (e.g. NOW – Foundations)" value={planForm.title} onChange={e=>setPlanForm({...planForm,title:e.target.value})}/>
      <select className={inputClass} value={planForm.business_id} onChange={e=>setPlanForm({...planForm,business_id:e.target.value})}><option value="">Group-wide / no business</option>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <select className={inputClass} value={planForm.goal_id} onChange={e=>setPlanForm({...planForm,goal_id:e.target.value})}><option value="">No primary goal</option>{goals.filter(g=>!planForm.business_id || g.business_id===Number(planForm.business_id)).map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>
      <label className="text-xs text-slate-600 md:col-span-2">Goals covered by this plan (select multiple)<select multiple className={inputClass+" min-h-28"} value={planForm.goal_ids} onChange={e=>setPlanForm({...planForm,goal_ids:Array.from(e.target.selectedOptions).map(o=>o.value)})}>{goals.filter(g=>!planForm.business_id || g.business_id===Number(planForm.business_id) || g.business_id===null).map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select></label>
      <select className={inputClass} value={planForm.priority} onChange={e=>setPlanForm({...planForm,priority:e.target.value as PlanForm['priority']})}><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="auto">Automatic</option></select>
      <label className="text-xs text-slate-600">Start date<input type="date" className={inputClass} value={planForm.start_date} onChange={e=>setPlanForm({...planForm,start_date:e.target.value})}/></label>
      <label className="text-xs text-slate-600">Target date<input type="date" className={inputClass} value={planForm.target_date} onChange={e=>setPlanForm({...planForm,target_date:e.target.value})}/></label>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={2} placeholder="Objective" value={planForm.objective} onChange={e=>setPlanForm({...planForm,objective:e.target.value})}/><AttachFile/></div>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={2} placeholder="Background / research context" value={planForm.background} onChange={e=>setPlanForm({...planForm,background:e.target.value})}/><AttachFile/></div>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={3} placeholder="Proposed approach" value={planForm.proposed_approach} onChange={e=>setPlanForm({...planForm,proposed_approach:e.target.value})}/><AttachFile/></div>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={2} placeholder="Expected outcomes" value={planForm.expected_outcomes} onChange={e=>setPlanForm({...planForm,expected_outcomes:e.target.value})}/><AttachFile/></div>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={2} placeholder="Risks and dependencies" value={planForm.risks} onChange={e=>setPlanForm({...planForm,risks:e.target.value})}/><AttachFile/></div>
      <div className="md:col-span-2"><textarea className={inputClass+' w-full'} rows={2} placeholder="Resources (people, tools, budget)" value={planForm.resource_requirements} onChange={e=>setPlanForm({...planForm,resource_requirements:e.target.value})}/><AttachFile/></div>
    </div>
  </PopupForm>;

  const goalRows = visibleGoals.map(g => ({ g, summary: roadmapGoalSummary(g, plans) })).sort((a,b)=>a.g.sequence-b.g.sequence || a.g.id-b.g.id);
  const sortedPlans = [...plans].sort((x,y)=>x.sequence-y.sequence || x.id-y.id);
  const milestonesOf = (p: PmOperationPlan) => [...(p.roadmap_items || [])].sort((x,y)=>x.sequence-y.sequence);
  const goalIds = new Set(goals.map(g => g.id));
  /** A plan shows under a goal with only that goal's milestones. Its checklists sit under its primary goal. */
  const groupsFor = (goalId: number) => sortedPlans
    .map(p => ({ p, milestones: milestonesOf(p).filter(m => m.goal_id === goalId), tasks: p.goal_id === goalId ? p.proposed_tasks : [] }))
    .filter(x => x.milestones.length || x.p.goal_id === goalId);
  /** Anything no goal would show: untagged milestones, and plans with nothing under any goal. */
  const looseGroups = sortedPlans.filter(p => visiblePlans.some(v => v.id === p.id)).map(p => {
    const all = milestonesOf(p);
    const milestones = all.filter(m => !m.goal_id || !goalIds.has(m.goal_id));
    const primary = !!p.goal_id && goalIds.has(p.goal_id);
    const shown = primary || all.some(m => m.goal_id && goalIds.has(m.goal_id));
    return { p, milestones, tasks: primary ? [] : p.proposed_tasks, shown };
  }).filter(x => x.milestones.length || !x.shown);

  const today = new Date().toLocaleDateString('en-CA');
  /** Every milestone with its plan and goal, in execution order. */
  const allRows = sortedPlans.filter(p => !p.archived_at).flatMap(p => milestonesOf(p).map(m => ({ plan: p, milestone: m, goal: goals.find(g => g.id === (m.goal_id ?? p.goal_id)) ?? null })));
  const pickedRows = allRows.filter(r => picked.includes(r.milestone.id));
  const owners = [...new Set(allRows.map(r => r.milestone.task_details?.owner_name).filter(Boolean) as string[])].sort();
  const narrowed = isFiltering(filters);
  const stopSelecting = () => { setSelecting(false); setPicked([]); };

  const reorder = async (plan: PmOperationPlan, ids: number[]) => {
    const moved = applyOrder(milestonesOf(plan), ids);
    setPlans(list => list.map(p => p.id === plan.id ? { ...p, roadmap_items: moved } : p));
    try { await pmApi.reorderRoadmapItems(plan.id, ids); }
    catch (e: any) { await load(true); setError(e?.response?.data?.message || 'Unable to save the new order.'); }
  };

  const addToWeek = async () => {
    if (!pickedRows.length) return;
    setPushing(true); setError(''); setImportNote(null);
    try {
      const { data } = await pmApi.addToRoadmapWeek({
        week_id: weekPick === 'new' || weekPick === 'backlog' ? null : Number(weekPick),
        new_week_start: weekPick === 'new' ? nextOpenWeekStart(week.starts.map(start => ({ start }))) : null,
        items: pickedRows.map(r => { const d = draftFor(r.plan, r.milestone, r.goal); return { id: r.milestone.id, who: d.assigneeId, project_id: d.projectId ?? null, project_name: d.projectName ?? r.milestone.task_details?.project_name ?? null, priority: d.priority }; }),
      });
      setWeek(data);
      setImportNote({ ok: !data.skipped.length, text: [`${data.added} added to the ${weekPick === 'backlog' ? 'Plan manager backlog' : 'weekly plan'}. Nothing was sent to Taskmandu.`, ...data.skipped.map(x => `Skipped ${x}`)].join('\n') });
      if (data.added) window.dispatchEvent(new Event('pm:plan-workspace-changed'));
      stopSelecting();
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to add to the weekly plan.'); }
    finally { setPushing(false); }
  };

  const createPicked = () => {
    const ready = pickedRows.filter(r => !r.milestone.task && !week.items[r.milestone.id] && !isClosed(r.milestone)).map(r => r.milestone.id);
    if (!ready.length) return setError('Nothing to create: the selected tasks are finished, already in Taskmandu, or in the weekly plan (send those from Plan manager).');
    const left = pickedRows.length - ready.length;
    const over = Math.max(0, ready.length - 30);
    setError('');
    setImportNote(left || over ? { ok: false, text: [left && `${left} left out: finished, already in Taskmandu or in the weekly plan.`, over && `${over} over the limit of 30. Select and send them again after this batch.`].filter(Boolean).join('\n') } : null);
    setBulk(ready.slice(0, 30));
  };

  const draftFor = (plan: PmOperationPlan, milestone: PmRoadmapItem, goal: PmOperationGoal | null) => {
    const business = businesses.find(b => b.id === (goal?.business_id ?? plan.business_id));
    const links = business?.project_links ?? [];
    const project = links.find(l => l.is_primary) ?? (links.length === 1 ? links[0] : undefined);
    const level = goal?.effective_priority ?? plan.priority;
    const t = milestone.task_details ?? {};
    const chosen = taskProjects.find(p => p._id === t.project_id) ?? matchByName(taskProjects, t.project_name);
    const ownerOf = (id?: string | null, name?: string | null) => id || matchByName(employees, name)?.employeeId || '';
    const due = t.due_date || milestone.target_date;
    const assigneeId = ownerOf(t.owner_id, t.owner_name);
    return {
      title: milestone.title,
      description: [milestone.description, milestone.success_measure ? `Success measure: ${milestone.success_measure}` : '', t.dependencies ? `Dependencies: ${t.dependencies}` : '', t.notes ? `Notes: ${t.notes}` : '', goal ? `Goal: ${goal.title}` : '', `Plan: ${plan.title}`].filter(Boolean).join('\n\n'),
      priority: t.priority ?? ((level === 'urgent' ? 'Critical' : level === 'high' ? 'High' : level === 'low' ? 'Low' : 'Medium') as 'Critical' | 'High' | 'Low' | 'Medium'),
      assigneeId,
      ...(t.estimate_hours != null ? { estimate_hours: t.estimate_hours } : {}),
      subtasks: (t.subtasks ?? []).map(x => blankSubtask({ title: x.title, assigneeId: ownerOf(x.owner_id, x.owner_name) || assigneeId, dueDate: x.due_date && x.due_date >= today ? x.due_date : '' })),
      ...(due && due >= today ? { dueDate: due } : {}),
      ...(chosen ? { projectId: chosen._id, projectName: chosen.name, projectConfirmed: true } : project ? { projectId: project.project_id, projectName: project.project_name, projectConfirmed: true } : {}),
    };
  };

  const planGroup = (p: PmOperationPlan, milestones: PmRoadmapItem[], goal: PmOperationGoal | null) => {
    const key = `${goal?.id ?? 'none'}:${p.id}`;
    if (p.archived_at) {
      const full = archive.plan(p);
      const items = [...(full.roadmap_items ?? [])].filter(m => milestones.some(x => x.id === m.id)).sort((a, b) => a.sequence - b.sequence);
      if (narrowed && !applyFilters(items, filters, today).length) return null;
      return <div key={p.id} className="rounded-xl border border-slate-200 bg-slate-50">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <button type="button" aria-expanded={!!open[key]} onClick={()=>toggle(key)} className="min-w-0 flex-1 text-left">
            <span className="text-sm font-semibold text-slate-600"><span className="mr-2 inline-block w-3 text-slate-400">{open[key]?'▾':'▸'}</span>{full.title}</span>
            <span className="block pl-5 text-xs text-slate-500">Archived · {p.status.replaceAll('_',' ')} · {items.filter(itemFinished).length}/{items.length} done</span>
          </button>
          <button className={smallClass} onClick={()=>void move('plans', p.id, 'restore')}>Restore</button>
          <button className={smallClass} onClick={()=>void copyPlan(p)}>Duplicate</button>
        </div>
        {open[key] && <div className="space-y-1 border-t border-slate-100 px-3 py-2 pl-8 text-sm text-slate-600">
          {full.objective && <p className="whitespace-pre-wrap break-words"><Linkify>{full.objective}</Linkify></p>}
          {items.map((m, i) => <p key={m.id}>{i + 1}. {m.title} <span className="text-xs text-slate-500">· {m.status.replaceAll('_',' ')}{m.task_details?.owner_name ? ` · ${m.task_details.owner_name}` : ''}</span></p>)}
        </div>}
      </div>;
    }
    const shown = !open[key] && !dragging;
    const matched = applyFilters(milestones, filters, today);
    const visible = matched.filter(m => !m.task?.archived);
    if (narrowed && !matched.length) return null;
    const order = milestonesOf(p);
    const nextId = order.find(m => !isClosed(m))?.id;
    const locked = p.status === 'rejected';
    const done = milestones.filter(itemFinished).length;
    const waiting = awaitingQa(milestones);
    const planCost = goal?.budget ? goalMoney(goal.budget, milestones.filter(m => m.status !== 'cancelled'), people) : null;
    const steps = (NEXT[p.status] ?? []).filter(n => !(n.to === 'completed' && milestones.length));
    const actions = [
      ...steps.slice(1).map(n => ({ label: n.label, onSelect: () => void changeStatus(p, n.to, n.label) })),
      { label: 'Edit plan', onSelect: () => editPlan(p) },
      { label: 'Duplicate', onSelect: () => void copyPlan(p) },
      { label: 'Delete plan', onSelect: () => void removePlan(p), danger: true },
    ];
    return <div key={p.id} className="rounded-xl border border-slate-200 bg-white">
      <div className="space-y-2 px-3 py-2.5">
        <div className="flex items-start gap-2">
          <button type="button" aria-expanded={shown} onClick={()=>toggle(key)} className="flex min-w-0 flex-1 gap-2 text-left">
            <span className="w-3 shrink-0 text-sm text-slate-400">{shown?'▾':'▸'}</span>
            <span className="min-w-0">
              <span className="block break-words text-sm font-semibold text-slate-800">{p.title}</span>
              <span className="block text-xs text-slate-500">{p.start_date ? shortDate(p.start_date) : 'Start TBD'} – {p.target_date ? shortDate(p.target_date) : 'no end date'} · {p.status.replaceAll('_',' ')}{milestones.length ? ` · ${done}/${milestones.length} done` : ''}{waiting ? ` · ${waiting} awaiting QA` : ''}{planCost ? ` · ${hoursShort(planCost.hoursPlanned)}h · ${aud(planCost.plannedLabour)} labour` : ''}</span>
            </span>
          </button>
          <Menu label={`More actions for ${p.title}`} items={actions}/>
        </div>
        {milestones.length > 0 && <div className="pl-5"><ProgressBar summary={{ ...roadmapPlanSummary(p), reason: '' }}/></div>}
        {steps[0] && <div className="pl-5"><button className={smallClass} onClick={()=>void changeStatus(p, steps[0].to, steps[0].label)}>{steps[0].label}</button></div>}
      </div>
      {shown && <div className="border-t border-slate-100 px-2 py-1 sm:px-3">
        {matched.length > visible.length && <p className="py-1 text-xs text-slate-500">{matched.length - visible.length} archived task(s) hidden, still counted. See Archive in the sidebar.</p>}
        <div className="divide-y divide-slate-100">
          <MilestoneList items={visible} draggable={filters.sort === 'sequence' && !locked && !selecting} onReorder={ids => void reorder(p, ids)} render={m => <div className="flex items-start gap-2 py-2 text-sm">
            {selecting && <input type="checkbox" aria-label={`Select: ${m.title}`} className="mt-0.5 h-4 w-4 shrink-0 rounded border-indigo-400 text-indigo-600" checked={picked.includes(m.id)} onChange={e=>setPicked(v => e.target.checked ? [...v, m.id] : v.filter(id => id !== m.id))}/>}
            <input type="checkbox" aria-label={`Complete: ${m.title}`} className="mt-0.5 h-4 w-4 shrink-0" checked={m.status==='completed'} disabled={!!m.task} title={m.task ? `Follows the task (${m.task.status})` : undefined} onChange={e=>void tickMilestone(p, m, e.target.checked)}/>
            <div className="min-w-0 flex-1 space-y-1">
              <button type="button" title="Edit task" onClick={()=>editMilestone(p, m)} className={`block w-full break-words text-left hover:underline ${m.status==='completed'||m.status==='cancelled' ? 'text-slate-400 line-through' : 'text-slate-800'}`}><span className="mr-1 text-xs tabular-nums text-slate-400">{order.findIndex(x => x.id === m.id) + 1}.</span>{m.title}</button>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                {m.id === nextId && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">Next</span>}
                {week.items[m.id] && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{week.items[m.id].week ?? 'Plan manager'}{week.items[m.id].sent ? ' · sent' : ''}</span>}
                {dueOf(m) && <span className={!isClosed(m) && dueOf(m) < today ? 'font-semibold text-rose-600' : ''}>{shortDate(dueOf(m))}</span>}
                {m.task_details?.owner_name && <span>{m.task_details.owner_name}</span>}
                {taskHours(m) > 0 && <span className="tabular-nums">{hoursShort(taskHours(m))}h</span>}
                {m.task && <a href={m.task.url || undefined} target="_blank" rel="noreferrer" title={m.task.title} className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">Task: {m.task.in_review ? 'In Review' : m.task.status}{m.task.assignee ? ` · ${m.task.assignee}` : ''}</a>}
                <span className="ml-auto flex gap-1.5">
                  {!m.task && !isClosed(m) && !week.items[m.id] && <button type="button" className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-100" onClick={()=>setTaskFor({ plan: p, milestone: m, goal })}>Send to Taskmandu</button>}
                  <Menu label={`Actions for ${m.title}`} items={[{ label: 'Edit', onSelect: () => editMilestone(p, m) }, ...qaMenuItems(m.task?.task_id, !!m.task?.in_review)]} />
                </span>
              </div>
            </div>
          </div>}/>
        </div>
        <button className={smallClass+' my-2'} onClick={()=>editMilestone(p, undefined, goal?.id)}>+ Add task</button>
      </div>}
    </div>;
  };

  const matching = (list: PmRoadmapItem[]) => applyFilters(list, filters, today).length;
  /** Totals above use every row; only the lists leave archived ones out. */
  const listedGoals = goalRows.filter(({ g }) => archive.goalShown(g));
  const listedLoose = looseGroups.filter(x => archive.planShown(x.p));
  const shownPlansOf = (goalId: number) => groupsFor(goalId).filter(x => archive.planShown(x.p));
  const shownGoals = narrowed ? listedGoals.filter(({ g }) => shownPlansOf(g.id).some(x => matching(x.milestones))) : listedGoals;
  const shownLoose = narrowed ? listedLoose.filter(x => matching(x.milestones)) : listedLoose;
  const archivedCount = plans.filter(p => p.archived_at).length + goals.filter(g => g.archived_at).length;
  const shownIds = [...shownGoals.flatMap(({ g }) => shownPlansOf(g.id).filter(x => !x.p.archived_at).flatMap(x => applyFilters(x.milestones, filters, today))), ...shownLoose.filter(x => !x.p.archived_at).flatMap(x => applyFilters(x.milestones, filters, today))].map(m => m.id);
  const filterClass = 'min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700';
  const activeFilters = [filters.status !== 'all', filters.owner !== 'all', filters.due !== 'all', filters.sort !== 'sequence'].filter(Boolean).length;
  /** Searching, filtering and selecting work across every goal, so they replace the list and detail with one column. */
  const acrossGoals = narrowed || selecting;
  const picking = selected === 'loose' ? (shownLoose.length ? selected : null) : (shownGoals.some(x => x.g.id === selected) ? selected : null);
  const current = picking ?? shownGoals[0]?.g.id ?? (shownLoose.length ? 'loose' as const : null);
  /** On a phone or tablet an opened goal gets the whole screen: the toolbar and totals stay with the list. */
  const inGoal = !acrossGoals && picking !== null;

  const goalDetail = ({ g, summary }: { g: PmOperationGoal; summary: Summary }, full: boolean) => {
    const goalPlans = shownPlansOf(g.id);
    const info = archive.goal(g);
    const long = (info.description?.length ?? 0) + (info.source_notes?.length ?? 0) > 180;
    const expanded = !!open['d'+g.id];
    const money = g.budget ? goalMoney(g.budget, goalTasks(g.id, plans), people) : null;
    return <div className="space-y-3">
      <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="break-words text-base font-semibold text-slate-900">{g.title}</h3>
            <p className="text-xs text-slate-500">{g.archived_at ? 'Archived · ' : ''}{businessName(g.business_id)} · {g.start_date ? shortDate(g.start_date) : 'Start TBD'} → {g.target_date ? shortDate(g.target_date) : 'Target TBD'} · {g.effective_priority} priority · {g.status}</p>
          </div>
          <span className="shrink-0"><HealthPill summary={summary}/></span>
        </div>
        <ProgressBar summary={summary}/>
        {full && (info.description || info.source_notes) && <div className="text-sm text-slate-700 [overflow-wrap:anywhere]">
          <div className={long && !expanded ? 'line-clamp-2' : 'space-y-1'}>
            {info.description && <p className="whitespace-pre-wrap"><Linkify>{info.description}</Linkify></p>}
            {info.source_notes && <p className="whitespace-pre-wrap text-xs text-slate-500"><Linkify>{info.source_notes}</Linkify></p>}
          </div>
          {long && <button type="button" className="text-xs font-semibold text-indigo-700 hover:underline" onClick={()=>toggle('d'+g.id)}>{expanded ? 'Show less' : 'Show more'}</button>}
        </div>}
        {g.archived_at
          ? <button className={smallClass} onClick={()=>void move('goals', g.id, 'restore')}>Restore goal</button>
          : <div className="flex flex-wrap items-center gap-2">
            <button className={primaryClass + ' py-1.5'} onClick={()=>createPlanForGoal(g)}>+ New plan</button>
            <button className={buttonClass + ' hidden py-1.5 sm:inline-block'} onClick={()=>setPlanning(g.id)}>Plan hours</button>
            <span className="ml-auto"><Menu label={`More actions for ${g.title}`} items={[{ label: 'Edit goal', onSelect: () => editGoal(g) }, { label: 'Plan hours', onSelect: () => setPlanning(g.id) }, { label: 'Delete goal', onSelect: () => void removeGoal(g), danger: true }]}/></span>
          </div>}
      </section>
      {full && g.budget && money && <div className="rounded-2xl border border-slate-200 bg-white">
        <button type="button" aria-expanded={!!open['b'+g.id]} onClick={()=>toggle('b'+g.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left text-sm sm:px-4">
          <span className="font-semibold text-slate-900"><span className="mr-2 inline-block w-3 text-slate-400">{open['b'+g.id] ? '▾' : '▸'}</span>Budget</span>
          <span className="text-xs text-slate-500">{aud(money.spent)} of {aud(money.spendable)} spent · {hoursShort(money.hoursUsed)} of {hoursShort(money.hoursAvailable)} h used</span>
          {money.warnings.length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{money.warnings.length} warning{money.warnings.length === 1 ? '' : 's'}</span>}
        </button>
        {open['b'+g.id] && <div className="px-2 pb-2"><GoalBudget budget={g.budget} money={money}/></div>}
      </div>}
      {goalPlans.length > 0
        ? <RoadmapSortableList
            items={goalPlans}
            getId={item => item.p.id}
            disabled={acrossGoals}
            rowClassName="pb-3"
            onReorder={ids => void reorderPlans(ids)}
            onDragState={setDragging}
            render={item => planGroup(item.p, item.milestones, g)}
          />
        : <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">{groupsFor(g.id).length ? 'Its plans are archived.' : 'No plan yet. Use “+ New plan” to create the first plan for this goal.'}</p>}
    </div>;
  };

  const looseDetail = <section className="space-y-2">
    <h3 className="px-1 text-sm font-semibold">Not under a goal</h3>
    <RoadmapSortableList
      items={shownLoose}
      getId={item => item.p.id}
      disabled={acrossGoals}
      rowClassName="pb-3"
      onReorder={ids => void reorderPlans(ids)}
      onDragState={setDragging}
      render={item => planGroup(item.p, item.milestones, null)}
    />
  </section>;

  return <div ref={top} className="scroll-mt-20 space-y-4">
    <div className={`${inGoal ? 'hidden lg:flex' : 'flex'} items-center gap-2`}>
      <select aria-label="Filter roadmap by business" className={inputClass+' min-w-0 flex-1 sm:max-w-xs'} value={businessFilter} onChange={e=>{setBusinessFilter(e.target.value);setSelected(null);}}><option value="all">All businesses</option><option value="none">Group-wide / no business</option>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <span className="hidden flex-1 sm:block"/>
      <button className={primaryClass+' shrink-0'} onClick={()=>{setEditingGoal(null);openForm(setGoalForm, emptyGoal());}}>+ New goal</button>
      <Menu label="More goal actions" items={[{ label: 'Import from template', onSelect: () => { setImportNote(null); setImportOpen(true); } }, { label: selecting ? 'Stop selecting' : 'Select tasks', onSelect: () => { selecting ? stopSelecting() : setSelecting(true); } }]}/>
    </div>
    <div className={`${inGoal ? 'hidden lg:flex' : 'flex'} flex-wrap items-center gap-2`}>
      <input aria-label="Search tasks" placeholder="Search tasks" className={filterClass+' flex-1'} value={filters.q} onChange={e=>setFilters({...filters,q:e.target.value})}/>
      <button type="button" aria-expanded={filtersOpen} aria-label={`Filters${activeFilters ? `, ${activeFilters} set` : ''}`} className={buttonClass+' inline-flex shrink-0 items-center gap-1 py-1.5 xl:hidden'} onClick={()=>setFiltersOpen(v => !v)}><Icon name="filter" className="h-4 w-4"/>{activeFilters > 0 && <span className="text-xs font-bold text-indigo-700">{activeFilters}</span>}</button>
      <div className={`${filtersOpen ? 'grid' : 'hidden'} order-last w-full grid-cols-2 gap-2 sm:grid-cols-4 xl:order-none xl:flex xl:w-auto`}>
        <select aria-label="Status" className={filterClass+" pr-8"} value={filters.status} onChange={e=>setFilters({...filters,status:e.target.value})}><option value="all">Any status</option><option value="open">Not finished</option><option value="planned">Planned</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>
        <select aria-label="Owner" className={filterClass+" pr-8"} value={filters.owner} onChange={e=>setFilters({...filters,owner:e.target.value})}><option value="all">Any owner</option><option value="none">No owner</option>{owners.map(o=><option key={o} value={o}>{o}</option>)}</select>
        <select aria-label="Due" className={filterClass+" pr-8"} value={filters.due} onChange={e=>setFilters({...filters,due:e.target.value})}><option value="all">Any due date</option><option value="overdue">Overdue</option><option value="week">Due in 7 days</option><option value="none">No date</option></select>
        <select aria-label="Sort tasks" className={filterClass+" pr-8"} value={filters.sort} onChange={e=>setFilters({...filters,sort:e.target.value as MilestoneSort})}><option value="sequence">My order (drag)</option><option value="due">Due date</option><option value="priority">Priority</option><option value="status">Status</option></select>
      </div>
      {(narrowed || filters.sort !== 'sequence') && <button className={buttonClass+' py-1.5'} onClick={()=>setFilters(NO_FILTERS)}>Clear</button>}
      <button className={buttonClass+' py-1.5 ' + (selecting ? '' : 'hidden sm:inline-block')} onClick={()=>selecting ? stopSelecting() : setSelecting(true)}>{selecting ? 'Cancel' : 'Select to push'}</button>
    </div>
    {archive.error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{archive.error}</p>}
    {selecting && <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm">
      <span className="font-semibold text-indigo-900">{pickedRows.length} selected</span>
      <button className={smallClass+' bg-white'} onClick={()=>setPicked([...new Set(shownIds)])}>Select all shown</button>
      <span className="flex-1"/>
      <select aria-label="Week to add to" className={filterClass+" pr-8"} value={weekPick} onChange={e=>setWeekPick(e.target.value)}><option value="new">New week</option>{week.weeks.map(w=><option key={w.id} value={String(w.id)}>{w.name} · {shortDate(w.start)}</option>)}<option value="backlog">Backlog (no week)</option></select>
      <button className={primaryClass} disabled={!pickedRows.length || pushing || !staffReady} onClick={()=>void addToWeek()}>{pushing ? 'Adding…' : 'Add to weekly plan'}</button>
      <button className={primaryClass} disabled={!pickedRows.length || !staffReady} onClick={createPicked}>Create in Taskmandu…</button>
    </div>}
    {bulk && staffReady && <TaskComposerModal heading="Send to Taskmandu" maxTasks={bulk.length}
      initial={allRows.filter(r => bulk.includes(r.milestone.id)).map(r => ({ uid: `m${r.milestone.id}`, ...draftFor(r.plan, r.milestone, r.goal) }))}
      onClose={() => { setBulk(null); stopSelecting(); }}
      onCreated={({ results, tickets }) => {
        const links = results.flatMap(r => {
          const row = allRows.find(x => `m${x.milestone.id}` === tickets[r.index]?.uid);
          return r.ok && r.card_id && row ? [pmApi.updateRoadmapItem(row.plan.id, row.milestone.id, { task_card_id: r.card_id })] : [];
        });
        if (results.some(r => r.ok && !r.card_id)) setError('Some tasks were created but not linked. Check Taskmandu before creating them again.');
        void Promise.all(links).then(() => load(true)).catch(() => setError('Tasks were created but some could not be linked. Check Taskmandu before creating them again.'));
      }}/>}
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {importNote && <p role="status" className={`whitespace-pre-line rounded-lg p-3 text-sm ${importNote.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{importNote.text}</p>}
    {importOpen && <PlanImportModal businesses={businesses} employees={employees} projects={taskProjects} onClose={() => setImportOpen(false)} onDone={({ summary, failures }) => {
      setImportOpen(false);
      setImportNote({ ok: !failures.length, text: failures.length ? `${summary}\nThese were NOT created. Fix them and add them with the normal forms, do not re-import the whole template (it would duplicate what was created):\n- ${failures.join('\n- ')}` : summary });
      void load(true); window.dispatchEvent(new Event('pm:operations-imported'));
    }}/>}
    {goalEditor}{planEditor}
    {planning !== null && goals.some(g => g.id === planning) && <HoursPlanner goal={goals.find(g => g.id === planning)!} plans={sortedPlans} tasks={goalTasks(planning, plans)} people={people}
      onClose={() => { setPlanning(null); void load(true); }} onSaved={() => { setPlanning(null); void load(true); }}/>}
    {editingTask && <PlanTaskEditor {...editingTask} goals={goals} employees={employees} projects={taskProjects}
      onClose={changed => { setEditingTask(null); if (changed) void load(true); }}/>}
    {taskFor && staffReady && <TaskComposerModal heading={`Send to Taskmandu · ${taskFor.milestone.title}`} maxTasks={1} initial={[draftFor(taskFor.plan, taskFor.milestone, taskFor.goal)]} onClose={()=>setTaskFor(null)}
      onCreated={({ results }) => {
        const result = results[0];
        const { plan, milestone } = taskFor;
        if (!result?.ok) return; // the popup stays open and shows why
        setTaskFor(null);
        if (!result.card_id) { setError(`Check Taskmandu before creating “${milestone.title}” again: no linkable task came back.`); return; }
        void pmApi.updateRoadmapItem(plan.id, milestone.id, { task_card_id: result.card_id }).then(() => load(true))
          .catch(() => setError(`The task was created but not linked to “${milestone.title}”. Do not create it again.`));
      }}/>}
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading roadmap…</p> : <>
      <div className={inGoal ? 'hidden lg:block' : ''}><HealthTracker
        milestones={visiblePlans.flatMap(p => p.roadmap_items || []).filter(m => businessFilter === 'all' || visibleGoals.some(g => g.id === m.goal_id) || visiblePlans.some(p => p.id === m.plan_id && String(p.business_id ?? 'none') === businessFilter))}
        goals={goalRows.map(r => r.summary)}
        /></div>

      {!shownGoals.length && !shownLoose.length
        ? <p className="rounded-2xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">{narrowed ? 'No goal has a matching task.' : 'No goals yet.'}</p>
        : acrossGoals
          ? <div className="space-y-6">
              {shownGoals.map(row => <div key={row.g.id}>{goalDetail(row, false)}</div>)}
              {shownLoose.length > 0 && looseDetail}
            </div>
          : <div className="lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start lg:gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
              <nav aria-label="Goals" className={`overflow-hidden rounded-2xl border border-slate-200 bg-white ${picking !== null ? 'hidden lg:block' : ''}`}>
                <h3 className="border-b border-slate-100 px-3 py-2.5 text-sm font-semibold">Goals ({shownGoals.length})</h3>
                <RoadmapSortableList
                  items={shownGoals}
                  getId={item => item.g.id}
                  rowClassName="border-b border-slate-100 px-1 last:border-0"
                  onReorder={ids => void reorderGoals(ids)}
                  render={({ g, summary }) => <GoalRow active={current === g.id} onClick={()=>show(g.id)} title={g.title} meta={`${g.archived_at ? 'Archived · ' : ''}${businessName(g.business_id)}${g.target_date ? ' · due ' + shortDate(g.target_date) : ''}`} summary={summary}/>}
                />
                {shownLoose.length > 0 && <button type="button" aria-current={current === 'loose'} onClick={()=>show('loose')} className={`block w-full border-t border-slate-100 px-3 py-3 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 ${current === 'loose' ? 'lg:bg-indigo-50' : ''}`}>Not under a goal <span className="text-slate-400">({shownLoose.length})</span></button>}
              </nav>
              <div className={`min-w-0 space-y-3 ${picking === null ? 'hidden lg:block' : ''}`}>
                <button type="button" className={buttonClass+' bg-white py-1.5 lg:hidden'} onClick={()=>show(null)}>← All goals</button>
                {current === 'loose' ? looseDetail : shownGoals.filter(x => x.g.id === current).map(row => <div key={row.g.id}>{goalDetail(row, true)}</div>)}
              </div>
            </div>}
    </>}
  </div>;
}

const smallClass = 'rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50';

function GoalRow({ active, onClick, title, meta, summary }: { active: boolean; onClick: () => void; title: string; meta: string; summary: Summary }) {
  return <button type="button" aria-current={active} onClick={onClick} className={`block w-full rounded-lg px-2 py-2.5 text-left ${active ? 'max-lg:hover:bg-slate-50 lg:bg-indigo-50' : 'hover:bg-slate-50'}`}>
    <span className="block break-words text-sm font-medium text-slate-900">{title}</span>
    <span className="block text-xs text-slate-500">{meta}</span>
    <span className="mt-1.5 flex items-center gap-2">
      <span role="progressbar" aria-valuenow={summary.percent} aria-valuemin={0} aria-valuemax={100} className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200"><span className={`block h-full rounded-full ${summary.health==='off_track'?'bg-rose-500':summary.health==='at_risk'?'bg-amber-500':'bg-emerald-500'}`} style={{ width: `${summary.percent}%` }}/></span>
      <span className="w-9 text-right text-xs font-semibold text-slate-700">{summary.total ? `${summary.percent}%` : '–'}</span>
      <HealthPill summary={summary}/>
    </span>
  </button>;
}

/** One bar for everything in view, plus how many goals need attention. */
function HealthTracker({ milestones, goals }: { milestones: PmRoadmapItem[]; goals: Summary[] }) {
  const done = goals.reduce((n, s) => n + s.done, 0);
  const total = goals.reduce((n, s) => n + s.total, 0);
  const all = goals;
  const count = (h: Summary['health']) => all.filter(s => s.health === h).length;
  const health: Summary['health'] = !total ? null : count('off_track') ? 'off_track' : count('at_risk') ? 'at_risk' : done === total ? 'done' : count('on_track') ? 'on_track' : null;
  const today = new Date().toLocaleDateString('en-CA');
  const next = milestones.filter(m => m.target_date && m.target_date >= today && m.status !== 'completed' && m.status !== 'cancelled').sort((a,b)=>a.target_date!.localeCompare(b.target_date!))[0];
  const chips: [string, number, string][] = [['Off track', count('off_track'), 'bg-rose-500/15 text-rose-200'], ['At risk', count('at_risk'), 'bg-amber-400/15 text-amber-200'], ['On track', count('on_track') + count('done'), 'bg-emerald-400/15 text-emerald-200'], ['Not started / not tracked', count(null), 'bg-white/10 text-slate-300']];
  return <section aria-label="Health tracker" className="pm-ink rounded-2xl border border-indigo-300/20 bg-gradient-to-br from-[#080D2D] via-[#11143B] to-[#24205C] p-4 text-white shadow-lg shadow-indigo-950/10 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-base font-semibold text-white">Overall progress <span className="font-normal text-indigo-200">· goals</span></h3><div className="flex flex-wrap gap-1.5">{chips.filter(([, n]) => n > 0).map(([name, n, tone]) => <span key={name} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${tone}`}>{n} {name.toLowerCase()}</span>)}</div></div>
    <div className="mt-4"><ProgressBar colorful summary={{ done, total, percent: total ? Math.round(done / total * 100) : 0, health, reason: '' }}/></div>
    {next && <p className="mt-3 text-sm text-indigo-200">Next task: <span className="font-semibold text-white">{next.title}</span> · {shortDate(next.target_date!)}</p>}
  </section>;
}
