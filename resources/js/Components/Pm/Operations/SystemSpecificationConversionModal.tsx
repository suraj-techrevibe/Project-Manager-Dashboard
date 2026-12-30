import { useRef, useState } from 'react';
import PopupForm from './PopupForm';
import { pmApi, type SystemSpecification, type SystemSpecificationConversion } from '../../../lib/pmApi';

type Priority = 'auto' | 'urgent' | 'high' | 'medium' | 'low';
type TaskPriority = 'Critical' | 'High' | 'Medium' | 'Low';
type MilestoneDraft = {
  title: string;
  description: string;
  success_measure: string;
  priority: TaskPriority;
  dependencies: string;
  notes: string;
  subtasks: string[];
};
type Draft = {
  goal: { title: string; description: string; goal_type: string; priority: Priority; source_notes: string };
  plan: { title: string; objective: string; background: string; proposed_approach: string; expected_outcomes: string; risks: string; resource_requirements: string; priority: Priority };
  milestones: MilestoneDraft[];
  open_questions: string[];
};

const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';
const button = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50';
const priorities: Priority[] = ['auto', 'urgent', 'high', 'medium', 'low'];
const taskPriorities: TaskPriority[] = ['Critical', 'High', 'Medium', 'Low'];
const goalTypes = ['business_goal', 'event', 'launch', 'marketing', 'deadline', 'decision', 'opportunity', 'other'];
const asText = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const asList = (value: unknown) => Array.isArray(value) ? value.map(asText).filter(Boolean) : [];
function makeDraft(value: Record<string, unknown>, specification: SystemSpecification): Draft {
  const goal = value.goal && typeof value.goal === 'object' ? value.goal as Record<string, unknown> : {};
  const plan = value.plan && typeof value.plan === 'object' ? value.plan as Record<string, unknown> : {};
  const milestones = (Array.isArray(value.milestones) ? value.milestones : []).flatMap((entry): MilestoneDraft[] => {
    if (!entry || typeof entry !== 'object') return [];
    const item = entry as Record<string, unknown>;
    const title = asText(item.title);
    const description = asText(item.description);
    if (!title || !description) return [];
    const rawPriority = asText(item.priority);
    return [{
      title,
      description,
      success_measure: asText(item.success_measure),
      priority: taskPriorities.includes(rawPriority as TaskPriority) ? rawPriority as TaskPriority : 'Medium',
      dependencies: asText(item.dependencies),
      notes: asText(item.notes),
      subtasks: asList(item.subtasks),
    }];
  });
  const references = (specification.references ?? []).map((ref) =>
    (asText(ref.title) || asText(ref.url)) + ': ' + ref.url + (ref.notes ? ' — ' + ref.notes : '')
  );
  const sourceNotes = [
    asText(goal.source_notes),
    references.length ? 'Reference links:\n' + references.map((ref) => '- ' + ref).join('\n') : '',
    asList(specification.ideas).length ? 'Ideas:\n' + asList(specification.ideas).map((idea) => '- ' + idea).join('\n') : '',
    asText(specification.discussion_notes) ? 'Discussion notes:\n' + asText(specification.discussion_notes) : '',
  ].filter(Boolean).join('\n\n');
  const rawGoalType = asText(goal.goal_type);
  const rawGoalPriority = asText(goal.priority);
  const rawPlanPriority = asText(plan.priority);
  return {
    goal: {
      title: asText(goal.title) || 'Deliver ' + specification.name,
      description: asText(goal.description) || asText(specification.purpose),
      goal_type: goalTypes.includes(rawGoalType) ? rawGoalType : 'business_goal',
      priority: priorities.includes(rawGoalPriority as Priority) ? rawGoalPriority as Priority : 'medium',
      source_notes: sourceNotes,
    },
    plan: {
      title: asText(plan.title) || specification.name + ' — implementation',
      objective: asText(plan.objective) || asText(specification.purpose),
      background: asText(plan.background) || 'Source system design: ' + specification.name,
      proposed_approach: asText(plan.proposed_approach),
      expected_outcomes: asText(plan.expected_outcomes),
      risks: asText(plan.risks),
      resource_requirements: asText(plan.resource_requirements),
      priority: priorities.includes(rawPlanPriority as Priority) ? rawPlanPriority as Priority : 'medium',
    },
    milestones,
    open_questions: asList(value.open_questions),
  };
}

// Built directly from the saved design, no AI: each screen becomes one task and
// each sentence of its requirements becomes a step. The access sentence goes to notes.
const roleSentence = /^(admin|supervisor|manager|staff|cleaner|client|customer|owner|user)s?\b/i;

function draftFrom(specification: SystemSpecification): Draft {
  const screens = specification.structure ?? [];
  const milestones = screens.map((screen) => {
    const summary = asText(screen.description);
    const requirements = asText(screen.requirements);
    const sentences = requirements.split(/(?<=[.!?;])\s+|\n+/).map((line) => line.replace(/^[-*•]\s*/, '').trim()).filter(Boolean);
    const access = sentences.length && sentences[0].length <= 40 && roleSentence.test(sentences[0]) ? sentences.shift()! : '';
    return {
      title: screen.title,
      description: [summary, requirements && 'Requirements: ' + requirements].filter(Boolean).join('\n\n') || 'Build the ' + screen.title + ' screen.',
      priority: /version\s*2|phase\s*2|later/i.test(screen.title) ? 'Low' : 'Medium',
      notes: access && 'Access: ' + access,
      subtasks: sentences.map((line) => line.slice(0, 500)),
    };
  });
  return makeDraft({
    plan: { proposed_approach: screens.length ? 'Build in this order:\n' + screens.map((screen, i) => (i + 1) + '. ' + screen.title).join('\n') : '' },
    milestones,
  }, specification);
}

export default function SystemSpecificationConversionModal({ specification, onClose, onConverted }: {
  specification: SystemSpecification;
  onClose: () => void;
  onConverted: (result: { conversion: SystemSpecificationConversion; goal: { id: number; title: string }; plan: { id: number; title: string }; milestones_created: number }) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(specification));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const initial = useRef(JSON.stringify(draft));

  const updateGoal = (patch: Partial<Draft['goal']>) => setDraft((current) => current ? { ...current, goal: { ...current.goal, ...patch } } : current);
  const updatePlan = (patch: Partial<Draft['plan']>) => setDraft((current) => current ? { ...current, plan: { ...current.plan, ...patch } } : current);
  const updateMilestone = (index: number, patch: Partial<MilestoneDraft>) => setDraft((current) => current ? {
    ...current,
    milestones: current.milestones.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
  } : current);

  async function save() {
    if (!draft.goal.title.trim() || !draft.plan.title.trim() || !draft.milestones.length) {
      setError('Add a goal title, a plan title and at least one task.');
      return;
    }
    if (draft.milestones.some((item) => !item.title.trim() || !item.description.trim())) {
      setError('Every milestone needs a title and a developer brief before it can be saved.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data } = await pmApi.convertSystemSpecification(specification.id, {
        ...draft,
        milestones: draft.milestones.map((item) => ({ ...item, subtasks: item.subtasks.map((line) => line.trim()).filter(Boolean) })),
      });
      onConverted({ conversion: data.conversion, goal: data.goal, plan: data.plan, milestones_created: data.milestones_created });
    } catch (e: any) {
      setError(e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Unable to save this conversion.');
    } finally {
      setSaving(false);
    }
  }

  const dirty = JSON.stringify(draft) !== initial.current;
  return <PopupForm title={'Convert ' + specification.name + ' to Goals & Plans'} dirty={dirty} saving={saving} saveLabel="Create goal, plan and milestones" error={error} onSave={() => void save()} onClose={onClose}>
    <>
      <p className="mb-3 text-xs text-slate-500">Review and edit the proposal before saving. Nothing is created in Goals & Plans until you press Create. No Taskmandu tickets are sent at this stage.</p>
      <section className="space-y-3 rounded-xl border border-slate-200 p-3">
        <h4 className="font-semibold text-slate-900">Goal</h4>
        <label className="block text-xs font-medium text-slate-600">Goal title<input className={input + ' mt-1'} value={draft.goal.title} onChange={(e) => updateGoal({ title: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Outcome / description<textarea className={input + ' mt-1'} rows={3} value={draft.goal.description} onChange={(e) => updateGoal({ description: e.target.value })}/></label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-600">Goal type<select className={input + ' mt-1'} value={draft.goal.goal_type} onChange={(e) => updateGoal({ goal_type: e.target.value })}>{goalTypes.map((type) => <option key={type} value={type}>{type.replace('_', ' ')}</option>)}</select></label>
          <label className="block text-xs font-medium text-slate-600">Priority<select className={input + ' mt-1'} value={draft.goal.priority} onChange={(e) => updateGoal({ priority: e.target.value as Priority })}>{priorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select></label>
        </div>
      </section>
      <section className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3">
        <h4 className="font-semibold text-slate-900">Implementation plan</h4>
        <label className="block text-xs font-medium text-slate-600">Plan title<input className={input + ' mt-1'} value={draft.plan.title} onChange={(e) => updatePlan({ title: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Objective<textarea className={input + ' mt-1'} rows={2} value={draft.plan.objective} onChange={(e) => updatePlan({ objective: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Background<textarea className={input + ' mt-1'} rows={2} value={draft.plan.background} onChange={(e) => updatePlan({ background: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Proposed approach<textarea className={input + ' mt-1'} rows={3} value={draft.plan.proposed_approach} onChange={(e) => updatePlan({ proposed_approach: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Expected outcomes<textarea className={input + ' mt-1'} rows={2} value={draft.plan.expected_outcomes} onChange={(e) => updatePlan({ expected_outcomes: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Risks / dependencies<textarea className={input + ' mt-1'} rows={2} value={draft.plan.risks} onChange={(e) => updatePlan({ risks: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Resources<textarea className={input + ' mt-1'} rows={2} value={draft.plan.resource_requirements} onChange={(e) => updatePlan({ resource_requirements: e.target.value })}/></label>
      </section>
      <section className="mt-4 space-y-3">
        <div><h4 className="font-semibold text-slate-900">Milestones / assignable task briefs ({draft.milestones.length})</h4><p className="text-xs text-slate-500">Each becomes a roadmap task. After plan approval, the existing Taskmandu composer uses its detailed description, success measure, dependencies and subtasks.</p></div>
        <button type="button" className={button} onClick={() => setDraft((current) => current ? { ...current, milestones: [...current.milestones, { title: '', description: '', success_measure: '', priority: 'Medium', dependencies: '', notes: '', subtasks: [] }] } : current)}>+ Add task</button>
        {draft.milestones.map((milestone, index) => <article key={index} className="space-y-2 rounded-xl border border-slate-200 p-3">
          <div className="flex items-center justify-between gap-2"><h5 className="text-sm font-semibold">Task {index + 1}</h5><button type="button" className="text-xs text-rose-600" onClick={() => setDraft((current) => current ? { ...current, milestones: current.milestones.filter((_, i) => i !== index) } : current)}>Remove</button></div>
          <label className="block text-xs font-medium text-slate-600">Task title<input className={input + ' mt-1'} value={milestone.title} onChange={(e) => updateMilestone(index, { title: e.target.value })}/></label>
          <label className="block text-xs font-medium text-slate-600">Developer brief and acceptance criteria<textarea className={input + ' mt-1'} rows={7} value={milestone.description} onChange={(e) => updateMilestone(index, { description: e.target.value })}/></label>
          <label className="block text-xs font-medium text-slate-600">Success measure<textarea className={input + ' mt-1'} rows={2} value={milestone.success_measure} onChange={(e) => updateMilestone(index, { success_measure: e.target.value })}/></label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-600">Priority<select className={input + ' mt-1'} value={milestone.priority} onChange={(e) => updateMilestone(index, { priority: e.target.value as TaskPriority })}>{taskPriorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select></label>
            <label className="block text-xs font-medium text-slate-600">Dependencies<input className={input + ' mt-1'} value={milestone.dependencies} onChange={(e) => updateMilestone(index, { dependencies: e.target.value })}/></label>
          </div>
          <label className="block text-xs font-medium text-slate-600">Implementation steps / subtasks (one per line)<textarea className={input + ' mt-1'} rows={4} value={milestone.subtasks.join('\n')} onChange={(e) => updateMilestone(index, { subtasks: e.target.value.split('\n') })}/></label>
          <label className="block text-xs font-medium text-slate-600">Notes / references<textarea className={input + ' mt-1'} rows={2} value={milestone.notes} onChange={(e) => updateMilestone(index, { notes: e.target.value })}/></label>
        </article>)}
      </section>
      {draft.open_questions.length > 0 && <section className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3"><h4 className="font-semibold text-amber-900">Questions to resolve</h4><ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-amber-900">{draft.open_questions.map((question, index) => <li key={index}>{question}</li>)}</ul></section>}
    </>
  </PopupForm>;
}
