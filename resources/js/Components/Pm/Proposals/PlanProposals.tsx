import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { pmApi } from '../../../lib/pmApi';
import type { PmOperationGoal, PmOperationPlan, PmRoadmapItem } from '../../../types/pm';
import PopupForm from '../Operations/PopupForm';

/**
 * Proposals are a live view of Goals & plans: nothing is copied, so an edit on either tab shows on both.
 * A plan appears here once it is submitted for boss review.
 */
const btn = 'rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50';
const primary = 'rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
const input = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

const STATUS: Record<string, [string, string]> = {
  draft: ['Draft', 'bg-slate-100 text-slate-700'], submitted_for_approval: ['Waiting for boss', 'bg-indigo-100 text-indigo-700'],
  changes_requested: ['Changes requested', 'bg-amber-100 text-amber-800'], approved: ['Approved', 'bg-emerald-100 text-emerald-700'],
  rejected: ['Rejected', 'bg-rose-100 text-rose-700'], in_progress: ['In progress', 'bg-sky-100 text-sky-700'],
  completed: ['Completed', 'bg-emerald-100 text-emerald-700'], archived: ['Archived', 'bg-slate-100 text-slate-500'],
};

type Field = { key: string; label: string; type?: 'text' | 'date' | 'number' | 'area' | 'status' };
type Editing = { title: string; fields: Field[]; values: Record<string, string>; original: string; save: (v: Record<string, string>) => Promise<unknown> };
type GoalGroup = { goal: PmOperationGoal | null; plans: PmOperationPlan[] };
type BusinessGroup = { key: string; name: string; goals: GoalGroup[]; plans: PmOperationPlan[] };

const tasksOf = (p: PmOperationPlan) => [...(p.roadmap_items ?? [])].sort((a, b) => a.sequence - b.sequence || a.id - b.id);
const progress = (plans: PmOperationPlan[]) => {
  const tasks = plans.flatMap(tasksOf).filter((t) => t.status !== 'cancelled');
  const done = tasks.filter((t) => t.status === 'completed').length;
  return { done, total: tasks.length, hours: tasks.reduce((n, t) => n + (Number(t.task_details?.estimate_hours) || 0), 0) };
};
const day = (d?: string | null) => (d ? new Date(d.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const words = (s: string) => s.replace(/_/g, ' ');

function Section({ title, text }: { title: string; text?: string | null }) {
  if (!text?.trim()) return null;
  return <div className="mt-2"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</p><p className="whitespace-pre-wrap break-words text-sm text-slate-800">{text}</p></div>;
}

/** The proposal template for one plan, used on screen and in the printed report. */
function PlanDocument({ plan, onEditTask }: { plan: PmOperationPlan; onEditTask?: (t: PmRoadmapItem) => void }) {
  const tasks = tasksOf(plan);
  return <div>
    <p className="text-xs text-slate-500">{day(plan.start_date)} → {day(plan.target_date)} · {plan.effective_priority} priority · submitted {day(plan.submitted_at)}</p>
    <Section title="Objective" text={plan.objective}/>
    <Section title="Background" text={plan.background}/>
    <Section title="Proposed approach" text={plan.proposed_approach}/>
    <Section title="Expected outcomes" text={plan.expected_outcomes}/>
    <Section title="Resources" text={plan.resource_requirements}/>
    <Section title="Risks" text={plan.risks}/>
    <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Tasks ({tasks.length})</p>
    {tasks.length === 0 ? <p className="text-sm text-slate-500">No tasks yet.</p> : <table className="mt-1 w-full table-fixed text-left text-xs">
      <thead className="text-slate-500"><tr><th className="py-1">Task</th><th className="w-24">Owner</th><th className="w-24">Due</th><th className="w-12">Hours</th><th className="w-20">Status</th>{onEditTask && <th className="w-12"/>}</tr></thead>
      <tbody>{tasks.map((t, i) => <tr key={t.id} className="break-inside-avoid border-t border-slate-100 align-top">
        <td className="py-1.5 pr-2"><p className="font-medium text-slate-900">{i + 1}. {t.title}</p>
          {t.description && <p className="whitespace-pre-wrap break-words text-slate-500">{t.description}</p>}
          {t.task_details?.subtasks?.length ? <ul className="list-disc pl-4 text-slate-600">{t.task_details.subtasks.map((s, n) => <li key={n}>{s.title}</li>)}</ul> : null}</td>
        <td>{t.task_details?.owner_name || t.task?.assignee || '—'}</td><td>{day(t.task_details?.due_date || t.target_date)}</td>
        <td>{t.task_details?.estimate_hours ?? '—'}</td><td className="capitalize">{words(t.status)}</td>
        {onEditTask && <td><button type="button" className={btn} onClick={() => onEditTask(t)}>Edit</button></td>}
      </tr>)}</tbody>
    </table>}
    <Section title="Boss comments" text={plan.boss_comments}/>
    <Section title="Approval notes" text={plan.approval_notes}/>
  </div>;
}

function Report({ business, picked, onClose }: { business: BusinessGroup; picked: number[]; onClose: () => void }) {
  const groups = business.goals.map((g) => ({ ...g, plans: g.plans.filter((p) => picked.includes(p.id)) })).filter((g) => g.plans.length);
  const all = groups.flatMap((g) => g.plans);
  const total = progress(all);
  return createPortal(<div className="pm-report fixed inset-0 z-[100] overflow-y-auto bg-white">
    <style>{'@media print { body > *:not(.pm-report) { display: none !important; } .pm-report { position: static !important; overflow: visible !important; } }'}</style>
    <div className="mx-auto max-w-3xl p-6">
      <div className="mb-4 flex justify-end gap-2 print:hidden"><button type="button" className={primary} onClick={() => window.print()}>Print / save as PDF</button><button type="button" className={btn} onClick={onClose}>Close</button></div>
      <h1 className="text-2xl font-bold text-slate-900">{business.name}: proposal report</h1>
      <p className="text-sm text-slate-500">{day(new Date().toLocaleDateString('en-CA'))} · {all.length} plan(s) · {total.done} of {total.total} tasks done · {total.hours} estimated hours</p>
      {groups.map((g) => <section key={g.goal?.id ?? 'none'} className="mt-6">
        <h2 className="border-b-2 border-slate-800 pb-1 text-lg font-semibold">{g.goal ? `Goal: ${g.goal.title}` : 'Plans without a goal'}</h2>
        {g.goal && <><p className="mt-1 text-xs text-slate-500">{day(g.goal.start_date)} → {day(g.goal.target_date)}</p><Section title="Intended outcome" text={g.goal.description}/></>}
        {g.plans.map((p) => <article key={p.id} className="mt-4">
          <h3 className="text-base font-semibold text-slate-900">Plan: {p.title} <span className="text-xs font-normal text-slate-500">({STATUS[p.status]?.[0] ?? p.status})</span></h3>
          <PlanDocument plan={p}/>
        </article>)}
      </section>)}
    </div>
  </div>, document.body);
}

export default function PlanProposals({ active, focusPlan }: { active: boolean; focusPlan: number | null }) {
  const [plans, setPlans] = useState<PmOperationPlan[]>([]);
  const [goals, setGoals] = useState<PmOperationGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState(false);
  const [open, setOpen] = useState<number[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [report, setReport] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const focused = useRef<HTMLDivElement>(null);

  async function load() {
    try {
      const [p, g] = await Promise.all([pmApi.operationPlans(), pmApi.operationGoals()]);
      setPlans(p.data.plans); setGoals(g.data.goals); setError('');
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to load proposals.'); }
    finally { setLoading(false); }
  }
  // Reload every time the tab is opened, so changes made on Goals & plans are here.
  useEffect(() => { if (active) void load(); }, [active]);
  useEffect(() => { if (focusPlan) setOpen((o) => (o.includes(focusPlan) ? o : [...o, focusPlan])); }, [focusPlan]);
  useEffect(() => { if (active) focused.current?.scrollIntoView({ block: 'center' }); }, [active, focusPlan, plans]);

  const tree = useMemo<BusinessGroup[]>(() => {
    const shown = plans.filter((p) => p.status !== 'archived' && (drafts || p.status !== 'draft'));
    const byKey = new Map<string, BusinessGroup>();
    for (const plan of shown) {
      const goal = goals.find((g) => g.id === plan.goal_id) ?? null;
      const id = plan.business_id ?? goal?.business_id ?? null;
      const key = String(id ?? 'none');
      const group = byKey.get(key) ?? { key, name: plan.business?.name ?? goal?.business?.name ?? 'No business linked', goals: [], plans: [] };
      byKey.set(key, group);
      let inGoal = group.goals.find((g) => g.goal?.id === goal?.id);
      if (!inGoal) group.goals.push((inGoal = { goal, plans: [] }));
      inGoal.plans.push(plan); group.plans.push(plan);
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [plans, goals, drafts]);

  const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const edit = (title: string, fields: Field[], source: Record<string, unknown>, save: Editing['save']) => {
    const values = Object.fromEntries(fields.map((f) => [f.key, source[f.key] == null ? '' : String(source[f.key])]));
    setFormError(''); setEditing({ title, fields, values, original: JSON.stringify(values), save });
  };
  const editGoal = (g: PmOperationGoal) => edit('Edit goal', [{ key: 'title', label: 'Goal' }, { key: 'start_date', label: 'Start', type: 'date' }, { key: 'target_date', label: 'Target', type: 'date' }, { key: 'description', label: 'Intended outcome', type: 'area' }], g as any,
    (v) => pmApi.updateOperationGoal(g.id, v as any));
  const editPlan = (p: PmOperationPlan) => edit('Edit plan', [{ key: 'title', label: 'Plan' }, { key: 'start_date', label: 'Start', type: 'date' }, { key: 'target_date', label: 'Target', type: 'date' }, { key: 'objective', label: 'Objective', type: 'area' }, { key: 'background', label: 'Background', type: 'area' }, { key: 'proposed_approach', label: 'Proposed approach', type: 'area' }, { key: 'expected_outcomes', label: 'Expected outcomes', type: 'area' }, { key: 'resource_requirements', label: 'Resources', type: 'area' }, { key: 'risks', label: 'Risks', type: 'area' }], p as any,
    (v) => pmApi.updateOperationPlan(p.id, v as any));
  // A task sent to Taskmandu takes its title, status and due date from there, so only its description is edited here.
  const editTask = (p: PmOperationPlan, t: PmRoadmapItem) => t.task
    ? edit('Edit task (title, status and dates come from Taskmandu)', [{ key: 'description', label: 'Description', type: 'area' }], t as any, (v) => pmApi.updateRoadmapItem(p.id, t.id, { description: v.description }))
    : edit('Edit task', [{ key: 'title', label: 'Task' }, { key: 'due', label: 'Due', type: 'date' }, { key: 'hours', label: 'Estimated hours', type: 'number' }, { key: 'status', label: 'Status', type: 'status' }, { key: 'description', label: 'Description', type: 'area' }],
      { ...t, due: t.task_details?.due_date || t.target_date, hours: t.task_details?.estimate_hours },
      (v) => pmApi.updateRoadmapItem(p.id, t.id, { title: v.title, description: v.description, status: v.status as PmRoadmapItem['status'], target_date: v.due || null,
        task_details: { ...(t.task_details ?? {}), due_date: v.due || null, estimate_hours: v.hours ? Number(v.hours) : null } as PmRoadmapItem['task_details'] }));

  async function saveEdit() {
    if (!editing) return;
    if ('title' in editing.values && !editing.values.title.trim()) return setFormError('Enter a title.');
    setSaving(true); setFormError('');
    try { await editing.save(editing.values); setEditing(null); await load(); }
    catch (e: any) { setFormError(e?.response?.data?.message || 'Unable to save.'); }
    finally { setSaving(false); }
  }

  async function decide(p: PmOperationPlan, status: string, label: string) {
    let feedback: string | null = null;
    if (status !== 'submitted_for_approval') { feedback = window.prompt(`${label}: boss comment (optional)`, ''); if (feedback === null) return; }
    try { await pmApi.transitionOperationPlan(p.id, { status, ...(feedback ? { boss_feedback: feedback } : {}) }); await load(); }
    catch (e: any) { setError(e?.response?.data?.message || 'Unable to change the status.'); }
  }

  const planCard = (p: PmOperationPlan): ReactNode => {
    const isOpen = open.includes(p.id);
    const [label, tone] = STATUS[p.status] ?? [p.status, 'bg-slate-100'];
    const c = progress([p]);
    return <div key={p.id} ref={p.id === focusPlan ? focused : undefined} className={`rounded-lg border ${p.id === focusPlan ? 'border-indigo-400' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-center gap-2 p-2">
        <input type="checkbox" aria-label={`Include ${p.title} in the report`} className="h-4 w-4 rounded border-slate-300" checked={picked.includes(p.id)} onChange={() => setPicked((x) => toggle(x, p.id))}/>
        <button type="button" aria-expanded={isOpen} className="min-w-0 flex-1 text-left" onClick={() => setOpen((x) => toggle(x, p.id))}>
          <span className="block truncate text-sm font-semibold text-slate-900">{isOpen ? '▾' : '▸'} {p.title}</span>
          <span className="block pl-4 text-xs text-slate-500">{c.done}/{c.total} tasks done · {c.hours} h</span>
        </button>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
      </div>
      {isOpen && <div className="border-t border-slate-100 p-3">
        <PlanDocument plan={p} onEditTask={p.status === 'rejected' ? undefined : (t) => editTask(p, t)}/>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {p.status !== 'rejected' && <button type="button" className={btn} onClick={() => editPlan(p)}>Edit plan</button>}
          {p.status === 'submitted_for_approval' && <>
            <button type="button" className={primary} onClick={() => void decide(p, 'approved', 'Record approval')}>Record approval</button>
            <button type="button" className={btn} onClick={() => void decide(p, 'changes_requested', 'Request changes')}>Request changes</button>
            <button type="button" className={btn} onClick={() => void decide(p, 'rejected', 'Record rejection')}>Record rejection</button>
          </>}
          {(p.status === 'draft' || p.status === 'changes_requested') && <button type="button" className={primary} onClick={() => void decide(p, 'submitted_for_approval', 'Submit')}>Submit for boss review</button>}
        </div>
      </div>}
    </div>;
  };

  return <div className="space-y-4">
    <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)}/>Also show drafts not yet submitted</label>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading proposals…</p>
      : !tree.length && <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No proposals yet. On Goals &amp; plans, press “Submit for boss review” on a plan.</p>}
    {tree.map((b) => {
      const chosen = b.plans.filter((p) => picked.includes(p.id));
      return <section key={b.key} className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <h3 className="flex-1 text-sm font-semibold">{b.name} <span className="font-normal text-slate-500">· {b.plans.length} plan(s)</span></h3>
          <button type="button" className={btn} onClick={() => setPicked((x) => chosen.length === b.plans.length ? x.filter((id) => !b.plans.some((p) => p.id === id)) : [...new Set([...x, ...b.plans.map((p) => p.id)])])}>{chosen.length === b.plans.length ? 'Clear' : 'Select all'}</button>
          <button type="button" className={primary} disabled={!chosen.length} onClick={() => setReport(b.key)}>Generate report{chosen.length ? ` (${chosen.length})` : ''}</button>
        </div>
        <div className="space-y-4 p-3">
          {b.goals.map((g) => <div key={g.goal?.id ?? 'none'} className="space-y-2">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-sm font-semibold text-slate-700">{g.goal ? `Goal: ${g.goal.title}` : 'Plans without a goal'}</p>
              {g.goal && <button type="button" className={btn} onClick={() => editGoal(g.goal!)}>Edit goal</button>}
            </div>
            <div className="space-y-2 pl-3">{g.plans.map(planCard)}</div>
          </div>)}
        </div>
      </section>;
    })}
    {report && tree.find((b) => b.key === report) && <Report business={tree.find((b) => b.key === report)!} picked={picked} onClose={() => setReport(null)}/>}
    {editing && <PopupForm title={editing.title} dirty={JSON.stringify(editing.values) !== editing.original} saving={saving} saveLabel="Save" error={formError} onSave={() => void saveEdit()} onClose={() => setEditing(null)}>
      <div className="space-y-3">{editing.fields.map((f) => {
        const set = (value: string) => setEditing((e) => e && ({ ...e, values: { ...e.values, [f.key]: value } }));
        return <label key={f.key} className="block text-xs text-slate-600">{f.label}
          {f.type === 'area' ? <textarea rows={3} className={input} value={editing.values[f.key]} onChange={(e) => set(e.target.value)}/>
            : f.type === 'status' ? <select className={input} value={editing.values[f.key]} onChange={(e) => set(e.target.value)}>{['planned', 'in_progress', 'completed', 'blocked', 'cancelled'].map((s) => <option key={s} value={s}>{words(s)}</option>)}</select>
              : <input type={f.type ?? 'text'} className={input} value={editing.values[f.key]} onChange={(e) => set(e.target.value)}/>}
        </label>;
      })}</div>
    </PopupForm>}
  </div>;
}
