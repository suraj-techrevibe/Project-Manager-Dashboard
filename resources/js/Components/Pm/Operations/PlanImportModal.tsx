import { useEffect, useMemo, useState } from 'react';
import PopupForm from './PopupForm';
import { copyText } from './PasteFill';
import { pmApi } from '../../../lib/pmApi';
import { IMPORT_TEMPLATE, buildAiPrompt, findBusiness, importCounts, matchExisting, parseImport, resolveTaskIds, titleKey, type ImportGoal, type ImportPlan } from '../../../lib/planImport';
import type { Employee, PmBusiness, PmOperationGoal, PmOperationPlan, PmOperationPlanInput, Project } from '../../../types/pm';

const btn = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50';
const errText = (e: any) => e?.response?.data?.message || e?.message || 'failed';

/**
 * Creates goals, plans, tasks and system designs from one filled template.
 * Plan tasks are the plan's own task lists (the same ones the plan editor shows), not Taskmandu tickets.
 */
export default function PlanImportModal({ businesses, employees = [], projects = [], onClose, onDone }: { businesses: PmBusiness[]; employees?: Employee[]; projects?: Project[]; onClose: () => void; onDone: (r: { summary: string; failures: string[] }) => void }) {
  const [text, setText] = useState(IMPORT_TEMPLATE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const untouched = text.trim() === IMPORT_TEMPLATE.trim();
  const parsed = useMemo(() => (untouched ? null : parseImport(text)), [text, untouched]);
  const counts = parsed ? importCounts(parsed) : null;
  const businessWarnings = useMemo(() => {
    if (!parsed) return [] as string[];
    const names = new Set([parsed.business, ...parsed.goals.map(g => g.business), ...parsed.systems.map(s => s.business)].filter(Boolean));
    return [
      ...[...names].filter(n => !findBusiness(n, businesses)).map(n => `Business "${n}" is not in the PM app, so those items are created without a business.`),
      ...(parsed.systems.length ? [`${parsed.systems.length} SYSTEM block${parsed.systems.length === 1 ? ' is' : 's are'} ignored: system designs are no longer part of this app.`] : []),
    ];
  }, [parsed, businesses]);

  // Everything already saved, unfiltered: new tasks go into it and nothing is created twice.
  const [saved, setSaved] = useState<{ goals: PmOperationGoal[]; plans: PmOperationPlan[] } | null>(null);
  const loadSaved = async () => {
    const [g, p] = await Promise.all([pmApi.operationGoals(), pmApi.operationPlans()]);
    return { goals: g.data.goals, plans: p.data.plans };
  };
  useEffect(() => { loadSaved().then(setSaved).catch(e => setError(`Could not read the existing goals and plans: ${errText(e)}`)); }, []);
  const match = useMemo(() => (parsed && saved ? matchExisting(parsed, businesses, saved.goals, saved.plans) : null), [parsed, saved, businesses]);

  const flash = (m: string) => { setNote(m); window.setTimeout(() => setNote(''), 2500); };

  async function createAll() {
    if (!parsed || !counts) { setError('Replace the template text with your filled version first.'); return; }
    if (!counts.goals && !counts.plans) { setError('Nothing to create yet. Fill in at least one GOAL or PLAN title.'); return; }
    setSaving(true); setError('');
    let now: ReturnType<typeof matchExisting>;
    try { const fresh = await loadSaved(); setSaved(fresh); now = matchExisting(parsed, businesses, fresh.goals, fresh.plans); }
    catch (e) { setSaving(false); setError(`Nothing was created: could not check for duplicates (${errText(e)}).`); return; }
    if (!now.newGoals && !now.newPlans && !now.newTasks) { setSaving(false); setError('Nothing new to create: all of this already exists.'); return; }
    const failures: string[] = [];
    const made = { goals: 0, plans: 0, milestones: 0, tasks: 0, systems: 0 };
    const bizId = (name: string) => findBusiness(name, businesses)?.id ?? null;
    const goalIds = new Map<ImportGoal, number>();
    const createdGoals = new Map<string, number>(); // a goal written twice in one template is created once

    for (const g of parsed.goals) {
      const existing = now.goals.get(g);
      const repeat = createdGoals.get(titleKey(g.title));
      if (existing || repeat) { goalIds.set(g, existing?.id ?? repeat!); continue; }
      try {
        const r = await pmApi.createOperationGoal({ title: g.title, business_id: bizId(g.business), description: g.description, goal_type: g.goal_type, target_date: g.target_date, start_date: g.start_date, priority: g.priority, status: g.status, source_notes: g.source_notes });
        goalIds.set(g, r.data.goal.id); createdGoals.set(titleKey(g.title), r.data.goal.id); made.goals++;
      } catch (e) { failures.push(`Goal "${g.title}": ${errText(e)}`); }
    }

    const jobs: { p: ImportPlan; g: ImportGoal | null }[] = [...parsed.goals.flatMap(g => g.plans.map(p => ({ p, g }))), ...parsed.loosePlans.map(p => ({ p, g: null }))];
    for (const { p, g } of jobs) {
      const goalId = g ? goalIds.get(g) ?? null : null;
      if (g && goalId === null) { failures.push(`Plan "${p.title}" skipped: its goal "${g.title}" was not created.`); continue; }
      const existing = now.plans.get(p);
      const fresh = p.milestones.filter(m => !now.duplicates.has(m));
      if (existing && !fresh.length) continue;
      try {
        // An archived goal or plan comes back when new work is added to it.
        if (existing?.archived_at) await pmApi.restoreOperation('plans', existing.id);
        else if (!existing && g && now.goals.get(g)?.archived_at) await pmApi.restoreOperation('goals', goalId!);
        const payload = {
          title: p.title, business_id: bizId(g ? g.business : parsed.business), goal_id: goalId, goal_ids: goalId ? [goalId] : [], start_date: p.start_date, target_date: p.target_date, priority: p.priority,
          objective: p.objective, background: p.background, proposed_approach: p.proposed_approach, expected_outcomes: p.expected_outcomes, risks: p.risks, resource_requirements: p.resource_requirements,
          proposed_tasks: p.tasks.map(t => ({ title: t.title, description: t.description, responsible: t.responsible, due_date: t.due_date, dependencies: t.dependencies, priority: t.priority, notes: t.notes, checklist: t.checklist })),
          timeline: [], boss_comments: null, approval_notes: null, additional_notes: null,
        } as unknown as PmOperationPlanInput;
        const planId = existing ? existing.id : (await pmApi.createOperationPlan(payload)).data.plan.id;
        if (!existing) { made.plans++; made.tasks += p.tasks.length; }
        const after = existing ? Math.max(-1, ...(existing.roadmap_items ?? []).map(i => i.sequence ?? 0)) + 1 : 0;
        for (const [i, m] of fresh.entries()) {
          try { await pmApi.createRoadmapItem(planId, { title: m.title, goal_id: goalId, target_date: m.target_date, status: m.status, success_measure: m.success_measure, description: m.description ?? null, task_details: resolveTaskIds(m.task_details, employees, projects), item_type: 'milestone', sequence: after + i }); made.milestones++; }
          catch (e) { failures.push(`Task "${m.title}" in plan "${p.title}": ${errText(e)}`); }
        }
      } catch (e) { failures.push(`Plan "${p.title}": ${errText(e)}`); }
    }

    // System designs are no longer part of this app (the System planning tab was replaced by Proposals).
    if (parsed.systems.length) failures.push(`${parsed.systems.length} SYSTEM block${parsed.systems.length === 1 ? '' : 's'} skipped: system designs are no longer part of this app.`);

    setSaving(false);
    const parts = [[made.goals, 'goal'], [made.plans, 'plan'], [made.milestones, 'task'], [made.tasks, 'plan task'], [made.systems, 'system design']].filter(([n]) => (n as number) > 0).map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`);
    const skipped = now.duplicates.size ? ` Skipped ${now.duplicates.size} task${now.duplicates.size === 1 ? '' : 's'} that already exist${now.duplicates.size === 1 ? 's' : ''}.` : '';
    onDone({ summary: (parts.length ? `Created ${parts.join(', ')}.` : 'Nothing was created.') + skipped, failures });
  }

  const planLine = (p: ImportPlan) => {
    const fresh = p.milestones.filter(m => !match?.duplicates.has(m)).length;
    return `${p.title} (${fresh} new task${fresh === 1 ? '' : 's'}${match?.plans.has(p) ? ', added to the existing plan' : ''})`;
  };

  return <PopupForm title="Create goals, plans and systems from a template" dirty={!untouched} saving={saving} saveLabel="Create new items" error={error} onSave={() => void createAll()} onClose={onClose}
    extra={<>
      <button type="button" className={btn} onClick={async () => flash((await copyText(IMPORT_TEMPLATE)) ? 'Template copied.' : 'Copy failed.')}>Copy template</button>
      <button type="button" className={btn} onClick={async () => flash((await copyText(buildAiPrompt(businesses.map(b => b.name), new Date().toLocaleDateString('en-CA')))) ? 'AI prompt copied.' : 'Copy failed.')}>Copy AI prompt</button>
      {note && <span role="status" className="self-center text-xs text-emerald-700">{note}</span>}
    </>}>
    <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-slate-600">
      <li>Click <b>Copy AI prompt</b> and paste it into your AI chat. Talk the plan through, then say “create the forms”.</li>
      <li>Paste the AI’s filled template below, replacing this text. Or edit the template by hand.</li>
      <li>Check the preview, then click <b>Create new items</b>. You can edit every record afterwards.</li>
    </ol>
    <textarea aria-label="Template" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900" rows={16} value={text} onChange={e => setText(e.target.value)} spellCheck={false}/>
    {untouched && <p className="mt-2 text-xs text-slate-500">This is the blank template. Copy it, or replace it with a filled one.</p>}
    {parsed && counts && <section className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
      <p className="font-semibold text-slate-800">{match ? `Will create: ${match.newGoals} goal${match.newGoals === 1 ? '' : 's'}, ${match.newPlans} plan${match.newPlans === 1 ? '' : 's'}, ${match.newTasks} task${match.newTasks === 1 ? '' : 's'}` : 'Checking what already exists…'}</p>
      <ul className="space-y-1 text-xs text-slate-600">
        {parsed.goals.map((g, i) => <li key={'g' + i}><b className="text-slate-800">Goal:</b> {g.title}{g.business ? ` · ${g.business}` : ''}{match?.goals.has(g) ? ' · already exists, adding to it' : ''}<ul className="ml-4 list-disc">{g.plans.map((p, j) => <li key={j}>Plan: {planLine(p)}</li>)}</ul></li>)}
        {parsed.loosePlans.map((p, i) => <li key={'p' + i}><b className="text-slate-800">Plan (no goal):</b> {planLine(p)}</li>)}
        {parsed.systems.map((s, i) => <li key={'s' + i}><b className="text-slate-800">System:</b> {s.name} · {s.system_type === 'website' ? 'website' : 'admin dashboard'} ({s.structure.length} {s.system_type === 'website' ? 'pages' : 'screens'})</li>)}
      </ul>
      {match && match.duplicates.size > 0 && <div className="rounded-lg bg-slate-100 p-2 text-xs text-slate-700">
        <p className="font-semibold">Already exist, will be skipped ({match.duplicates.size}). Rename one if it really is different work.</p>
        <ul className="mt-1 list-disc pl-4">{[...match.duplicates].map(([m, where], i) => <li key={i}>{m.title} · in {where}</li>)}</ul>
      </div>}
      {[...parsed.warnings, ...businessWarnings].length > 0 && <ul className="list-disc space-y-0.5 rounded-lg bg-amber-50 p-2 pl-6 text-xs text-amber-800">{[...parsed.warnings, ...businessWarnings].map((w, i) => <li key={i}>{w}</li>)}</ul>}
    </section>}
  </PopupForm>;
}
