import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Linkify from '../Linkify';
import { TaskComposerModal } from '../TaskComposer';
import { pmApi } from '../../../lib/pmApi';
import { visitPm } from '../../../lib/pmNav';
import type { PmBusiness, PmOperationGoal, PmOperationPlan, PmOperationTick, PmOperationWorkSuggestion } from '../../../types/pm';
import PlanDiscoveryPanel from './PlanDiscoveryPanel';
import { Pill, field, label, primary, priorityLabel, secondary, statusLabel } from './shared';
import { HealthPill, ProgressBar, checklistOf, goalSummary, planSummary, type Summary } from './progress';

/** Business → Goals → Plans. Every level folds, and what is open is remembered in this browser. */

const STORE = 'pm.operations.planTree.open';
const small = 'rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50';
const danger = 'rounded-md px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50';
const NONE = 'none';

const readOpen = (): Record<string, boolean> => {
  try { return JSON.parse(window.localStorage.getItem(STORE) || '{}') || {}; } catch { return {}; }
};

type GoalNode = { goal: PmOperationGoal; plans: PmOperationPlan[] };
type BusinessNode = { key: string; id: number | null; name: string; business: PmBusiness | null; goals: GoalNode[]; loose: PmOperationPlan[] };

export type PlanTreeProps = {
  businesses: PmBusiness[];
  goals: PmOperationGoal[];
  /** Goals and plans after the filters above the tree. */
  plans: PmOperationPlan[];
  /** Every plan, so a filter cannot hide that a goal still has some. */
  allPlans: PmOperationPlan[];
  filtering: boolean;
  businessFilter: string;
  /** A plan to open and scroll to, e.g. picked on the Overview tab or just saved. */
  focusPlanId: number | null;
  onFocused: () => void;
  onNewGoal: (businessId: number | null) => void;
  onEditGoal: (goal: PmOperationGoal) => void;
  onDeleteGoal: (goal: PmOperationGoal) => void;
  onNewPlan: (goal: PmOperationGoal | null, businessId: number | null) => void;
  onEditPlan: (plan: PmOperationPlan) => void;
  onDuplicatePlan: (plan: PmOperationPlan) => void;
  onDeletePlan: (plan: PmOperationPlan) => void;
  onTransition: (plan: PmOperationPlan, status: string) => void;
  onPlanUpdated: (plan: PmOperationPlan) => void;
  /** A tick is being saved. */
  ticking: boolean;
  onTick: (plan: PmOperationPlan, change: PmOperationTick) => void;
  onBusinessesChanged: (next: PmBusiness[], notice: string) => void;
  onError: (message: string) => void;
};

function Row({ open, onToggle, title, meta, actions, summary, className = '' }: { open: boolean; onToggle: () => void; title: ReactNode; meta?: ReactNode; actions?: ReactNode; summary?: Summary; className?: string }) {
  return <div className={`flex flex-wrap items-center justify-between gap-2 p-3 ${className}`}>
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-[12rem] flex-1 items-start gap-2 text-left">
      <span aria-hidden className={`mt-0.5 inline-block w-3 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>
      <span className="min-w-0"><span className="block break-words text-sm font-semibold text-slate-900">{title}</span>{meta && <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">{meta}</span>}</span>
    </button>
    {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
    {summary && <div className="w-full pl-5"><ProgressBar summary={summary}/></div>}
  </div>;
}

export default function PlanTree(props: PlanTreeProps) {
  const { businesses, goals, plans, filtering, businessFilter, focusPlanId } = props;
  const [open, setOpen] = useState<Record<string, boolean>>(readOpen);
  const [form, setForm] = useState<{ id: number | null; name: string; description: string; status: 'active' | 'paused' } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [dispatch, setDispatch] = useState<{ plan: PmOperationPlan; phaseIndex: number; suggestion?: PmOperationWorkSuggestion } | null>(null);
  // Businesses with nothing in them stay out of the list unless asked for.
  const [showEmpty, setShowEmpty] = useState(false);

  useEffect(() => {
    try { window.localStorage.setItem(STORE, JSON.stringify(open)); } catch { /* private window: folding still works */ }
  }, [open]);

  const tree = useMemo<BusinessNode[]>(() => {
    const nodes = new Map<string, BusinessNode>();
    const node = (id: number | null, name?: string): BusinessNode => {
      const key = id === null ? NONE : String(id);
      let found = nodes.get(key);
      if (!found) {
        const business = businesses.find((b) => b.id === id) ?? null;
        found = { key, id, name: business?.name ?? name ?? 'No business', business, goals: [], loose: [] };
        nodes.set(key, found);
      }
      return found;
    };
    businesses.forEach((b) => node(b.id));
    const goalNodes = new Map<number, GoalNode>();
    // A goal or plan can point at a business that is no longer in the list, so nodes come from them too.
    goals.forEach((goal) => {
      const entry: GoalNode = { goal, plans: [] };
      goalNodes.set(goal.id, entry);
      node(goal.business_id, goal.business?.name).goals.push(entry);
    });
    plans.forEach((plan) => {
      const under = plan.goal_id === null ? undefined : goalNodes.get(plan.goal_id);
      if (under) under.plans.push(plan);
      else node(plan.business_id, plan.business?.name).loose.push(plan);
    });
    const size = (n: BusinessNode) => n.goals.length + n.loose.length;
    return Array.from(nodes.values())
      .filter((n) => (businessFilter === 'all' || n.key === businessFilter) && (size(n) > 0 || (showEmpty && !filtering)))
      .sort((a, b) => Number(a.id === null) - Number(b.id === null) || Number(size(b) > 0) - Number(size(a) > 0) || a.name.localeCompare(b.name));
  }, [businesses, goals, plans, filtering, businessFilter, showEmpty]);

  // Businesses that hold something start open; goals and plans start closed.
  const isOpen = (key: string, fallback = false) => filtering && !key.startsWith('p') ? true : open[key] ?? fallback;
  const toggle = (key: string, fallback = false) => setOpen((o) => ({ ...o, [key]: !(o[key] ?? fallback) }));
  const setAll = (value: boolean) => setOpen(() => {
    const next: Record<string, boolean> = {};
    tree.forEach((b) => {
      next[`b${b.key}`] = value; next[`l${b.key}`] = value;
      b.goals.forEach((g) => { next[`g${g.goal.id}`] = value; g.plans.forEach((p) => { next[`p${p.id}`] = value; }); });
      b.loose.forEach((p) => { next[`p${p.id}`] = value; });
    });
    return next;
  });

  useEffect(() => {
    if (focusPlanId === null) return;
    const holder = tree.find((b) => b.loose.some((p) => p.id === focusPlanId) || b.goals.some((g) => g.plans.some((p) => p.id === focusPlanId)));
    if (!holder) return;
    const goal = holder.goals.find((g) => g.plans.some((p) => p.id === focusPlanId));
    setOpen((o) => ({ ...o, [`b${holder.key}`]: true, [goal ? `g${goal.goal.id}` : `l${holder.key}`]: true, [`p${focusPlanId}`]: true }));
    window.setTimeout(() => document.getElementById(`plan-${focusPlanId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
    props.onFocused();
  }, [focusPlanId, tree]);

  function editBusiness(b: PmBusiness | null) {
    setFormError('');
    setForm({ id: b?.id ?? null, name: b?.name ?? '', description: b?.description ?? '', status: b?.status ?? 'active' });
  }
  async function saveBusiness(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true); setFormError('');
    try {
      const payload = { name: form.name.trim(), description: form.description.trim() || null, status: form.status };
      const { data } = form.id ? await pmApi.updateBusiness(form.id, payload) : await pmApi.createBusiness(payload);
      const rest = businesses.filter((b) => b.id !== data.business.id);
      props.onBusinessesChanged([...rest, data.business].sort((a, b) => a.name.localeCompare(b.name)), 'Business saved.');
      setForm(null);
      // A new business has nothing in it, so go straight to its first goal.
      if (!form.id) { setOpen((o) => ({ ...o, [`b${data.business.id}`]: true })); props.onNewGoal(data.business.id); }
    } catch (e) { setFormError((e as any)?.response?.data?.message || 'Could not save this business.'); }
    finally { setSaving(false); }
  }
  async function deleteBusiness(b: PmBusiness) {
    if (!window.confirm(`Delete the business “${b.name}”? This cannot be undone.`)) return;
    try {
      await pmApi.deleteBusiness(b.id);
      props.onBusinessesChanged(businesses.filter((x) => x.id !== b.id), 'Business deleted.');
    } catch (e) { props.onError((e as any)?.response?.data?.message || 'Could not delete this business.'); }
  }

  function removeGoal(node: GoalNode) {
    // The server refuses too; saying it here keeps the reason next to the button that was pressed.
    const linked = props.allPlans.filter((p) => p.goal_id === node.goal.id).length;
    if (linked) { window.alert(`“${node.goal.title}” has ${linked} plan(s). Delete those plans, or move them to another goal, first.`); return; }
    props.onDeleteGoal(node.goal);
  }

  async function restoreRevision(plan: PmOperationPlan, revisionId: number) {
    if (!window.confirm('Restore this saved plan version? The current version will also be saved to the revision history first.')) return;
    try {
      await pmApi.restoreOperationPlanRevision(plan.id, revisionId);
      const { data } = await pmApi.operationPlans();
      const updated = data.plans.find((item) => item.id === plan.id);
      if (updated) props.onPlanUpdated(updated);
    } catch (e:any) {
      props.onError(e?.response?.data?.message || 'Could not restore that plan version.');
    }
  }

  function planRow(p: PmOperationPlan) {
    const key = `p${p.id}`;
    const shown = isOpen(key);
    const editable = !['archived', 'rejected'].includes(p.status);
    const details: [string, string | null][] = [
      ['Objective', p.objective], ['Background', p.background], ['Proposed approach', p.proposed_approach],
      ['Resources', p.resource_requirements], ['Expected outcomes', p.expected_outcomes], ['Risks', p.risks],
      ['Boss feedback', p.boss_comments], ['Approval notes', p.approval_notes], ['Additional notes', p.additional_notes],
    ];
    const filled = details.filter(([, v]) => v);
    const goal = goals.find((g) => g.id === p.goal_id) ?? null;
    const summary = planSummary(p, goal);
    const locked = !editable || props.ticking;
    const docKey = `d${p.id}`;
    return <div key={p.id} id={`plan-${p.id}`} className="scroll-mt-24 rounded-lg border border-slate-200 bg-white">
      <Row open={shown} onToggle={() => toggle(key)} title={p.title} summary={summary}
        meta={<><HealthPill summary={summary}/><Pill value={p.status}/><Pill value={p.effective_priority}/><span>{p.proposed_tasks.length} phase(s){p.timeline.length ? ` · ${p.timeline.filter((m) => m.done).length}/${p.timeline.length} milestones` : ''} · updated {p.updated_at?.slice(0, 10)}</span></>}
        actions={<>
          {editable && <button type="button" className={small} onClick={() => props.onEditPlan(p)}>Edit</button>}
          <button type="button" className={small} onClick={() => props.onDuplicatePlan(p)}>Duplicate</button>
          <button type="button" className={danger} onClick={() => props.onDeletePlan(p)}>Delete</button>
        </>}/>
      {shown && <div className="border-t border-slate-100 p-3">
        <PlanDiscoveryPanel plan={p} onPlanUpdated={props.onPlanUpdated} onError={props.onError}/>
        {p.proposed_tasks.length === 0 && p.timeline.length === 0 && <p className="text-sm text-slate-500">No strategy phases yet. Press Edit and add phases to define the work at a strategic level.</p>}
        {p.proposed_tasks.length > 0 && <div className="flex flex-col gap-2">{p.proposed_tasks.map((t, i) => {
          const list = checklistOf(t);
          const done = list.filter((c) => c.done).length;
          const taskKey = `p${p.id}t${i}`;
          const taskOpen = open[taskKey] ?? false;
          const linked = t.task_links ?? [];
          const suggestions = t.work_suggestions ?? [];
          return <div key={i} className="rounded-lg border border-slate-200">
            <Row open={taskOpen} onToggle={() => toggle(taskKey)} title={t.title} summary={{ done, total: list.length, percent: Math.round((done / list.length) * 100), health: null, reason: '' }}
              meta={<span>{t.responsible || 'Unassigned role'} · {t.due_date || 'No target date'} · {priorityLabel(t.priority || 'auto')} · {linked.length} linked task(s)</span>}
              actions={['approved', 'in_progress'].includes(p.status) ? <button type="button" className={small} onClick={() => setDispatch({ plan: p, phaseIndex: i })}>＋ Give work to devops</button> : undefined}/>
            {taskOpen && <div className="border-t border-slate-100 p-2">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Strategy checklist · independent from Taskmandu delivery</p>
              <ul>{list.map((c, n) => <li key={n}><label className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={c.done} disabled={locked} onChange={(e) => props.onTick(p, { kind: 'task', index: i, item: n, text: c.text, done: e.target.checked })}/>
                <span className={`break-words text-sm ${c.done ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{c.text}</span>
              </label></li>)}</ul>
              {suggestions.length > 0 && <div className="mt-3 border-t border-slate-100 pt-3">
                <h5 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">AI work suggestions · {suggestions.length} (not yet assigned)</h5>
                <div className="space-y-2">{suggestions.map((work, wi) => <div key={wi} className="rounded-lg bg-indigo-50/50 p-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-800">{work.title}</p><p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{work.description}</p></div>
                    <span className="text-[11px] text-slate-500">{priorityLabel(work.priority || 'medium')}</span>
                  </div>
                  {work.acceptance_criteria?.length ? <ul className="mt-2 list-disc pl-4 text-xs text-slate-600">{work.acceptance_criteria.map((criterion, ci) => <li key={ci}>{criterion}</li>)}</ul> : null}
                  {work.dependencies && <p className="mt-1 text-[11px] text-slate-500">Dependency: {work.dependencies}</p>}
                  {['approved','in_progress'].includes(p.status) && <button type="button" className={small+' mt-2'} onClick={() => setDispatch({ plan: p, phaseIndex: i, suggestion: work })}>Create this task in Taskmandu ↗</button>}
                </div>)}</div>
              </div>}
              <div className="mt-3 border-t border-slate-100 pt-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Taskmandu delivery · {linked.length} task(s)</h5>
                  <span className="text-xs text-slate-500">Synced status; does not tick the strategy checklist</span>
                </div>
                {linked.length > 0 ? <ul className="space-y-2">{linked.map((item) => <li key={item.task_id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 text-xs">
                  <span className="min-w-0 flex-1 font-medium text-slate-800">{item.url && /^https?:\/\//i.test(item.url) ? <a href={item.url} target="_blank" rel="noreferrer" className="underline decoration-slate-300 underline-offset-2">{item.title}</a> : item.title}</span>
                  <Pill value={item.status || 'Status unknown'}/>
                  <span className="text-slate-500">{item.assignee || 'Unassigned'} · {item.due_at || 'No due date'}{item.project_name ? ` · ${item.project_name}` : ''}</span>
                </li>)}</ul> : <p className="text-xs text-slate-500">No Taskmandu work linked yet. Use “Give work to devops” to create the first task with the standard global task form.</p>}
              </div>
            </div>}
          </div>;
        })}</div>}
        {p.timeline.length > 0 && <div className="mt-3 border-t border-slate-100 pt-3"><h5 className="text-sm font-semibold">Milestones</h5>{p.timeline.map((m, i) => <label key={i} className="mt-1 flex cursor-pointer items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={Boolean(m.done)} disabled={locked} onChange={(e) => props.onTick(p, { kind: 'milestone', index: i, text: m.milestone, done: e.target.checked })}/>
          <span className={m.done ? 'text-slate-400 line-through' : 'text-slate-700'}>{m.date || 'No date'} · {m.milestone}{m.notes ? ` — ${m.notes}` : ''}</span>
        </label>)}</div>}
        <div className="mt-3 border-t border-slate-100 pt-3">
          <button type="button" aria-expanded={open[docKey] ?? false} className={small} onClick={() => toggle(docKey)}>{open[docKey] ? 'Hide' : 'Show'} plan document</button>
          {open[docKey] && <>
            <div className="mt-2 text-xs text-slate-500">Submitted: {p.submitted_at?.slice(0, 16).replace('T', ' ') || 'Not submitted'} · Last reviewed: {p.reviewed_at?.slice(0, 16).replace('T', ' ') || 'Not reviewed'}</div>
            {filled.length ? <div className="mt-3 grid gap-3 sm:grid-cols-2">{filled.map(([k, v]) => <div key={k}><div className="text-xs font-semibold text-slate-500">{k}</div><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800"><Linkify>{v as string}</Linkify></p></div>)}</div> : <p className="mt-3 text-sm text-slate-500">Nothing written yet. Press Edit to fill the plan in.</p>}
          </>}
        </div>
        {p.revisions.length > 0 && <div className="mt-3 border-t border-slate-100 pt-3"><h5 className="text-sm font-semibold">Progress & decisions · review history ({p.revisions.length})</h5>{p.revisions.map((r) => <div key={r.id} className="mt-1 text-xs text-slate-600">Revision {r.revision_number} · {statusLabel(r.event)} · {r.created_at?.slice(0, 16).replace('T', ' ')}{r.change_reason ? ` — ${r.change_reason}` : ''}{['draft','changes_requested'].includes(p.status) && <button type="button" className="ml-2 text-indigo-700 underline" onClick={() => void restoreRevision(p, r.id)}>Restore this version</button>}</div>)}</div>}
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {p.status === 'draft' || p.status === 'changes_requested' ? <button type="button" className={primary} onClick={() => props.onTransition(p, 'submitted_for_approval')}>Submit for boss review</button> : null}
          {p.status === 'submitted_for_approval' ? <><button type="button" className={primary} onClick={() => props.onTransition(p, 'approved')}>Record approval</button><button type="button" className={secondary} onClick={() => props.onTransition(p, 'changes_requested')}>Request changes</button><button type="button" className={secondary} onClick={() => props.onTransition(p, 'rejected')}>Record rejection</button></> : null}
          {p.status === 'approved' ? <button type="button" className={primary} onClick={() => props.onTransition(p, 'in_progress')}>Start execution</button> : null}
          {p.status === 'in_progress' ? <button type="button" className={primary} onClick={() => props.onTransition(p, 'completed')}>Mark completed</button> : null}
          {/* Development tasks are dispatched individually from their strategy phase using the shared global task form. */}
          {/* submitted_for_approval and rejected plans follow the server's allowed moves. */}
          {!['archived', 'submitted_for_approval'].includes(p.status) && <button type="button" className={secondary} onClick={() => props.onTransition(p, 'archived')}>Archive</button>}
        </div>
      </div>}
    </div>;
  }

  const healthCounts = goals.filter((g) => g.status === 'active').map((g) => goalSummary(g, props.allPlans).health);

  return <div className="flex flex-col gap-2">
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {([['On track', 'on_track', 'text-emerald-700'], ['At risk', 'at_risk', 'text-amber-700'], ['Off track', 'off_track', 'text-rose-700'], ['No date or checklist', null, 'text-slate-600']] as const).map(([name, key, tone]) => <div key={name} className="rounded-xl border border-slate-200 bg-white p-3"><div className="text-xs text-slate-500">{name}</div><div className={`text-2xl font-semibold ${tone}`}>{healthCounts.filter((h) => h === key).length}</div></div>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex gap-1.5"><button type="button" className={small} onClick={() => setAll(true)}>Expand all</button><button type="button" className={small} onClick={() => setAll(false)}>Collapse all</button></div>
      <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={showEmpty} disabled={filtering} onChange={(e) => setShowEmpty(e.target.checked)}/> Show empty businesses</label><button type="button" className={small} onClick={() => editBusiness(null)}>+ New business</button></div>
    </div>

    {tree.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">{filtering || businessFilter !== 'all' ? 'No goals or plans match these filters.' : 'No goals yet. Press “+ New goal / date” and pick a business.'}</p>}

    {tree.map((b) => {
      const planCount = b.loose.length + b.goals.reduce((n, g) => n + g.plans.length, 0);
      const fallback = b.goals.length > 0 || b.loose.length > 0;
      const shown = isOpen(`b${b.key}`, fallback);
      const links = b.business?.project_links ?? [];
      const project = links.find((l) => l.is_primary) ?? links[0];
      return <section key={b.key} className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <Row className="bg-slate-50/70" open={shown} onToggle={() => toggle(`b${b.key}`, fallback)} title={b.name}
          meta={<><span>{b.goals.length} goal(s) · {planCount} plan(s)</span>{b.business?.status === 'paused' && <Pill value="paused"/>}</>}
          actions={<>
            {b.id !== null && b.business && <button type="button" className={small} onClick={() => props.onNewGoal(b.id)}>+ Goal</button>}
            <button type="button" className={small} onClick={() => props.onNewPlan(null, b.business ? b.id : null)}>+ Plan</button>
            {project && <button type="button" className={small} onClick={() => visitPm('projects', { project: project.project_id })}>Open project →</button>}
            {b.business && <button type="button" className={small} onClick={() => editBusiness(b.business)}>Edit</button>}
            {b.business && links.length === 0 && <button type="button" className={danger} onClick={() => void deleteBusiness(b.business!)}>Delete</button>}
          </>}/>
        {shown && <div className="flex flex-col gap-2 border-t border-slate-200 p-2 sm:pl-6">
          {b.business?.description && <p className="whitespace-pre-wrap px-1 text-xs text-slate-500">{b.business.description}</p>}
          {b.goals.map((node) => {
            const g = node.goal;
            const goalShown = isOpen(`g${g.id}`);
            // All of the goal's plans count, including any the filters are hiding.
            const summary = goalSummary(g, props.allPlans);
            return <div key={g.id} className="rounded-lg border border-indigo-100">
              <Row className="bg-indigo-50/40" open={goalShown} onToggle={() => toggle(`g${g.id}`)} title={g.title} summary={summary}
                meta={<><HealthPill summary={summary}/><Pill value={g.status}/><Pill value={g.effective_priority}/><span>{statusLabel(g.goal_type)} · {g.target_date || 'No target date'} · {node.plans.length} plan(s)</span></>}
                actions={<>
                  <button type="button" className={small} onClick={() => props.onNewPlan(g, g.business_id)}>+ Plan</button>
                  <button type="button" className={small} onClick={() => props.onEditGoal(g)}>Edit</button>
                  <button type="button" className={danger} onClick={() => removeGoal(node)}>Delete</button>
                </>}/>
              {goalShown && <div className="flex flex-col gap-2 border-t border-indigo-100 p-2 sm:pl-6">
                {g.description && <p className="whitespace-pre-wrap break-words px-1 text-xs text-slate-600"><Linkify>{g.description}</Linkify></p>}
                {g.source_notes && <p className="whitespace-pre-wrap break-words px-1 text-xs text-slate-500">Source: <Linkify>{g.source_notes}</Linkify></p>}
                {node.plans.length ? node.plans.map(planRow) : <p className="px-1 py-2 text-sm text-slate-500">No plans for this goal yet.</p>}
              </div>}
            </div>;
          })}
          {b.loose.length > 0 && <div className="rounded-lg border border-dashed border-slate-300">
            <Row open={isOpen(`l${b.key}`, true)} onToggle={() => toggle(`l${b.key}`, true)} title="Plans without a goal" meta={<span>{b.loose.length} plan(s)</span>}/>
            {isOpen(`l${b.key}`, true) && <div className="flex flex-col gap-2 border-t border-dashed border-slate-300 p-2 sm:pl-6">{b.loose.map(planRow)}</div>}
          </div>}
          {b.goals.length === 0 && b.loose.length === 0 && <p className="px-1 py-2 text-sm text-slate-500">No goals or plans yet.</p>}
        </div>}
      </section>;
    })}

    {dispatch && (() => {
      const phase = dispatch.plan.proposed_tasks[dispatch.phaseIndex];
      if (!phase) return null;
      const business = businesses.find((item) => item.id === dispatch.plan.business_id);
      const linkedProjects = business?.project_links ?? [];
      const preferredProject = linkedProjects.find((item) => item.is_primary) ?? (linkedProjects.length === 1 ? linkedProjects[0] : undefined);
      const suggestion = dispatch.suggestion;
      const suggestedPriority = suggestion?.priority ?? phase.priority ?? 'medium';
      const priority = suggestedPriority === 'urgent' ? 'Critical' : suggestedPriority === 'high' ? 'High' : suggestedPriority === 'low' ? 'Low' : 'Medium';
      const description = [
        suggestion?.description ?? phase.description,
        suggestion?.acceptance_criteria?.length ? 'Acceptance criteria:\\n- '+suggestion.acceptance_criteria.join('\\n- ') : '',
        suggestion?.dependencies ? `Dependencies: ${suggestion.dependencies}` : (!suggestion && phase.dependencies ? `Dependencies: ${phase.dependencies}` : ''),
        !suggestion ? phase.notes : '',
      ].filter(Boolean).join('\\n\\n');
      const taskTitle = suggestion?.title ?? phase.title;
      return <TaskComposerModal
        heading={`Give work to devops · ${phase.title}`}
        maxTasks={1}
        initial={[{
          title: taskTitle,
          description,
          priority,
          ...(phase.due_date ? { dueDate: phase.due_date } : {}),
          ...(preferredProject ? { projectId: preferredProject.project_id, projectName: preferredProject.project_name, projectConfirmed: true } : {}),
        }]}
        onClose={() => setDispatch(null)}
        onCreated={({ results }) => {
          const result = results.find((item) => item.index === 0) ?? results[0];
          if (!result?.ok || !result.task_id || !result.card_id) {
            props.onError('The Taskmandu task result did not include a linkable task ID. Check Taskmandu before trying again.');
            return;
          }
          void pmApi.linkOperationPlanPhaseTask(dispatch.plan.id, dispatch.phaseIndex, {
            task_id: result.task_id,
            card_id: result.card_id,
          }).then(({ data }) => {
            props.onPlanUpdated(data.plan);
            setDispatch(null);
          }).catch(() => {
            props.onError('Taskmandu created the task, but PM Dashboard could not link it to this phase. Do not create it again; refresh the plan and retry the link after checking the task in Taskmandu.');
          });
        }}
      />;
    })()}
    {form && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-3" role="dialog" aria-modal="true" aria-label="Business editor">
      <form onSubmit={saveBusiness} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <h3 className="text-lg font-semibold">{form.id ? 'Edit business' : 'New business'}</h3>
        {formError && <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
        <label className="mt-3 block"><span className={label}>Name *</span><input required maxLength={160} className={field} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}/></label>
        <label className="mt-3 block"><span className={label}>Description</span><textarea rows={3} maxLength={3000} className={field} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></label>
        <label className="mt-3 block"><span className={label}>Status</span><select className={field} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'active' | 'paused' })}><option value="active">Active</option><option value="paused">Paused</option></select></label>
        <p className="mt-3 text-xs text-slate-500">Saved in this dashboard only. Nothing is changed in Taskmandu.</p>
        <div className="mt-4 flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setForm(null)}>Cancel</button><button disabled={saving} className={primary}>{saving ? 'Saving…' : 'Save business'}</button></div>
      </form>
    </div>}
  </div>;
}
