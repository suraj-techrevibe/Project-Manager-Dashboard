import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Linkify from './Linkify';
import PrefillBanner from './PrefillBanner';
import { cancelPrefill, completePrefill, sameName, usePrefill, type Prefill } from '../../lib/pmPrefill';
import { pmApi } from '../../lib/pmApi';
import { visitPm } from '../../lib/pmNav';
import RequestsIdeasPanel from './RequestsIdeasPanel';
import PlanTree from './Operations/PlanTree';
import { checklistOf, editChecklist } from './Operations/progress';
import { Pill, field, label, primary, priorityLabel, secondary, statusLabel } from './Operations/shared';
import type { PmBusiness, PmOperationGoal, PmOperationGoalInput, PmOperationPlan, PmOperationPlanInput, PmOperationTask, PmOperationTick } from '../../types/pm';

type Tab = 'overview' | 'plans' | 'requests' | 'records';
type GoalForm = PmOperationGoalInput;
type PlanForm = PmOperationPlanInput;
const tabs: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'plans', label: 'Goals & Plans' }, { id: 'requests', label: 'Requests' }, { id: 'records', label: 'Records' },
];
const goalTypes = ['business_goal', 'event', 'launch', 'marketing', 'deadline', 'decision', 'opportunity', 'other'];
const goalTypeLabel = (v: string) => ({ business_goal: 'Business goal', event: 'Event', launch: 'Launch', marketing: 'Marketing', deadline: 'Deadline', decision: 'Decision', opportunity: 'Opportunity', other: 'Other' }[v] || v);
const goalStatuses = ['active', 'completed', 'cancelled'];
const planStatuses = ['draft', 'submitted_for_approval', 'changes_requested', 'approved', 'rejected', 'in_progress', 'completed', 'archived'];
const blankGoal = (): GoalForm => ({ title: '', description: '', business_id: null, goal_type: 'business_goal', target_date: null, start_date: null, priority: 'auto', status: 'active', source_notes: '' });
const blankPlan = (goal?: PmOperationGoal | null, businessId: number | null = null): PlanForm => ({
  title: goal?.title ? `Plan: ${goal.title}` : '', business_id: goal?.business_id ?? businessId, goal_id: goal?.id ?? null, priority: 'auto',
  objective: '', background: '', proposed_approach: '', proposed_tasks: [], timeline: [],
  resource_requirements: '', expected_outcomes: '', risks: '', boss_comments: '', approval_notes: '', additional_notes: '',
});
const emptyTask = (): PmOperationTask => ({ title: '', description: '', responsible: '', due_date: null, dependencies: '', priority: 'auto', notes: '' });

export default function BossOperationsWorkspace() {
  const [tab, setTab] = useState<Tab>('overview');
  const [businesses, setBusinesses] = useState<PmBusiness[]>([]);
  const [goals, setGoals] = useState<PmOperationGoal[]>([]);
  const [plans, setPlans] = useState<PmOperationPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [goalForm, setGoalForm] = useState<GoalForm>(blankGoal());
  const [goalEditId, setGoalEditId] = useState<number | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);
  const [planForm, setPlanForm] = useState<PlanForm>(blankPlan());
  const [planEditId, setPlanEditId] = useState<number | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [businessFilter, setBusinessFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [goalFrom, setGoalFrom] = useState('');
  const [goalSort, setGoalSort] = useState('deadline');
  const [recordsSearch, setRecordsSearch] = useState('');
  const [goalTo, setGoalTo] = useState('');
  const [unscheduledOnly, setUnscheduledOnly] = useState(false);
  const [planStatusFilter, setPlanStatusFilter] = useState('all');
  const [moreFilters, setMoreFilters] = useState(false);
  const [planFrom, setPlanFrom] = useState('');
  const [planTo, setPlanTo] = useState('');

  /** `quiet` refreshes behind the screen, so the tree stays where it is. */
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [b, g, p] = await Promise.all([pmApi.businesses(), pmApi.operationGoals(), pmApi.operationPlans()]);
      setBusinesses(b.data.businesses); setGoals(g.data.goals); setPlans(p.data.plans);
    } catch (e) {
      setError((e as any)?.response?.data?.message || 'Could not load the operations workspace.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // "Send to…" from My Action List: open the matching form, filled in.
  const incoming = usePrefill(['goal', 'request', 'idea']);
  const [fromNote, setFromNote] = useState<Prefill | null>(null);
  const applied = useRef('');
  useEffect(() => {
    if (!incoming || applied.current === incoming.key) return;
    if (incoming.target !== 'goal') { applied.current = incoming.key; setGoalOpen(false); setFromNote(null); setTab('requests'); return; }
    if (loading) return;
    applied.current = incoming.key;
    setTab('plans'); setGoalEditId(null); setError(''); setNotice('');
    setGoalForm({
      ...blankGoal(), title: incoming.title.slice(0, 200), description: incoming.details,
      business_id: businesses.find((b) => sameName(b.name, incoming.business))?.id ?? null, goal_type: 'other',
      target_date: incoming.due || null, priority: incoming.priority.toLowerCase() as GoalForm['priority'], source_notes: 'Created from My Action List',
    });
    setFromNote(incoming); setGoalOpen(true);
  }, [incoming?.key, loading]);
  function closeGoal() { if (fromNote) cancelPrefill(fromNote); setFromNote(null); setGoalOpen(false); }

  // One set of filters for the tree. Search and priority match a goal or any of its plans;
  // the goal-only and plan-only filters narrow their own level.
  const tree = useMemo(() => {
    const q = search.trim().toLowerCase();
    const has = (...parts: (string | null | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q);
    const ofPriority = (x: { priority: string; effective_priority: string }) => priorityFilter === 'all' || x.priority === priorityFilter || x.effective_priority === priorityFilter;
    const goalOnly = typeFilter !== 'all' || statusFilter !== 'all' || unscheduledOnly || Boolean(goalFrom || goalTo);
    const planOnly = planStatusFilter !== 'all' || Boolean(planFrom || planTo);
    const planPasses = (p: PmOperationPlan) => (planStatusFilter === 'all' || p.status === planStatusFilter)
      && (!planFrom || Boolean(p.updated_at && p.updated_at.slice(0, 10) >= planFrom))
      && (!planTo || Boolean(p.updated_at && p.updated_at.slice(0, 10) <= planTo));
    const planFound = (p: PmOperationPlan) => has(p.title, p.objective, p.business?.name) && ofPriority(p);
    const shownGoals: PmOperationGoal[] = [];
    const shownPlans: PmOperationPlan[] = [];
    for (const g of goals) {
      const passes = (typeFilter === 'all' || g.goal_type === typeFilter)
        && (statusFilter === 'all' || g.status === statusFilter)
        && (!unscheduledOnly || !g.target_date)
        && (!goalFrom || Boolean(g.target_date && g.target_date >= goalFrom))
        && (!goalTo || Boolean(g.target_date && g.target_date <= goalTo));
      if (!passes) continue;
      const self = has(g.title, g.description, g.source_notes, g.business?.name) && ofPriority(g);
      const under = plans.filter((p) => p.goal_id === g.id && planPasses(p) && (self || planFound(p)));
      if ((self && !planOnly) || under.length) { shownGoals.push(g); shownPlans.push(...under); }
    }
    if (!goalOnly) shownPlans.push(...plans.filter((p) => !goals.some((g) => g.id === p.goal_id) && planPasses(p) && planFound(p)));
    const rank: Record<string, number> = { urgent: 6, high: 5, medium: 4, normal: 3, low: 2, unscheduled: 1 };
    shownGoals.sort((a, b) => {
      if (goalSort === 'created') return (b.created_at || '').localeCompare(a.created_at || '');
      if (goalSort === 'priority') return (rank[b.effective_priority] || 0) - (rank[a.effective_priority] || 0);
      return (a.target_date || '9999-12-31').localeCompare(b.target_date || '9999-12-31');
    });
    return { goals: shownGoals, plans: shownPlans, filtering: Boolean(q) || priorityFilter !== 'all' || goalOnly || planOnly };
  }, [goals, plans, search, priorityFilter, typeFilter, statusFilter, unscheduledOnly, goalFrom, goalTo, planStatusFilter, planFrom, planTo, goalSort]);
  const hiddenFilters = [typeFilter !== 'all', statusFilter !== 'all', planStatusFilter !== 'all', unscheduledOnly, goalFrom, goalTo, planFrom, planTo].filter(Boolean).length;
  function clearFilters() {
    setSearch(''); setBusinessFilter('all'); setPriorityFilter('all'); setTypeFilter('all'); setStatusFilter('all'); setPlanStatusFilter('all');
    setUnscheduledOnly(false); setGoalFrom(''); setGoalTo(''); setPlanFrom(''); setPlanTo('');
  }
  /** Jumps from Overview and Records start from a clean tree, so the thing picked is not filtered away. */
  function showTree(planId: number | null = null) { clearFilters(); setPlanOpen(false); setSelectedPlan(planId); setTab('plans'); }
  const historicalGoals = goals.filter((g) => (g.status !== 'active' || g.goal_type === 'decision') && (!recordsSearch || [g.title, g.description, g.source_notes, g.business?.name].join(' ').toLowerCase().includes(recordsSearch.toLowerCase())));
  const historicalPlans = plans.filter((p) => ['approved', 'in_progress', 'completed', 'rejected', 'archived'].includes(p.status) && (!recordsSearch || [p.title, p.objective, p.business?.name].join(' ').toLowerCase().includes(recordsSearch.toLowerCase())));
  const upcoming = goals.filter((g) => g.status === 'active' && g.target_date).sort((a, b) => (a.target_date || '').localeCompare(b.target_date || '')).slice(0, 6);
  const urgent = goals.filter((g) => g.status === 'active' && g.effective_priority === 'urgent');
  const highPriority = goals.filter((g) => g.status === 'active' && g.effective_priority === 'high');
  const decisions = goals.filter((g) => g.goal_type === 'decision').sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 5);
  const noDate = goals.filter((g) => g.status === 'active' && !g.target_date);
  const awaiting = plans.filter((p) => p.status === 'submitted_for_approval');
  const changes = plans.filter((p) => p.status === 'changes_requested');
  const recentPlans = [...plans].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 5);
  function openNewGoal(businessId: number | null = null) { closeGoal(); setGoalEditId(null); setGoalForm({ ...blankGoal(), business_id: businessId }); setGoalOpen(true); setError(''); }
  function openEditGoal(g: PmOperationGoal) {
    closeGoal();
    setGoalEditId(g.id); setGoalForm({ title: g.title, description: g.description ?? '', business_id: g.business_id, goal_type: g.goal_type, target_date: g.target_date, start_date: g.start_date, priority: g.priority, status: g.status, source_notes: g.source_notes ?? '' }); setGoalOpen(true);
  }
  async function saveGoal(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError('');
    try {
      const payload = { ...goalForm, title: goalForm.title.trim(), description: goalForm.description || null, source_notes: goalForm.source_notes || null };
      const { data } = goalEditId ? await pmApi.updateOperationGoal(goalEditId, payload) : await pmApi.createOperationGoal(payload);
      setGoals((items) => goalEditId ? items.map((x) => x.id === goalEditId ? data.goal : x) : [data.goal, ...items]);
      if (fromNote && !goalEditId) { void completePrefill(fromNote, data.goal.title); setFromNote(null); }
      setGoalOpen(false); setNotice('Goal saved.');
    } catch (e) { setError((e as any)?.response?.data?.message || 'Could not save this goal. Check the required fields.'); }
    finally { setSaving(false); }
  }
  async function deleteGoal(g: PmOperationGoal) {
    if (!window.confirm(`Delete “${g.title}”? This cannot be undone.`)) return;
    try { await pmApi.deleteOperationGoal(g.id); setGoals((items) => items.filter((x) => x.id !== g.id)); setNotice('Goal deleted.'); }
    catch (e) { setError((e as any)?.response?.data?.message || 'Could not delete this goal.'); }
  }

  function openNewPlan(goal?: PmOperationGoal | null, businessId: number | null = null) {
    setPlanEditId(null); setSelectedPlan(null); setPlanForm(blankPlan(goal, businessId)); setPlanOpen(true); setTab('plans'); setError('');
  }
  function openEditPlan(p: PmOperationPlan) {
    setPlanEditId(p.id); setSelectedPlan(p.id); setTab('plans');
    setPlanForm({ title: p.title, business_id: p.business_id, goal_id: p.goal_id, priority: p.priority, objective: p.objective ?? '', background: p.background ?? '', proposed_approach: p.proposed_approach ?? '', proposed_tasks: (p.proposed_tasks ?? []).map((t) => ({ ...t, checklist: checklistOf(t) })), timeline: p.timeline ?? [], resource_requirements: p.resource_requirements ?? '', expected_outcomes: p.expected_outcomes ?? '', risks: p.risks ?? '', boss_comments: p.boss_comments ?? '', approval_notes: p.approval_notes ?? '', additional_notes: p.additional_notes ?? '' });
    setPlanOpen(true); setError('');
  }
  async function savePlan(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError('');
    try {
      // Blank lines left in a checklist box are not items.
      const payload = { ...planForm, proposed_tasks: (planForm.proposed_tasks ?? []).map((t) => ({ ...t, checklist: (t.checklist ?? []).map((c) => ({ ...c, text: c.text.trim() })).filter((c) => c.text) })) };
      const { data } = planEditId ? await pmApi.updateOperationPlan(planEditId, payload) : await pmApi.createOperationPlan(payload);
      setPlans((items) => planEditId ? items.map((x) => x.id === planEditId ? data.plan : x) : [data.plan, ...items]);
      setSelectedPlan(data.plan.id); setPlanEditId(data.plan.id); setPlanOpen(false); setNotice('Plan saved as a draft.');
    } catch (e) { setError((e as any)?.response?.data?.message || 'Could not save this plan.'); }
    finally { setSaving(false); }
  }
  async function transition(p: PmOperationPlan, status: string) {
    let boss_feedback: string | undefined;
    let approval_notes: string | undefined;
    if (status === 'changes_requested') {
      boss_feedback = window.prompt('Record the boss’s requested changes:') || '';
      if (!boss_feedback.trim()) return;
    }
    if (status === 'approved') approval_notes = window.prompt('Approval notes (optional):') || '';
    try {
      const { data } = await pmApi.transitionOperationPlan(p.id, { status, boss_feedback, approval_notes });
      setPlans((items) => items.map((x) => x.id === p.id ? data.plan : x));
      setNotice(`Plan marked ${statusLabel(status).toLowerCase()}.`);
    } catch (e) { setError((e as any)?.response?.data?.message || 'Could not update the plan workflow.'); }
  }
  // One tick at a time, so two quick clicks cannot answer out of order.
  const [ticking, setTicking] = useState(false);
  async function tick(p: PmOperationPlan, change: PmOperationTick) {
    setTicking(true); setError('');
    try {
      const { data } = await pmApi.tickOperationPlan(p.id, change);
      setPlans((items) => items.map((x) => x.id === p.id ? data.plan : x));
    } catch (e) { setError((e as any)?.response?.data?.message || 'Could not save that tick.'); }
    finally { setTicking(false); }
  }
  async function duplicatePlan(p: PmOperationPlan) {
    try { const { data } = await pmApi.duplicateOperationPlan(p.id); setPlans((items) => [data.plan, ...items]); openEditPlan(data.plan); setNotice('Plan duplicated as a new draft.'); }
    catch (e) { setError((e as any)?.response?.data?.message || 'Could not duplicate the plan.'); }
  }
  async function deletePlan(p: PmOperationPlan) {
    if (!window.confirm(`Delete “${p.title}”? This cannot be undone.`)) return;
    try { await pmApi.deleteOperationPlan(p.id); setPlans((items) => items.filter((x) => x.id !== p.id)); if (selectedPlan === p.id) setSelectedPlan(null); setNotice('Plan deleted.'); }
    catch (e) { setError((e as any)?.response?.data?.message || 'Could not delete the plan.'); }
  }
  const setPlanField = <K extends keyof PlanForm>(key: K, value: PlanForm[K]) => setPlanForm((current) => ({ ...current, [key]: value }));
  const updateTask = (index: number, patch: Partial<PmOperationTask>) => setPlanForm((f) => ({ ...f, proposed_tasks: (f.proposed_tasks ?? []).map((t, i) => i === index ? { ...t, ...patch } : t) }));

  const buttonTab = (id: Tab) => `whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium ${tab === id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`;
  const sectionTitle = (title: string, description?: string) => <div><h3 className="text-base font-semibold text-slate-900">{title}</h3>{description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}</div>;

  return <div className="flex flex-col gap-4">
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}<button className="ml-2 underline" onClick={() => setNotice('')}>Dismiss</button></div>}
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200"><nav className="flex gap-1 overflow-x-auto">{tabs.map((t) => <button key={t.id} type="button" onClick={() => { setTab(t.id); setNotice(''); }} className={buttonTab(t.id)}>{t.label}{t.id === 'plans' && awaiting.length > 0 ? <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px]">{awaiting.length}</span> : null}</button>)}</nav><div className="mb-1.5 flex gap-2"><button type="button" onClick={() => void load()} className={secondary}>Refresh</button>{tab !== 'plans' && <button type="button" onClick={() => openNewGoal()} className={primary}>+ Record goal</button>}</div></div>
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading operations workspace…</p> : <>
    {tab === 'overview' && <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {[
          ['Awaiting approval', awaiting.length, 'awaiting'], ['Changes requested', changes.length, 'changes'], ['Urgent goals', urgent.length, 'urgent'],
          ['Upcoming deadlines', upcoming.length, 'goals'], ['Goals without a date', noDate.length, 'nodate'],
        ].map(([name, count, key]) => <button key={String(key)} onClick={() => { showTree(); if (key === 'awaiting') setPlanStatusFilter('submitted_for_approval'); if (key === 'changes') setPlanStatusFilter('changes_requested'); if (key === 'urgent') setPriorityFilter('urgent'); if (key === 'high') setPriorityFilter('high'); if (key === 'nodate') { setStatusFilter('active'); setUnscheduledOnly(true); } }} className="rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-indigo-300"><div className="text-xs text-slate-500">{name}</div><div className="mt-1 text-2xl font-semibold text-slate-900">{count}</div></button>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4">{sectionTitle('Upcoming commitments', 'Closest target dates first')}
          <div className="mt-3 divide-y divide-slate-100">{upcoming.length ? upcoming.map((g) => <button key={g.id} onClick={() => { showTree(); openEditGoal(g); }} className="flex w-full items-center justify-between gap-3 py-3 text-left"><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-800">{g.title}</span><span className="text-xs text-slate-500">{g.business?.name ?? 'No business'} · {goalTypeLabel(g.goal_type)}</span></span><span className="shrink-0 text-xs font-semibold text-slate-600">{g.target_date}</span></button>) : <p className="py-5 text-sm text-slate-500">No upcoming dated commitments.</p>}</div>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4">{sectionTitle('Plans needing attention', 'Boss review and requested revisions')}
          <div className="mt-3 divide-y divide-slate-100">{[...awaiting, ...changes].length ? [...awaiting, ...changes].map((p) => <button key={p.id} onClick={() => showTree(p.id)} className="flex w-full items-center justify-between gap-3 py-3 text-left"><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-800">{p.title}</span><span className="text-xs text-slate-500">{p.business?.name ?? 'No business'}</span></span><Pill value={p.status}/></button>) : <p className="py-5 text-sm text-slate-500">No plans waiting for review.</p>}</div>
        </section>
      </div>
      <section className="rounded-xl border border-slate-200 bg-white p-4">{sectionTitle('Recently recorded decisions', 'Boss decisions captured as records')}
        <div className="mt-3 divide-y divide-slate-100">{decisions.length ? decisions.map((g) => <button key={g.id} onClick={() => { showTree(); openEditGoal(g); }} className="flex w-full items-center justify-between gap-3 py-2 text-left"><span className="truncate text-sm font-medium text-slate-800">{g.title}</span><span className="shrink-0 text-xs text-slate-500">{g.updated_at?.slice(0, 10)}</span></button>) : <p className="py-4 text-sm text-slate-500">No decisions recorded yet.</p>}</div>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-4">{sectionTitle('Recently updated plans')}
        <div className="mt-3 divide-y divide-slate-100">{recentPlans.length ? recentPlans.map((p) => <button key={p.id} onClick={() => showTree(p.id)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left"><span className="truncate text-sm font-medium text-slate-800">{p.title}</span><Pill value={p.status}/></button>) : <p className="py-4 text-sm text-slate-500">No plans created yet.</p>}</div>
      </section>
    </div>}
    {tab === 'plans' && <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">{sectionTitle('Goals & Plans', 'Record what the business needs, agree a short plan, then assign approved work.')}<div className="flex gap-2"><button onClick={() => openNewGoal()} className={secondary}>+ New goal</button><button onClick={() => openNewPlan()} className={primary}>+ New plan</button></div></div>
      {!planOpen && <div className="flex flex-col gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_auto]">
            <input className={field} placeholder="Search goals and plans…" value={search} onChange={(e) => setSearch(e.target.value)}/>
            <select aria-label="Business" className={field} value={businessFilter} onChange={(e) => setBusinessFilter(e.target.value)}><option value="all">All businesses</option>{businesses.filter((b) => goals.some((g) => g.business_id === b.id) || plans.some((p) => p.business_id === b.id)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <select aria-label="Priority" className={field} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}><option value="all">All priorities</option>{['urgent', 'high', 'medium', 'normal', 'low', 'unscheduled'].map((v) => <option key={v} value={v}>{statusLabel(v)}</option>)}</select>
            <button type="button" aria-expanded={moreFilters} className={secondary} onClick={() => setMoreFilters((v) => !v)}>More filters{hiddenFilters ? ` (${hiddenFilters})` : ''}</button>
          </div>
          {moreFilters && <div className="mt-2 grid gap-2 md:grid-cols-4">
            <select aria-label="Goal type" className={field} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option value="all">All goal types</option>{goalTypes.map((v) => <option key={v} value={v}>{goalTypeLabel(v)}</option>)}</select>
            <select aria-label="Goal status" className={field} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="all">All goal statuses</option>{goalStatuses.map((v) => <option key={v} value={v}>{statusLabel(v)}</option>)}</select>
            <select aria-label="Plan status" className={field} value={planStatusFilter} onChange={(e) => setPlanStatusFilter(e.target.value)}><option value="all">All plan statuses</option>{planStatuses.map((v) => <option key={v} value={v}>{statusLabel(v)}</option>)}</select>
            <select aria-label="Sort goals" className={field} value={goalSort} onChange={(e) => setGoalSort(e.target.value)}><option value="deadline">Sort: closest deadline</option><option value="priority">Sort: priority</option><option value="created">Sort: recently created</option></select>
            <label className="text-xs text-slate-500">Target date from<input type="date" className={field} value={goalFrom} onChange={(e) => setGoalFrom(e.target.value)}/></label>
            <label className="text-xs text-slate-500">Target date to<input type="date" className={field} value={goalTo} onChange={(e) => setGoalTo(e.target.value)}/></label>
            <label className="text-xs text-slate-500">Plan updated from<input type="date" className={field} value={planFrom} onChange={(e) => setPlanFrom(e.target.value)}/></label>
            <label className="text-xs text-slate-500">Plan updated to<input type="date" className={field} value={planTo} onChange={(e) => setPlanTo(e.target.value)}/></label>
            <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={unscheduledOnly} onChange={(e) => setUnscheduledOnly(e.target.checked)}/> No target date</label>
          </div>}
          {(tree.filtering || businessFilter !== 'all') && <button type="button" className="mt-2 text-xs font-medium text-indigo-700 underline" onClick={clearFilters}>Clear filters</button>}
        </div>
        <PlanTree businesses={businesses} goals={tree.goals} plans={tree.plans} allPlans={plans} businessFilter={businessFilter}
          filtering={tree.filtering}
          focusPlanId={selectedPlan} onFocused={() => setSelectedPlan(null)}
          onNewGoal={openNewGoal} onEditGoal={openEditGoal} onDeleteGoal={(g) => void deleteGoal(g)}
          onNewPlan={openNewPlan} onEditPlan={openEditPlan} onDuplicatePlan={(p) => void duplicatePlan(p)} onDeletePlan={(p) => void deletePlan(p)}
          ticking={ticking} onTick={(p, change) => void tick(p, change)}
          onTransition={(p, status) => void transition(p, status)}
          onPlanUpdated={(updated) => setPlans((items) => items.map((item) => item.id === updated.id ? updated : item))}
          onBusinessesChanged={(next, message) => { setBusinesses(next); setNotice(message); void load(true); }} onError={setError}/>
      </div>}
      {planOpen && <form onSubmit={savePlan} className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between"><h3 className="text-lg font-semibold">{planEditId ? 'Edit planning document' : 'New planning document'}</h3><button type="button" onClick={() => setPlanOpen(false)} className="text-sm text-slate-500">Close</button></div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="md:col-span-2"><label className={label}>Plan title *</label><input required className={field} value={planForm.title} onChange={(e) => setPlanField('title',e.target.value)}/></div>
          <div><label className={label}>Priority</label><select className={field} value={planForm.priority} onChange={(e) => setPlanField('priority',e.target.value as PlanForm['priority'])}>{['auto','urgent','high','medium','low'].map((v) => <option key={v} value={v}>{priorityLabel(v)}</option>)}</select></div>
          <div><label className={label}>Business</label><select className={field} value={planForm.business_id ?? ''} onChange={(e) => setPlanField('business_id',e.target.value ? Number(e.target.value) : null)}><option value="">Select business</option>{businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
          <div><label className={label}>Linked goal</label><select className={field} value={planForm.goal_id ?? ''} onChange={(e) => { const g=goals.find((x)=>x.id===Number(e.target.value)); setPlanForm((f)=>({...f,goal_id:g?.id??null,business_id:g?.business_id??f.business_id})); }}><option value="">Independent plan</option>{goals.map((g)=><option key={g.id} value={g.id}>{g.title}</option>)}</select></div>
        </div>
        <div className="mt-4"><label className={label}>What should this plan achieve?</label><textarea rows={3} className={field} placeholder="Describe the result the business needs." value={planForm.objective ?? ''} onChange={(e) => setPlanField('objective',e.target.value)}/></div>
        <details className="mt-4 rounded-lg border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Optional internal planning notes</summary>
          {([['background','Background — why this plan is necessary'],['proposed_approach','Proposed approach — strategy and actions'],['resource_requirements','Resource requirements — people, budget, technology'],['expected_outcomes','Expected outcomes'],['risks','Risks and considerations'],['boss_comments','Boss comments and feedback'],['approval_notes','Approval decision / notes'],['additional_notes','Additional notes']] as [keyof PlanForm,string][]).map(([key,title])=><div key={key} className="mt-3"><label className={label}>{title}</label><textarea rows={2} className={field} value={String(planForm[key] ?? '')} onChange={(e)=>setPlanField(key,e.target.value as never)}/></div>)}
        </details>
        <div className="mt-5 border-t border-slate-100 pt-4"><div className="flex items-center justify-between"><div><h4 className="font-semibold text-slate-900">Implementation phases</h4><p className="mt-1 text-xs text-slate-500">Each phase is a major result, not an individual developer task.</p></div><button type="button" className={secondary} onClick={()=>setPlanField('proposed_tasks',[...(planForm.proposed_tasks??[]),emptyTask()])}>+ Add phase</button></div>
          {(planForm.proposed_tasks??[]).map((t,i)=><div key={i} className="mt-3 rounded-xl border border-slate-200 p-3"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-500">Phase {i+1}</span><button type="button" className="text-xs text-rose-600" onClick={()=>setPlanField('proposed_tasks',(planForm.proposed_tasks??[]).filter((_,j)=>j!==i))}>Remove</button></div><div className="mt-2 grid gap-2 md:grid-cols-2"><input required className={field} placeholder="Phase name" value={t.title} onChange={(e)=>updateTask(i,{title:e.target.value})}/><input className={field} placeholder="Responsible team / role" value={t.responsible??''} onChange={(e)=>updateTask(i,{responsible:e.target.value})}/><textarea className={field} placeholder="Description" value={t.description??''} onChange={(e)=>updateTask(i,{description:e.target.value})}/><textarea className={field} placeholder="Dependencies" value={t.dependencies??''} onChange={(e)=>updateTask(i,{dependencies:e.target.value})}/><input type="date" className={field} value={t.due_date??''} onChange={(e)=>updateTask(i,{due_date:e.target.value||null})}/><select className={field} value={t.priority??'auto'} onChange={(e)=>updateTask(i,{priority:e.target.value as PmOperationTask['priority']})}>{['auto','urgent','high','medium','low'].map((v)=><option key={v} value={v}>{priorityLabel(v)}</option>)}</select><label className="md:col-span-2"><span className={label}>Strategy checklist, one item per line (progress is separate from Taskmandu tasks)</span><textarea rows={5} className={field} value={(t.checklist??[]).map((c)=>c.text).join('\n')} onChange={(e)=>updateTask(i,{checklist:editChecklist(t.checklist??[],e.target.value)})}/></label><input className={field+' md:col-span-2'} placeholder="Notes" value={t.notes??''} onChange={(e)=>updateTask(i,{notes:e.target.value})}/></div></div>)}
          {(planForm.proposed_tasks??[]).length===0 && <p className="mt-2 text-sm text-slate-500">No phases yet. Add the strategic phases here. Nothing is sent to Taskmandu until you choose “Give work to devops” on an approved phase.</p>}
        </div>
        <div className="mt-5 border-t border-slate-100 pt-4"><div className="flex items-center justify-between"><h4 className="font-semibold text-slate-900">Timeline milestones</h4><button type="button" className={secondary} onClick={()=>setPlanField('timeline',[...(planForm.timeline??[]),{milestone:'',date:null,notes:''}])}>+ Add milestone</button></div>
          {(planForm.timeline??[]).map((m,i)=><div key={i} className="mt-2 grid gap-2 rounded-lg bg-slate-50 p-2 md:grid-cols-[1fr_180px_1fr_auto]"><input className={field} placeholder="Milestone" value={m.milestone} onChange={(e)=>setPlanField('timeline',(planForm.timeline??[]).map((x,j)=>j===i?{...x,milestone:e.target.value}:x))}/><input type="date" className={field} value={m.date??''} onChange={(e)=>setPlanField('timeline',(planForm.timeline??[]).map((x,j)=>j===i?{...x,date:e.target.value||null}:x))}/><input className={field} placeholder="Notes" value={m.notes??''} onChange={(e)=>setPlanField('timeline',(planForm.timeline??[]).map((x,j)=>j===i?{...x,notes:e.target.value}:x))}/><button type="button" className="text-xs text-rose-600" onClick={()=>setPlanField('timeline',(planForm.timeline??[]).filter((_,j)=>j!==i))}>Remove</button></div>)}
        </div>
        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" className={secondary} onClick={()=>setPlanOpen(false)}>Cancel</button><button disabled={saving} className={primary}>{saving?'Saving…':'Save draft'}</button></div>
      </form>}
    </div>}
    {tab === 'records' && <div className="flex flex-col gap-5">
      <section className="rounded-xl border border-slate-200 bg-white p-4">{sectionTitle('Historical records', 'Completed commitments, decisions and past planning documents')}
        <input className={field + ' mt-3'} placeholder="Search historical records…" value={recordsSearch} onChange={(e) => setRecordsSearch(e.target.value)} />
        <div className="mt-3 divide-y divide-slate-100">{historicalGoals.map((g)=><div key={g.id} className="flex items-center justify-between gap-3 py-2"><span className="text-sm">{g.title}<span className="ml-2 text-xs text-slate-500">{g.business?.name??'No business'}</span></span><Pill value={g.status}/></div>)}
          {historicalPlans.map((p)=><button key={p.id} onClick={()=>showTree(p.id)} className="flex w-full items-center justify-between gap-3 py-2 text-left"><span className="text-sm">{p.title}<span className="ml-2 text-xs text-slate-500">{p.business?.name??'No business'}</span></span><Pill value={p.status}/></button>)}
          {historicalGoals.length === 0 && historicalPlans.length === 0 && <p className="py-4 text-sm text-slate-500">Historical records will appear here as goals and plans are completed, cancelled, rejected or archived.</p>}
        </div>
      </section>
    </div>}
    {tab === 'requests' && <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900"><span>New requests now live in <b>Plan manager → Requests</b>, one guided screen: what, who and hours, make room, approve. This tab keeps ideas and the old request list.</span><button type="button" className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white" onClick={() => visitPm('plan-manager')}>Open Requests</button></div>
      <RequestsIdeasPanel/></div>}
    </>}
    {goalOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-3" role="dialog" aria-modal="true" aria-label="Goal editor"><form onSubmit={saveGoal} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"><div className="flex items-center justify-between"><h3 className="text-lg font-semibold">{goalEditId?'Edit goal or commitment':'Create business goal'}</h3><button type="button" onClick={closeGoal} className="text-sm text-slate-500">Close</button></div>{fromNote && <div className="mt-3"><PrefillBanner action="Create goal"/></div>}<div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><label className={label}>Title *</label><input required maxLength={200} className={field} value={goalForm.title} onChange={(e)=>setGoalForm((f)=>({...f,title:e.target.value}))}/></div><div><label className={label}>Business</label><select className={field} value={goalForm.business_id??''} onChange={(e)=>setGoalForm((f)=>({...f,business_id:e.target.value?Number(e.target.value):null}))}><option value="">No business selected</option>{businesses.map((b)=><option key={b.id} value={b.id}>{b.name}</option>)}</select></div><div><label className={label}>Type</label><select className={field} value={goalForm.goal_type} onChange={(e)=>setGoalForm((f)=>({...f,goal_type:e.target.value as GoalForm['goal_type']}))}>{goalTypes.map((v)=><option key={v} value={v}>{goalTypeLabel(v)}</option>)}</select></div><div><label className={label}>Start date</label><input type="date" className={field} value={goalForm.start_date??''} onChange={(e)=>setGoalForm((f)=>({...f,start_date:e.target.value||null}))}/></div><div><label className={label}>Target date</label><input type="date" className={field} value={goalForm.target_date??''} onChange={(e)=>setGoalForm((f)=>({...f,target_date:e.target.value||null}))}/></div><div><label className={label}>Priority</label><select className={field} value={goalForm.priority} onChange={(e)=>setGoalForm((f)=>({...f,priority:e.target.value as GoalForm['priority']}))}>{['auto','urgent','high','medium','low'].map((v)=><option key={v} value={v}>{priorityLabel(v)}</option>)}</select></div><div><label className={label}>Status</label><select className={field} value={goalForm.status} onChange={(e)=>setGoalForm((f)=>({...f,status:e.target.value as GoalForm['status']}))}>{goalStatuses.map((v)=><option key={v} value={v}>{statusLabel(v)}</option>)}</select></div><div className="sm:col-span-2"><label className={label}>What problem are we solving?</label><textarea rows={3} className={field} value={goalForm.description??''} onChange={(e)=>setGoalForm((f)=>({...f,description:e.target.value}))}/></div><details className="sm:col-span-2 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-xs font-semibold text-slate-700">Optional: extra context</summary>
<div className="mt-3"><label className={label}>Goal type</label><select className={field} value={goalForm.goal_type} onChange={(e)=>setGoalForm((f)=>({...f,goal_type:e.target.value as GoalForm['goal_type']}))}>{goalTypes.map((v)=><option key={v} value={v}>{goalTypeLabel(v)}</option>)}</select></div>
<div className="mt-3"><label className={label}>Start date</label><input type="date" className={field} value={goalForm.start_date??''} onChange={(e)=>setGoalForm((f)=>({...f,start_date:e.target.value||null}))}/></div>
<div className="mt-3"><label className={label}>Status</label><select className={field} value={goalForm.status} onChange={(e)=>setGoalForm((f)=>({...f,status:e.target.value as GoalForm['status']}))}>{goalStatuses.map((v)=><option key={v} value={v}>{statusLabel(v)}</option>)}</select></div>
<div className="mt-3"><label className={label}>What the boss said / source context</label><textarea rows={2} className={field} value={goalForm.source_notes??''} onChange={(e)=>setGoalForm((f)=>({...f,source_notes:e.target.value}))}/></div>
</details></div><div className="mt-5 flex justify-end gap-2"><button type="button" className={secondary} onClick={closeGoal}>Cancel</button><button disabled={saving} className={primary}>{saving?'Saving…':fromNote?'Create goal':'Save goal'}</button></div></form></div>}
  </div>;
}
